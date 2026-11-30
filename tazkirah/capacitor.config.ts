import type { CapacitorConfig } from "@capacitor/cli";

/** Android app: wraps the static build in .next-android (npm run android:web). */
const config: CapacitorConfig = {
  appId: "app.tazkirah",
  appName: "তাযকিরাহ",
  webDir: ".next-android",
  android: {
    backgroundColor: "#f3ede2",
  },
  plugins: {
    LocalNotifications: {
      smallIcon: "ic_stat_tazkirah",
      iconColor: "#1d4f3e",
    },
  },
};

export default config;
