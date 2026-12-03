package app.tazkirah;

import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * What the app asks of the phone beyond the reminders (src/lib/phone-care.ts): the Fajr and sehri
 * alarms (WakeAlarm) and the jamaat silence (QuietTimes), both worked out in the app and handed over
 * here; and whether the phone lets the reminders come — battery optimisation, exact alarms, full-screen
 * notifications, notifications — with its maker's own page for apps that may start and run in the
 * background, where phones common in Bangladesh stop them.
 */
@CapacitorPlugin(name = "PhoneCare")
public class PhoneCarePlugin extends Plugin {

    /** The reminders of the last week the health check looks at. */
    private static final long WEEK_MS = 7 * 24 * 60 * 60_000L;

    /** Replaces the alarms (wake-plan.ts) and arms the next. */
    @PluginMethod
    public void alarms(PluginCall call) {
        JSArray alarms = call.getArray("alarms");
        if (alarms == null) {
            call.reject("alarms missing");
            return;
        }
        WakeAlarm.replace(getContext(), alarms);
        call.resolve();
    }

    /** Replaces the jamaat windows (quiet-plan.ts); `dnd`: Do Not Disturb rather than vibrate, where allowed. */
    @PluginMethod
    public void quiet(PluginCall call) {
        JSArray windows = call.getArray("windows");
        if (windows == null) {
            call.reject("windows missing");
            return;
        }
        QuietTimes.replace(getContext(), windows, Boolean.TRUE.equals(call.getBoolean("dnd", false)));
        call.resolve();
    }

    /**
     * Keeps the screen on while a reading page is open (src/lib/keep-awake.ts), or lets it turn off again.
     * Only the app's own window: it ends by itself when the app goes to the background.
     */
    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        android.app.Activity activity = getActivity();
        if (activity == null) {
            call.resolve();
            return;
        }
        activity.runOnUiThread(() -> {
            android.view.Window window = activity.getWindow();
            if (window != null) {
                if (on) window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    /**
     * One buzz of the phone, `ms` long (1–1000): the dua counter's (src/components/duas.tsx, lib/duas.ts
     * counterBuzz), short at each 33, longer at a step's end, longest at the card's own count. Nothing on a phone
     * without a vibrator, and never an error: the count on the screen is enough.
     */
    @PluginMethod
    @SuppressWarnings("deprecation")
    public void vibrate(PluginCall call) {
        Integer asked = call.getInt("ms", 60);
        long ms = Math.max(1, Math.min(1000, asked == null ? 60 : asked));
        try {
            android.os.Vibrator v;
            if (Build.VERSION.SDK_INT >= 31) {
                android.os.VibratorManager manager = (android.os.VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                v = manager == null ? null : manager.getDefaultVibrator();
            } else {
                v = (android.os.Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (v != null && v.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= 26) v.vibrate(android.os.VibrationEffect.createOneShot(ms, android.os.VibrationEffect.DEFAULT_AMPLITUDE));
                else v.vibrate(ms);
            }
        } catch (RuntimeException ignored) {
            // no buzz
        }
        call.resolve();
    }

    /**
     * Pictures of a passage to the share sheet (src/lib/share.ts): written to the app's cache (share/,
     * emptied each time) and handed on through the FileProvider, readable only by the app the user picks.
     */
    @PluginMethod
    public void shareImages(PluginCall call) {
        JSArray images = call.getArray("images");
        android.app.Activity activity = getActivity();
        if (images == null || images.length() == 0 || activity == null) {
            call.reject("no images");
            return;
        }
        try {
            java.io.File dir = new java.io.File(getContext().getCacheDir(), "share");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("no share folder");
            java.io.File[] old = dir.listFiles();
            if (old != null) for (java.io.File f : old) if (!f.delete()) f.deleteOnExit();
            java.util.ArrayList<Uri> uris = new java.util.ArrayList<>();
            String authority = getContext().getPackageName() + ".fileprovider";
            long stamp = System.currentTimeMillis();
            for (int i = 0; i < images.length() && i < 10; i++) {
                byte[] bytes = android.util.Base64.decode(images.getString(i), android.util.Base64.DEFAULT);
                java.io.File file = new java.io.File(dir, "tazkirah-" + stamp + "-" + (i + 1) + ".png");
                try (java.io.FileOutputStream out = new java.io.FileOutputStream(file)) {
                    out.write(bytes);
                }
                uris.add(androidx.core.content.FileProvider.getUriForFile(getContext(), authority, file));
            }
            Intent send;
            if (uris.size() == 1) {
                send = new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris.get(0));
            } else {
                send = new Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            }
            send.setType("image/png");
            android.content.ClipData clip = android.content.ClipData.newRawUri("", uris.get(0));
            for (int i = 1; i < uris.size(); i++) clip.addItem(new android.content.ClipData.Item(uris.get(i)));
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "শেয়ার করুন");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(chooser);
            JSObject result = new JSObject();
            result.put("shared", true);
            call.resolve(result);
        } catch (Exception e) {
            // a full disk, a picture that isn't base64, no app to share with
            call.reject("share failed", e);
        }
    }

    /**
     * How far magnetic north is from true north at a place today, in degrees east (the qibla page turns the
     * compass's magnetic heading into a true one with it). Android's own model of the Earth's field.
     */
    @PluginMethod
    public void declination(PluginCall call) {
        Double lat = call.getDouble("lat");
        Double lng = call.getDouble("lng");
        if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            call.reject("no place");
            return;
        }
        android.hardware.GeomagneticField field = new android.hardware.GeomagneticField(lat.floatValue(), lng.floatValue(), 0f, System.currentTimeMillis());
        JSObject result = new JSObject();
        result.put("declination", (double) field.getDeclination());
        call.resolve(result);
    }

    /** The compass the qibla page follows, while it is open and the app is in front; null when stopped. */
    private android.hardware.SensorEventListener compass;
    private boolean compassWanted;

    /**
     * Starts the phone's compass: "heading" events (degrees from magnetic north, as the phone's top points,
     * the phone held flat) a few times a second, with the magnetometer's accuracy (0 unreliable … 3 high),
     * so the page can ask for the figure-eight when it is low, and the tilt from flat in degrees. The
     * rotation vector where the phone has one, else the accelerometer with the magnetometer.
     */
    @PluginMethod
    public void startHeading(PluginCall call) {
        compassWanted = true;
        JSObject result = new JSObject();
        result.put("available", startCompass());
        call.resolve(result);
    }

    @PluginMethod
    public void stopHeading(PluginCall call) {
        compassWanted = false;
        stopCompass();
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        stopCompass(); // no sensor running behind the screen
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (compassWanted) startCompass();
    }

    @Override
    protected void handleOnDestroy() {
        stopCompass();
        super.handleOnDestroy();
    }

    private boolean startCompass() {
        final android.hardware.SensorManager sm = (android.hardware.SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sm == null) return false;
        stopCompass();
        final android.hardware.Sensor rotation = sm.getDefaultSensor(android.hardware.Sensor.TYPE_ROTATION_VECTOR);
        final android.hardware.Sensor accel = sm.getDefaultSensor(android.hardware.Sensor.TYPE_ACCELEROMETER);
        final android.hardware.Sensor magnet = sm.getDefaultSensor(android.hardware.Sensor.TYPE_MAGNETIC_FIELD);
        if (magnet == null || (rotation == null && accel == null)) return false;
        compass = new android.hardware.SensorEventListener() {
            private final float[] r = new float[9];
            private final float[] turned = new float[9];
            private final float[] o = new float[3];
            private float[] gravity;
            private float[] field;
            private int accuracy = -1;
            private long last;

            @Override
            public void onSensorChanged(android.hardware.SensorEvent e) {
                int type = e.sensor.getType();
                if (type == android.hardware.Sensor.TYPE_MAGNETIC_FIELD) {
                    accuracy = e.accuracy;
                    if (rotation != null) return; // read for its accuracy only
                    field = e.values.clone();
                } else if (type == android.hardware.Sensor.TYPE_ACCELEROMETER) {
                    gravity = e.values.clone();
                }
                if (type == android.hardware.Sensor.TYPE_ROTATION_VECTOR) {
                    android.hardware.SensorManager.getRotationMatrixFromVector(r, e.values);
                } else if (gravity == null || field == null || !android.hardware.SensorManager.getRotationMatrix(r, null, gravity, field)) {
                    return;
                }
                long now = android.os.SystemClock.elapsedRealtime();
                if (now - last < 120) return;
                last = now;
                // as the phone's top points on the screen, however the screen is turned
                int x = android.hardware.SensorManager.AXIS_X;
                int y = android.hardware.SensorManager.AXIS_Y;
                switch (screenRotation()) {
                    case android.view.Surface.ROTATION_90:
                        x = android.hardware.SensorManager.AXIS_Y;
                        y = android.hardware.SensorManager.AXIS_MINUS_X;
                        break;
                    case android.view.Surface.ROTATION_180:
                        x = android.hardware.SensorManager.AXIS_MINUS_X;
                        y = android.hardware.SensorManager.AXIS_MINUS_Y;
                        break;
                    case android.view.Surface.ROTATION_270:
                        x = android.hardware.SensorManager.AXIS_MINUS_Y;
                        y = android.hardware.SensorManager.AXIS_X;
                        break;
                    default:
                        break;
                }
                if (!android.hardware.SensorManager.remapCoordinateSystem(r, x, y, turned)) return;
                android.hardware.SensorManager.getOrientation(turned, o);
                double heading = (Math.toDegrees(o[0]) + 360.0) % 360.0;
                // how far from flat (pitch or roll): the heading is the phone's top only while it lies flat
                double tilt = Math.max(Math.abs(Math.toDegrees(o[1])), Math.abs(Math.toDegrees(o[2])));
                JSObject data = new JSObject();
                data.put("heading", heading);
                data.put("accuracy", accuracy);
                data.put("tilt", tilt);
                notifyListeners("heading", data);
            }

            @Override
            public void onAccuracyChanged(android.hardware.Sensor sensor, int a) {
                if (sensor.getType() == android.hardware.Sensor.TYPE_MAGNETIC_FIELD) accuracy = a;
            }
        };
        int rate = android.hardware.SensorManager.SENSOR_DELAY_UI;
        boolean ok;
        if (rotation != null) {
            ok = sm.registerListener(compass, rotation, rate);
            sm.registerListener(compass, magnet, android.hardware.SensorManager.SENSOR_DELAY_NORMAL);
        } else {
            ok = sm.registerListener(compass, accel, rate) && sm.registerListener(compass, magnet, rate);
        }
        if (!ok) stopCompass();
        return ok;
    }

    private void stopCompass() {
        if (compass == null) return;
        android.hardware.SensorManager sm = (android.hardware.SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sm != null) sm.unregisterListener(compass);
        compass = null;
    }

    @SuppressWarnings("deprecation")
    private int screenRotation() {
        try {
            android.app.Activity activity = getActivity();
            if (activity == null) return android.view.Surface.ROTATION_0;
            if (Build.VERSION.SDK_INT >= 30) {
                android.view.Display d = activity.getDisplay();
                return d == null ? android.view.Surface.ROTATION_0 : d.getRotation();
            }
            return activity.getWindowManager().getDefaultDisplay().getRotation();
        } catch (RuntimeException e) {
            return android.view.Surface.ROTATION_0;
        }
    }

    /** Whether the app has Do Not Disturb access. */
    @PluginMethod
    public void quietAccess(PluginCall call) {
        JSObject result = new JSObject();
        result.put("dnd", QuietTimes.policyAccess(getContext()));
        call.resolve(result);
    }

    /** The phone's Do Not Disturb access page (the app's info page where there is none). Resolves {opened}. */
    @PluginMethod
    public void openQuietAccess(PluginCall call) {
        boolean opened = open(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS))
            || open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri()));
        resolve(call, opened ? "access" : null);
    }

    /**
     * battery: the app isn't held back by battery optimisation; exact: alarms come at the exact minute;
     * fullScreen: full-screen notifications are allowed (Android 14+ can stop them); notifications: the
     * reminders' notifications are on; maker: who made the phone ("xiaomi", "oppo", "vivo", "transsion",
     * "samsung", "huawei", or "other"), manufacturer as the phone names it; goPhone: Android Go, where no
     * app may show over others; recent, late: reminders of the last week, and how many of them came 5
     * minutes late or more, or never (ReminderStore.lateness); alarm: a ringing alarm could be answered
     * (AlarmService.canAnswer: its notification or its screen can show), else it doesn't ring.
     */
    @PluginMethod
    public void health(PluginCall call) {
        Context context = getContext();
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        NotificationManager notifications = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        ActivityManager activities = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        int[] late = ReminderStore.lateness(context, System.currentTimeMillis(), WEEK_MS);
        JSObject result = new JSObject();
        result.put("battery", power == null || power.isIgnoringBatteryOptimizations(context.getPackageName()));
        result.put("exact", Build.VERSION.SDK_INT < 31 || alarms == null || alarms.canScheduleExactAlarms());
        result.put("fullScreen", Build.VERSION.SDK_INT < 34 || notifications == null || notifications.canUseFullScreenIntent());
        result.put("notifications", ReminderAlarmReceiver.notificationsOn(context));
        result.put("maker", maker());
        result.put("manufacturer", Build.MANUFACTURER);
        result.put("goPhone", Build.VERSION.SDK_INT >= 29 && activities != null && activities.isLowRamDevice());
        result.put("recent", late[0]);
        result.put("late", late[1]);
        result.put("alarm", AlarmService.canAnswer(context));
        call.resolve(result);
    }

    /**
     * The alarms' notification category ("ফজর ও সাহরির অ্যালার্ম", turned off by the user), else the app's
     * notification settings, else its info page. Resolves {opened, page}: page "app".
     */
    @PluginMethod
    public void openAlarmSettings(PluginCall call) {
        String app = getContext().getPackageName();
        boolean opened = Build.VERSION.SDK_INT >= 26
            && (open(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, app)
                    .putExtra(Settings.EXTRA_CHANNEL_ID, AlarmService.CHANNEL))
                || open(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, app)));
        if (!opened) opened = open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri()));
        resolve(call, opened ? "app" : null);
    }

    /** The list of apps' battery optimisation (the app's info page where there is none). Resolves {opened, page}. */
    @PluginMethod
    public void openBattery(PluginCall call) {
        if (open(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))) {
            resolve(call, "battery");
            return;
        }
        resolve(call, open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri())) ? "app" : null);
    }

    /**
     * The phone maker's own page for apps that may start by themselves and run in the background
     * (MIUI's Autostart, ColorOS's startup manager, Vivo's background startup, Phone Master, Samsung's
     * battery, Huawei's app launch), whichever this phone has; else the battery optimisation list, else
     * the app's info page. Resolves {opened, page}: page "maker", "battery" or "app".
     */
    @PluginMethod
    public void openMaker(PluginCall call) {
        for (String[] page : makerPages(maker())) {
            if (open(new Intent().setComponent(new ComponentName(page[0], page[1])))) {
                resolve(call, "maker");
                return;
            }
        }
        openBattery(call);
    }

    /** Who made the phone, as far as it matters here. */
    static String maker() {
        String name = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(Locale.ROOT);
        if (name.contains("xiaomi") || name.contains("redmi") || name.contains("poco")) return "xiaomi";
        if (name.contains("oppo") || name.contains("realme") || name.contains("oneplus")) return "oppo";
        if (name.contains("vivo") || name.contains("iqoo")) return "vivo";
        if (name.contains("infinix") || name.contains("tecno") || name.contains("itel")) return "transsion";
        if (name.contains("samsung")) return "samsung";
        if (name.contains("huawei") || name.contains("honor")) return "huawei";
        return "other";
    }

    /** Each maker's pages, newest systems first (their names differ by phone and version); a missing one is skipped. */
    private static String[][] makerPages(String maker) {
        switch (maker) {
            case "xiaomi":
                return new String[][] {
                    {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
                };
            case "oppo":
                return new String[][] {
                    {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                    {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
                    {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
                    {"com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"},
                    {"com.coloros.oppoguardelf", "com.coloros.powermanager.fuelgaue.PowerUsageModelActivity"},
                };
            case "vivo":
                return new String[][] {
                    {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
                    {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"},
                    {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
                };
            case "transsion":
                return new String[][] {
                    {"com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"},
                };
            case "samsung":
                return new String[][] {
                    {"com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"},
                    {"com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"},
                    {"com.samsung.android.sm", "com.samsung.android.sm.ui.battery.BatteryActivity"},
                };
            case "huawei":
                return new String[][] {
                    {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                    {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                    {"com.huawei.systemmanager", "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"},
                    {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
                };
            default:
                return new String[0][];
        }
    }

    /** Opens a settings page; false if the phone has no such page, or won't let the app open it (never a crash). */
    private boolean open(Intent intent) {
        try {
            getContext().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (RuntimeException e) {
            // ActivityNotFoundException, SecurityException (a page that isn't exported), or a maker's own refusal
            return false;
        }
    }

    private Uri packageUri() {
        return Uri.parse("package:" + getContext().getPackageName());
    }

    private static void resolve(PluginCall call, String page) {
        JSObject result = new JSObject();
        result.put("opened", page != null);
        result.put("page", page);
        call.resolve(result);
    }
}
