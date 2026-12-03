# Play Store: listing, declarations and release checklist

Everything here describes what the code does as of versionName 1.0.14 (versionCode 15) plus later work
(widget, khatm plan, book numbers, search, share, qibla; voice control, Android only: microphone, section 3 and 4). Change it when the code changes, together with the privacy page
(`src/app/privacy/page.tsx`), which is also the store's privacy-policy address: `https://<website>/privacy`.

Package: `app.tazkirah` · minSdk 24 (Android 7.0) · targetSdk 36 (Android 16) · no native libraries (`.so`),
so the 16 KB page-size rule needs nothing · no third-party SDKs, no ads, no analytics.

---

## 1. Release signing and the bundle

The release build is signed only when `android/keystore.properties` exists (git-ignored, as are `*.jks` and
`*.keystore`). Without it `bundleRelease` / `assembleRelease` give an unsigned build and debug builds are unchanged.

1. Make the upload key, once, outside the repository, and keep two backups (the passwords in a password manager):

   ```bash
   mkdir -p ~/keys
   keytool -genkeypair -v -keystore ~/keys/tazkirah-upload.jks -alias upload \
     -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Write `android/keystore.properties` (all four keys are needed; `storeFile` is absolute or relative to `android/`):

   ```properties
   storeFile=/home/you/keys/tazkirah-upload.jks
   storePassword=...
   keyAlias=upload
   keyPassword=...
   ```

   If a key is missing, Gradle says so ("keystore.properties needs storeFile, storePassword, keyAlias and
   keyPassword") and leaves the release unsigned.

3. Build (raise `versionCode` and `versionName` in `android/app/build.gradle` first, and `version` in
   `package.json` to the same name, so the website's About shows the same number):

   ```bash
   npm run data              # once: corpus, reminder library, duas
   npm run android:web       # static export + offline data
   npm run android:sync      # cap sync android
   cd android && ./gradlew bundleRelease
   # android/app/build/outputs/bundle/release/app-release.aab
   keytool -printcert -jarfile app/build/outputs/bundle/release/app-release.aab   # shows the upload certificate
   ```

4. In Play Console, use Play App Signing (Google keeps the app signing key; this key is only the upload key).
   A lost upload key can be reset through Play support; a lost app signing key cannot, which is why Google keeps it.

---

## 2. Store listing (Bengali)

**App name** (30 max): `তাযকিরাহ` (8). If a longer name is wanted: `তাযকিরাহ: আমলের রিমাইন্ডার` (26).

**Short description** (80 max, 74 used):

> কুরআন ও সহীহ হাদিসের উদ্ধৃতি দিয়ে নামাজ ও আমলের রিমাইন্ডার। বিজ্ঞাপন নেই।

**Full description** (4000 max):

> তাযকিরাহ আপনার বেছে নেওয়া আমলগুলো ঠিক সময়ে মনে করিয়ে দেয়: কুরআনের আয়াত বা হাদিসের হুবহু উদ্ধৃতি দিয়ে, উৎস ও নম্বরসহ।
>
> শুধু কুরআন ও যাচাই করা হাদিস
> • প্রতিটি ধর্মীয় কথা কুরআনের আয়াত বা হাদিসের মূল পাঠ থেকে হুবহু নেওয়া। নিজেদের লেখা কোনো ব্যাখ্যা, সারাংশ বা ফতোয়া নেই; এআই দিয়েও লেখানো হয় না।
> • রিমাইন্ডারে আসে শুধু সেই হাদিস, যাকে মুহাদ্দিসদের অধিকাংশ সহীহ বা হাসান বলেছেন।
> • একই উদ্ধৃতি বারবার আসে না; পুরো তালিকা শেষ হলে তবেই আবার।
>
> ঠিক সময়ে রিমাইন্ডার
> • এলাকাভিত্তিক নামাজের সময়, নিজের মসজিদের সময়ের সাথে মিলিয়ে নেওয়া যায়।
> • ওয়াক্তের শুরুতে, আর নামাজে টিক না দিলে ওয়াক্ত শেষ হওয়ার আগে আরেকবার।
> • ফজর ও সাহরির অ্যালার্ম; চাইলে জামাতের সময় ফোন নিজে থেকে নীরব।
> • চাইলে পুরো পর্দার রিমাইন্ডার, আয়াতের তিলাওয়াত আর বাংলায় পড়ে শোনানো।
> • সব রিমাইন্ডার ফোনেই সাজানো থাকে; এর জন্য ইন্টারনেট লাগে না।
>
> কুরআন ও হাদিস, ইন্টারনেট ছাড়াই
> • সম্পূর্ণ কুরআন: আরবি, তিনটি বাংলা অনুবাদ ও ইংরেজি; আয়াত ধরে তিলাওয়াত, স্ক্রিন বন্ধ রেখেও শোনা যায়; সূরা ডাউনলোড করে রাখা যায়।
> • ১৭টি হাদিস গ্রন্থ, মান-নির্ণয়সহ; বুখারী ও মুসলিমে বাংলা বইয়ের নম্বরও।
> • বাংলা, ইংরেজি ও আরবিতে খোঁজা, বানান একটু ভুল হলেও। কোথাও পাওয়া হাদিস বা আয়াতের লেখা বসিয়ে মিলিয়ে দেখা যায়।
> • যেকোনো আয়াত, হাদিস বা দোয়া লেখা বা ছবি হিসেবে শেয়ার, উৎস ও মানসহ।
> • দোয়া ও যিকির, সকাল-সন্ধ্যার আমল, কুরআনের দোয়া, গণনা।
> • কুরআন খতমের পরিকল্পনা, পারা ধরে।
>
> প্রতিদিনের হিসাব
> • নামাজের টিক আর কাযার হিসাব।
> • হিজরি ও বাংলা তারিখ; রমজানে সাহরি ও ইফতারের সময়।
> • হোম স্ক্রিনের উইজেটে পরের নামাজ আর কত সময় বাকি।
> • কিবলার দিক, বাছাই করা এলাকা থেকে; ফোনে কম্পাস থাকলে তা দিয়েও।
>
> সবার জন্য সহজ
> • বড় লেখা, বড় বোতাম, সহজ বাংলা; ফোনের লেখার আকার মেনে চলে।
> • মা-বাবার ফোনে সাজিয়ে দেওয়ার জন্য আলাদা সেটআপ।
> • মুখে বলে চালানো: মাইক চেপে বাংলায় বা ইংরেজিতে বলুন, যেমন “আসর কখন” বা “সূরা ইয়াসিন শোনাও”। উত্তর পর্দায় দেখায়, মুখেও বলে।
> • সব ঠিকমতো চলছে কি না, এক পাতায় দেখা যায়।
>
> আপনার তথ্য আপনার ফোনে
> • কোনো বিজ্ঞাপন নেই, কোনো ট্র্যাকিং নেই, অ্যাকাউন্ট লাগে না।
> • সব তথ্য শুধু এই ফোনে থাকে; অ্যাপ নিজে ইন্টারনেট ব্যবহার করে শুধু তিলাওয়াতের অডিও আনতে।
> • মাইক শোনে শুধু মাইক বোতাম চাপলে। কথাটা লেখায় রূপ দেয় ফোনের কথা চেনার সেবা (বেশিরভাগ ফোনে Google-এর); অ্যাপ আপনার কণ্ঠ রাখে না।
> • নিজের ব্যাকআপ ফাইল দিয়ে নতুন ফোনে সব ফিরিয়ে আনা যায়।
>
> মাসআলা বা ফতোয়ার জন্য বিজ্ঞ আলেমের শরণাপন্ন হোন।

Add a line for each new feature only once it is in the build.

Other listing fields:

- Category: Lifestyle (Books & Reference also fits). Tags: prayer times, Quran, reminders.
- Contact email: required by Play; it is also the privacy contact the policy points to (see section 6).
- Website: the app's own website (the one serving `/privacy`) or empty. No other site or description.
- Screenshots: phone screenshots from the app at its normal font size, Bengali UI (`docs/screenshots/` has
  web ones; take new ones from the app). No text on them claiming rankings or awards.

---

## 3. Play Console declarations

Copy-paste texts are in English, as Play's reviewers read them.

### Exact alarms: `USE_EXACT_ALARM` (and `SCHEDULE_EXACT_ALARM` from the local-notifications plugin)

Where: App content → Exact alarm permission (asked because `USE_EXACT_ALARM` is restricted).

> Tazkirah rings the Fajr (dawn prayer) and sehri (pre-dawn Ramadan meal) alarms the user sets, as an alarm clock:
> on the alarm stream, with a full-screen alarm screen, snooze and stop (AlarmManager.setAlarmClock). Its prayer-time
> reminders must come at the exact minute a prayer's time begins or is about to end, and it silences the phone for
> the congregation at the exact minute the user chose. A late alarm or reminder can come after the prayer's time has
> ended.

Honest note: Play grants `USE_EXACT_ALARM` to apps whose core function is an alarm clock or calendar. The Fajr and
sehri alarms are an alarm clock, but the reviewer may see the app as a reminder app. If the declaration is refused,
remove `USE_EXACT_ALARM` from `android/app/src/main/AndroidManifest.xml` and keep `SCHEDULE_EXACT_ALARM`: on Android
14+ the person then grants "Alarms & reminders" (the status page and the notification settings already show it as
needing a fix, with a button), and until then every alarm falls back to an inexact one (`setAndAllowWhileIdle`; the widget's minute tick to
`setWindow`). With both kept, `SCHEDULE_EXACT_ALARM` can be limited to Android 12 (`maxSdkVersion="32"` with
`tools:replace` on the plugin's entry).

### Full-screen intent: `USE_FULL_SCREEN_INTENT`

Where: App content → Full-screen intent (Android 14+). Choose "Alarm clock".

> The Fajr and sehri alarms show a full-screen alarm screen over the lock screen while they ring, like an alarm
> clock. Prayer-time reminders use it only when the user turns on full-screen reminders in the app.

If Play doesn't grant it by default, Android 14+ users can allow it in the app's settings; the app checks
`canUseFullScreenIntent()` (status page) and otherwise shows a normal high-priority notification.

### Foreground service type: `mediaPlayback` (`FOREGROUND_SERVICE_MEDIA_PLAYBACK`)

Where: App content → Foreground service permissions. Two services, both `mediaPlayback`:

> RecitationService: plays Quran recitation the user started (or a reminder's recitation the user turned on), and
> the Bengali reading of the meaning, to the end with the screen off; media controls in the notification.
> AlarmService: plays the sound of the Fajr or sehri alarm the user set until the user stops or snoozes it, with the
> screen off.
> Video: record starting a recitation and turning the screen off; and an alarm ringing on a locked phone.

Honest note: an alarm's sound is audio playback the user asked for, but Android 14 also has the `systemExempted`
type for alarm apps holding an exact-alarm permission. If the reviewer objects to `mediaPlayback` for AlarmService,
that is the type to move it to (with `FOREGROUND_SERVICE_SYSTEM_EXEMPTED`).

### Do Not Disturb access: `ACCESS_NOTIFICATION_POLICY`

No Play form. The person turns it on in the phone's settings ("Do Not Disturb access"), only if they want the
phone in Do Not Disturb during the congregation; without it the phone goes to vibrate. Say so if a reviewer asks.

### Display over other apps: `SYSTEM_ALERT_WINDOW`

No Play form. Optional, granted by the person in Settings, used only for full-screen reminders and alarm screens
while another app is open. Not available on Android Go phones; the app then uses the full-screen notification.

### Boot: `RECEIVE_BOOT_COMPLETED`

No declaration. Used to arrange the reminders, alarms, congregation silence and the widget again after a restart,
an app update or a change of clock or time zone.

### Microphone: `RECORD_AUDIO` (voice control)

No Play form (it is a runtime permission, not a restricted one). Optional: asked only the first time the person
presses a mic button, after the voice sheet has said in Bengali what happens (it listens only once a mic button is
pressed, for a few seconds; only what is said goes to the phone's speech recognition service, Google's on most
phones, to be turned into text; the app keeps no voice and sends it to no server of its own; button "ঠিক আছে, শুরু
করুন"). That screen is the in-app disclosure before Android's own prompt. Used only through Android's
`SpeechRecognizer` while the sheet listens (it stops by itself when the person stops speaking): no background
listening, no wake word, never listening again by itself, nothing recorded or kept. Refused: no voice control, the
rest of the app unchanged; refused for good: আমল › ভয়েস says how to allow it in the phone's settings.
`android.hardware.microphone` is `required="false"`, so phones without a microphone still install the app (no mic
buttons). `<queries>` names only `android.speech.RecognitionService` and `TTS_SERVICE` (Android 11+ package
visibility, to find the phone's speech recognition and text-to-speech services); no `QUERY_ALL_PACKAGES`.
Answers are spoken by the phone's own text-to-speech (no permission).

If a reviewer asks, the short version:

> Voice control is optional. The microphone is used only after the user presses a mic button, for a few seconds,
> through Android's SpeechRecognizer, to understand a short spoken request such as "when is Asr". The app receives
> only the text, acts on it on the device and keeps nothing; it never records, stores or uploads audio, and never
> listens in the background.

### Location

Foreground only (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`), optional, never `ACCESS_BACKGROUND_LOCATION`,
so no location declaration. Used once when the person taps "বর্তমান লোকেশন ব্যবহার করুন" to find their area for
prayer times and the qibla direction; it stays on the phone. The qibla page's compass is the phone's rotation sensor
(no permission), read only while that page is open.

### Other App content answers

- Ads: No ads.
- App access: All functionality is available without special access (no accounts or logins; the first-run setup
  only asks for the area and the reminders wanted).
- Target audience: 18 and over (13–17 can be added; do not select under 13, which brings the Families policy).
- News app: No. Government app: No. Financial features: None (the zakat reminder is a date reminder, not a service).
  Health: No.

---

## 4. Data safety (matches the privacy page)

| Question | Answer | Why |
|---|---|---|
| Does your app collect or share any of the required user data types? | **No** for everything but audio; for audio see "Voice control" below (recommended: **Yes**, Audio only) | Everything the app keeps is on the phone (WebView storage, shared preferences, `files/`). Location is used on the phone only (on-device processing is not collection). The app's own only network use is fetching recitation audio from everyayah.com and the same recordings' mirrors (cdn.islamic.network, verses.quran.com, quranicaudio.com): the request names an ayah and carries no user data. Links, sharing and the Play Store page open only when tapped. |
| Is all user data encrypted in transit? | Yes (asked once anything is declared): all requests are HTTPS, and the speech recognition service's too. | |
| Do you provide a way for users to request deletion? | Nothing is kept anywhere but on the phone: the app has "আমার সব তথ্য মুছে ফেলুন" (আমল page), and uninstalling removes everything. No spoken audio or text is kept at all. Answer with the form's wording at the time. | |
| Data shared with third parties | None | |

### Voice control (the microphone): the owner's decision

What happens, exactly: while the person presses a mic button, the phone's own speech recognition service (a separate
app with its own privacy policy: Google's speech services on most phones, over the internet; on some phones, with the
language downloaded, on the phone itself) records the speech and turns it into text. The app never receives the
audio, only up to five versions of the text; it matches them on the phone at once, keeps none of it (no history, no
logs, nothing in the backup) and sends nothing to any server of its own. Answers are spoken by the phone's own
text-to-speech, on the phone.

So, strictly, the app collects no audio: it never handles or transmits the recording, and the recognition service
is not an SDK inside the app. But Play's reviewers see `RECORD_AUDIO` in the manifest, and on most phones the speech
does leave the phone, started from this app. **Recommended answer (the owner decides): declare it, conservatively.**

- Data types: **Audio › Voice or sound recordings**: collected **Yes**, shared **No** (the person starts each
  transfer by pressing the mic, and it goes to the phone's own service).
- Is this data processed ephemerally? **Yes** (nothing is kept).
- Is this data required or optional? **Optional** (users can choose: voice control is never needed).
- Why is it collected? **App functionality** only (not analytics, ads, personalization or account management).
- Nothing else changes: no text of what was said is declared, as it never leaves the phone from the app.

The other answer, **No** (as before voice control), is defensible on the reading above, but it is the one a reviewer
may question; if it is chosen, keep the explanation above ready for them. Either way the privacy page
(`src/app/privacy/page.tsx`, "ভয়েসে বলা (মাইক)") already says all of this in Bengali and in its English summary.

Android's own Auto Backup (on in the manifest, recitation downloads excluded) is the phone's backup service in the
person's Google account, end-to-end encrypted on Android 9+ with a screen lock; the developer can't read it, and it
is mentioned on the privacy page. The website (email and web push reminders, server-side settings) is not part of
the Android app and not part of this form.

---

## 5. Content rating (IARC questionnaire)

- Category: Reference, News, or Educational.
- Violence, sexuality, language, controlled substances, gambling: No. The text is the Quran and hadith; some passages
  speak of punishment in the hereafter (text only, shown in reminders only when the person chooses the "সতর্কবাণী"
  kind). If the questionnaire asks about content that may frighten young children, answer from that.
- Users interact or exchange content: No (sharing goes through the phone's own share sheet to apps the person picks).
- Shares the user's location with others: No. Digital purchases: No. Unrestricted internet or browser: No (links
  open the phone's browser).
- Expected: Everyone / PEGI 3 (possibly 7 in some regions if the frightening-content question is answered yes).

## 6. Target API level and policy notes

- targetSdk 36 meets Play's yearly target rule (API 35 for new apps and updates since 31 Aug 2025, and API 36 by the
  same yearly step from about 31 Aug 2026). Check the notice in Play Console before each upload; the next step will
  want API 37.
- Privacy policy URL: `https://<website>/privacy` (works without setup on the website; in the app it is under
  About → "পুরো গোপনীয়তা নীতি পড়ুন").
- Play wants a privacy contact in the policy. The page now points to the developer email on the store listing;
  adding an email address to the page itself is the owner's decision (no website or description to be added).
- No forced updates and no update checks: About's "Play Store-এ আপডেট দেখুন" (app only) just opens the store page.

---

## 7. Before each release: phone checklist

Install from an internal testing track (a Play install: "Allow restricted settings" is then not needed), then on
each of: **Xiaomi/Redmi (MIUI or HyperOS), Vivo, Oppo, Realme, Symphony (often Android Go), and one phone each on
Android 11 and Android 12**:

1. Setup: area by the list and by "বর্তমান লোকেশন ব্যবহার করুন"; notifications allowed; the status page shows everything fine or
   names the fix (Autostart / Auto launch / Background startup / battery).
2. Reminders at the exact minute with the screen off for an hour, after swiping the app away, and after a restart.
   Look at "রিমাইন্ডার সময়মতো আসছে কি না" on the status page.
3. Full-screen reminder over another app and over the lock screen (Xiaomi, Oppo, Vivo, Realme: "Show on lock screen"
   and "Display pop-up windows while running in the background" in Other permissions). On Android Go: the
   full-screen notification instead.
4. Fajr alarm on a locked phone with the screen off: rings, snooze, stop; sehri alarm in Ramadan settings.
5. Congregation silence: vibrate, and Do Not Disturb when granted; the phone comes back afterwards.
6. Recitation with the screen off to the end of a surah; a call stops and resumes it; a surah download finishes with
   the screen off.
7. Widget: add it, resize small and large, dark mode; minutes count down with the screen on; it moves on at the
   prayer time and at midnight; right after a restart and after changing the time or time zone; "অ্যাপ খুলুন" after
   "আমার সব তথ্য মুছে ফেলুন"; tapping opens the home page; TalkBack reads it. On Android 11 and 12 check resizing
   (12 uses the size list, 11 portrait and landscape).
8. Khatm plan: start, mark and unmark paras, finish, start another; the home line.
9. Backup file: save, then restore on a second phone; Android's own backup on a phone change if possible.
10. "আমার সব তথ্য মুছে ফেলুন": reminders, alarms and silence stop; the widget asks for the app.
11. Font size at the phone's largest setting and TalkBack on the home page, a reminder, the khatm page and About.
12. About: the version matches the build; "Play Store-এ আপডেট দেখুন" opens the store (or the website without it).
13. Qibla (home → "কিবলার দিক"): the dial turns with the phone held flat and agrees with the local mosque's
    qibla; next to a speaker or a magnet, "আগে কম্পাস ঠিক করুন" with the figure-eight line replaces the verdict
    (no "কিবলার দিকে", no degrees to turn) until the phone says its compass is good again.
14. Share: an ayah, a hadith and a dua as text and as a picture to WhatsApp and Messenger; a long hadith comes as
    two or three pictures, each with the citation and grade.
15. Voice (on at least one phone with Google's speech services and one without, or with them turned off: there no
    mic buttons, and আমল › ভয়েস says so):
    - First press of the home's "বলুন": the intro, then Android's microphone prompt; "Deny" once asks again at the
      next press; "Don't allow" for good shows the note in আমল › ভয়েস.
    - "আসর কখন" answered on screen and aloud in Bengali; with the Bengali voice removed, shown only, with the
      note and "কণ্ঠ নামানোর উপায় দেখুন" (opens আমল › ভয়েস). The same in English with "ভয়েসের ভাষা" English.
    - "যোহর পড়েছি" ticks with "ফিরিয়ে নিন" for 10 seconds; "তিন দিন নামাজের রিমাইন্ডার বন্ধ রাখো" asks first,
      and "বন্ধ রাখো" said back is a yes, "চালু রাখো" a no; "সূরা কাফ শোনাও" offers two, "আঠারো" said back picks
      আল-কাহফ; "সব তথ্য মুছে দাও" only opens the page.
    - A recitation playing: it holds while the sheet listens and goes on afterwards; "থামো" pauses it.
    - The widget's mic and the app icon's long-press "ভয়েসে বলুন" open the app listening; the back button
      closes the sheet; the mic never starts by itself, and nothing listens after the sheet closes (the
      status bar's mic dot goes out).
    - Airplane mode: "ইন্টারনেট নেই। ভয়েস বুঝতে ইন্টারনেট লাগে।" unless the language is downloaded (the sheet and
      আমল › ভয়েস offer it where the phone can); the largest font: the home's mic is round, the sheet scrolls and its buttons stay reachable; TalkBack
      reads the sheet.
