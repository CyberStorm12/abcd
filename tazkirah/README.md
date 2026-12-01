# তাযকিরাহ · تَذْكِرَة

> «নিশ্চয় এটা এক উপদেশ, অতএব যে চায় সে তার রবের দিকে পথ অবলম্বন করুক!» — সূরা আল-মুযযাম্মিল ৭৩:১৯

যে আমলগুলো বাদ পড়ে যায় (যেমন পাঁচ ওয়াক্ত নামাজ), ঠিক সময়ে **কুরআনের আয়াত ও সহীহ/হাসান হাদিসের হুবহু উদ্ধৃতি** দিয়ে
মোবাইলে নোটিফিকেশন বা ইমেইলে মনে করিয়ে দেয় এমন একটি ওয়েব অ্যাপ (PWA)। সাথে সম্পূর্ণ কুরআন ও ১৭টি হাদিস গ্রন্থ পড়া ও খোঁজার ব্যবস্থা।

<p align="center">
  <img src="docs/screenshots/welcome.png" width="200" alt="স্বাগত পাতা">
  <img src="docs/screenshots/onboarding.png" width="200" alt="আমল বাছাই">
  <img src="docs/screenshots/today.png" width="200" alt="আজকের পাতা">
  <img src="docs/screenshots/reminder.png" width="200" alt="রিমাইন্ডার">
  <img src="docs/screenshots/quran.png" width="200" alt="কুরআন ও হাদিসে উদ্ধৃত আয়াত">
</p>

## মূলনীতি

1. **কুরআন ও হাদিসের বাইরে কিছু নয়।** অ্যাপের প্রতিটি ধর্মীয় বক্তব্য কুরআন বা হাদিসের মূল পাঠ থেকে হুবহু নেওয়া, রেফারেন্সসহ।
   কোনো সারাংশ, ব্যাখ্যা, ফতোয়া বা এআই-লেখা টেক্সট নেই। অ্যাপের নিজের লেখা অংশ (যেমন “আসরের সময় হয়েছে”) শুধু সময় বা কাজ বোঝায়।
2. **রিমাইন্ডারে শুধু সহীহ ও হাসান হাদিস।** বুখারী ও মুসলিম ছাড়া অন্য গ্রন্থের হাদিসের মান উৎসে থাকা মুহাদ্দিসদের মান-নির্ণয়
   (প্রধানত আলবানী) থেকে নেওয়া; কোনো মুহাদ্দিস যঈফ বললে তা গ্রহণযোগ্য ধরা হয় না।
3. **যন্ত্রে যাচাই।** `npm run data:reminders` প্রতিটি রেফারেন্স কর্পাসে আছে কি না, হাদিসের মান সহীহ/হাসান কি না, আর নোটিফিকেশনের
   ছোট উদ্ধৃতিটি মূল বাংলা পাঠের হুবহু অংশ কি না — মিলিয়ে দেখে; কোথাও না মিললে বিল্ড ব্যর্থ হয়।

> ⚠️ রিমাইন্ডারের উদ্ধৃতিগুলো (`src/content/passages/`) বাছাই ও মূল পাঠের সাথে মেলানো হয়েছে, তবু জনসাধারণের জন্য চালুর আগে একজন
> বিজ্ঞ আলেম দিয়ে পুরো তালিকাটি একবার রিভিউ করিয়ে নেওয়া উচিত। পুরো তালিকা অ্যাপের `/about` পাতাতেও দেখা যায়।

## যা যা আছে

- **আমল বাছাই** — ২৩টি আমল, চার ভাগে: ফরজ ইবাদত, নিয়মিত আমল, সম্পর্ক ও আচরণ, যা থেকে বাঁচতে চান।
  নামাজের ক্ষেত্রে কোন ওয়াক্তগুলো বাদ পড়ে তা আলাদা করে বেছে নেওয়া যায়।
- **ঠিক সময়ে রিমাইন্ডার** — ওয়াক্তের শুরুতে (adhan-js দিয়ে এলাকাভিত্তিক হিসাব, ডিফল্ট করাচি/হানাফি), জুমার দিনে, রমজানে সাহরির আগে,
  রাতের শেষ তৃতীয়াংশে (তাহাজ্জুদ), বা নিজের বেছে নেওয়া সময়ে।
- **“ওয়াক্ত শেষ হয়ে যাচ্ছে” রিমাইন্ডার** — নামাজ আদায় করে টিক না দিলে ওয়াক্ত শেষ হওয়ার ২০ মিনিট আগে আরেকবার।
- **সতর্কবাণী / ফজিলত / সব ধরনের** — ব্যবহারকারী বেছে নেন। “সতর্কবাণী” মানে শুধু সেই আয়াত/হাদিস যার লেখাতেই পরিণাম
  (শাস্তি, জাহান্নাম, লা'নত, আমল নষ্ট, জান্নাত থেকে বঞ্চিত…) বলা আছে; শুধু আদেশ বা ঘটনা “নির্দেশনা” হিসেবে আলাদা থাকে।
  ওয়াক্ত-নির্দিষ্ট হাদিস (যেমন আসর-সংক্রান্ত) শুধু সেই ওয়াক্তে আসে।
- **পুনরাবৃত্তি যত দেরিতে সম্ভব** — প্রতিটি আমলের উদ্ধৃতি একটি স্থির ক্রমে ঘোরে; পুরো তালিকা শেষ না হলে কোনোটি আবার আসে না
  (`src/lib/schedule.ts`)।
- **ওয়েব পুশ নোটিফিকেশন** (Android, ডেস্কটপ; iOS ১৬.৪+ হোম স্ক্রিনে যোগ করলে) ও **ইমেইল** (ডাবল অপ্ট-ইন, এক ক্লিকে আনসাবস্ক্রাইব)।
- **কুরআন পড়া** — উসমানি আরবি, তিনটি বাংলা অনুবাদ (যাকারিয়া, তাইসীরুল কুরআন, মুহিউদ্দীন খান), ইংরেজি, আয়াতভিত্তিক তিলাওয়াত (আল-আফাসি; পুরো সূরা একটানা, একটি সার্ভার না পেলে একই রেকর্ডিং আরেকটি থেকে — `src/lib/recitation.ts`;
  অ্যাপে ওয়েবভিউ না বাজাতে পারলে ফোনের নিজস্ব প্লেয়ারে, `RecitationPlugin`),
  বুকমার্ক, যেখানে থেমেছিলেন সেখান থেকে শুরু, পারা অনুযায়ী তালিকা।
- **আয়াত ↔ হাদিস** — কোন হাদিসের আরবি পাঠে কোন আয়াত হুবহু উদ্ধৃত হয়েছে, তা প্রোগ্রাম আরবি পাঠ মিলিয়ে বের করে (৭৪২টি আয়াতে প্রায় ২,৯০০ সংযোগ)।
  এটি তাফসির নয় — শুধু শাব্দিক মিল।
- **হাদিস গ্রন্থ** — বুখারী, মুসলিম, আবু দাউদ, তিরমিযী, নাসাঈ, ইবনে মাজাহ, মুয়াত্তা (বাংলাসহ); মুসনাদে আহমাদ, দারিমী, রিয়াদুস সালেহীন,
  আদাবুল মুফরাদ, বুলুগুল মারাম, মিশকাত, শামায়েল (আরবি-ইংরেজি); চল্লিশ হাদিসের তিনটি সংকলন। মোট ৫০,৬০৩টি হাদিস, মান-নির্ণয়সহ।
- **খোঁজা** — বাংলা/ইংরেজি/আরবিতে পূর্ণপাঠ সার্চ (নামাজ/নামায/সালাত ধরনের বানানভেদ ধরে), “২:২৫৫” বা “বুখারী ৫২৭” লিখে সরাসরি যাওয়া।
- **নামাজ ট্র্যাকার** — দিনের পাঁচ ওয়াক্তে টিক, গত ৭ দিনের চিত্র।
- অ্যাকাউন্ট লাগে না; ডিভাইস একটি এলোমেলো কোডে চেনা হয়। হালকা ও অন্ধকার থিম।

## চালু করা (ডেভেলপমেন্ট)

```bash
cd tazkirah
npm install
npm run data          # কুরআন ও হাদিস ডাউনলোড (~১৫০ MB) → data/corpus.db তৈরি → রিমাইন্ডার লাইব্রেরি যাচাই
cp .env.example .env  # নিচের “কনফিগারেশন” দেখুন
npm run dev           # http://localhost:3000
```

ডেভেলপমেন্টে SMTP না দিলে ইমেইল পাঠানোর বদলে `.mail-outbox/` ফোল্ডারে `.eml` ও `.html` হিসেবে জমা হয়।

## কনফিগারেশন (`.env`)

| ভেরিয়েবল | কাজ |
|---|---|
| `APP_URL` | অ্যাপের পাবলিক ঠিকানা (ইমেইলের লিংক ও নোটিফিকেশনে চাপ দিলে যেখানে যাবে) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | ওয়েব পুশ — `npm run vapid` চালিয়ে কী তৈরি করুন |
| `SMTP_URL`, `MAIL_FROM` | ইমেইল — যেকোনো SMTP (Gmail অ্যাপ পাসওয়ার্ড, Brevo, Resend, Mailgun, SES…) |
| `SCHEDULER` | `on` (ডিফল্ট): `next start` প্রসেসের ভেতরেই প্রতি ৩০ সেকেন্ডে রিমাইন্ডার পাঠায় |
| `CRON_SECRET` | সার্ভারলেস হোস্টে `SCHEDULER=off` দিয়ে প্রতি মিনিটে `GET /api/cron?key=…` কল করুন |

পুশ নোটিফিকেশনের জন্য সাইট অবশ্যই HTTPS-এ থাকতে হবে (localhost ছাড়া)।

## প্রোডাকশন

**VPS / নিজের সার্ভার**

```bash
npm ci && npm run data && npm run build
npm start             # ওয়েব অ্যাপ + রিমাইন্ডার শিডিউলার একসাথে
```

**Docker**

```bash
docker build -t tazkirah .
docker run -d -p 3000:3000 --env-file .env -v tazkirah-state:/app/state tazkirah
```

ব্যবহারকারীদের তথ্য (`app.db`) `/app/state` ভলিউমে থাকে; কুরআন-হাদিস ডেটাবেস ইমেজের ভেতরেই থাকে।

**সার্ভারলেস (যেমন Vercel)**: SQLite ফাইলের জন্য স্থায়ী ডিস্ক লাগে, তাই VPS/Docker (Railway, Fly.io, Render, DigitalOcean) উপযুক্ত।
শিডিউলার আলাদা চালাতে চাইলে `SCHEDULER=off` দিয়ে অ্যাপ চালান এবং অন্য কোথাও `npm run worker` চালান বা `/api/cron` কল করুন।

## Android অ্যাপ (APK)

একই কোড থেকে একটি **অফলাইন Android অ্যাপ** তৈরি হয়:

- পুরো কুরআন ও ১৭টি হাদিস গ্রন্থ অ্যাপের ভেতরেই থাকে — ইন্টারনেট ছাড়াই পড়া ও খোঁজা যায় (শুধু তিলাওয়াত শুনতে ইন্টারনেট লাগে)।
- প্রথমবার খুললে আগে একটি সেটআপ (আমল ও তার সময়, রিমাইন্ডারের ধরন, এলাকা, নোটিফিকেশন, পুরো স্ক্রিন) — সেটি শেষ না হলে
  অ্যাপের বাকি অংশ খোলে না (`needsSetup`, `src/lib/store.ts`; সেটআপে নতুন ধাপ এলে `SETUP_VERSION` বাড়ালে সবাইকে একবার দেখায়)।
- রিমাইন্ডার ফোনেই নির্ধারিত হয় (লোকাল নোটিফিকেশন) — কোনো সার্ভার লাগে না, ফোন রিস্টার্ট হলেও থাকে।
  অ্যাপ খুললেই আগামী ১৪ দিনের রিমাইন্ডার নতুন করে সাজানো হয়; নামাজে টিক দিলে সেই ওয়াক্তের "শেষ হয়ে যাচ্ছে" রিমাইন্ডার বাদ পড়ে।
- ইমেইল রিমাইন্ডার শুধু ওয়েব সংস্করণে (তার জন্য সার্ভার লাগে)।

বানাতে লাগবে JDK 21 ও Android SDK (platform 36, build-tools 36; `ANDROID_HOME` সেট করা):

```bash
npm run data          # একবার: কর্পাস ডেটাবেস ও রিমাইন্ডার লাইব্রেরি
npm run android       # স্ট্যাটিক বিল্ড → অফলাইন ডেটা → Capacitor sync → Gradle
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

কীভাবে কাজ করে: `BUILD_TARGET=android` দিলে Next.js স্ট্যাটিক এক্সপোর্ট করে এবং শুধু `*.mobile.tsx` রুটগুলো নেয়;
হাদিস, সার্চ ও রিমাইন্ডার পাতা ফোনে বান্ডেল করা JSON থেকে চলে (`scripts/data/mobile.ts`)। নেটিভ অংশ Capacitor 8 (`android/`)।
আইকন ও স্প্ল্যাশ: `node scripts/android-res.cjs`। Play Store-এ দিতে হলে নিজের keystore দিয়ে `bundleRelease` সাইন করতে হবে।


### পুরো স্ক্রিন জুড়ে রিমাইন্ডার

রিমাইন্ডারের সময় নোটিফিকেশনের পাশাপাশি আয়াত/হাদিসটি পুরো স্ক্রিন জুড়ে আসে — যে অ্যাপই খোলা থাকুক, লক স্ক্রিনেও;
পেছনের সবকিছু ঝাপসা (Android 12+ এ blur, তার আগে গাঢ় পর্দা)। ৫ সেকেন্ড পর “বুঝেছি” বাটনে স্পষ্ট চাপ দিলেই কেবল সরে —
স্ক্রল বা সোয়াইপ বাটনের ওপর দিয়ে গেলেও নয়, ব্যাক বা হোম চাপলেও নয়। ফোন/ভিডিও কলের সময় কলের পর্দা ঢাকে না; কল শেষে আসে।
এর জন্য ব্যবহারকারীকে একবার “Display over other apps” অনুমতি দিতে হয় (সেটআপে বা “আমল” পাতা থেকে)।
নেটিভ অংশ: `android/app/src/main/java/app/tazkirah/` — `ReminderOverlayPlugin` (ওয়েব অ্যাপ থেকে সময়সূচি নেয়),
`ReminderStore` (একটিমাত্র exact alarm, পরেরটির জন্য বারবার সেট হয় — Android-এর ৫০০ অ্যালার্মের সীমার ভেতরে থাকতে),
`ReminderAlarmReceiver` (কোথায় দেখাবে ঠিক করে), `ReminderView` (পর্দাটি ও তার বাটন), `ReminderWindow` (ফোন ব্যবহারের সময়:
অন্য সব অ্যাপের ওপরে আলাদা একটি উইন্ডো, যা হোম বা অ্যাপ বদলালেও থাকে; স্ক্রিন বন্ধ হলে লক স্ক্রিনের পর্দায় চলে যায়),
`ReminderActivity` (লক স্ক্রিনে; সেখান থেকে বেরিয়ে গেলে রিমাইন্ডার উইন্ডোতে চলে যায়), `ReminderBootReceiver`।
**রিমাইন্ডারে অডিও** (দুটি আলাদা সুইচ, ডিফল্ট বন্ধ): (১) আয়াতের তিলাওয়াত — রিমাইন্ডারে কুরআনের আয়াত থাকলে আসার সাথে সাথে সেই
আয়াতগুলোর তিলাওয়াত (আল-আফাসি); (২) বাংলায় পড়ে শোনানো — পর্দার বাংলা লেখা (আয়াতের অর্থ বা হাদিস) হুবহু, ফোনের নিজস্ব
বাংলা text-to-speech কণ্ঠে (`BengaliVoice`; বাংলায় এসব পাঠের কোনো রেকর্ডিং নেই), তিলাওয়াতের পরে। পুরো স্ক্রিনের সাথে, বা পুরো
স্ক্রিন বন্ধ থাকলে শুধু নোটিফিকেশনের সাথে। `RecitationService` (foreground media service, যাতে স্ক্রিন বন্ধ থাকলেও শেষ পর্যন্ত
বাজে; নোটিফিকেশনে “থামান”), `AyahPlayer` (একাধিক সার্ভার পালা করে); সাইলেন্ট/ভাইব্রেট/ডু-নট-ডিস্টার্ব বা কলে বাজে না;
“বুঝেছি” চাপলে থামে। ফোনে বাংলা কণ্ঠ না থাকলে সেটিংসে ডাউনলোডের বোতাম দেখায়।
কলের কারণে আটকে থাকা রিমাইন্ডার অ্যাপের ভেতরের টাইমারে নয়, অ্যালার্মে ২০ সেকেন্ড পরপর দেখে (৩০ মিনিট পর্যন্ত), যাতে
Android অ্যাপটি বন্ধ বা ফ্রিজ করলেও কল শেষে আসে। ওয়েব দিক: `src/lib/overlay.ts`, `src/lib/local-notify.ts`।

## কাজের স্ক্রিপ্ট

| কমান্ড | কাজ |
|---|---|
| `npm run data:fetch` | উৎস থেকে কাঁচা ডেটা ডাউনলোড (`data/raw/`) |
| `npm run data:build` | `data/corpus.db` তৈরি: কুরআন, হাদিস, সার্চ ইনডেক্স, আয়াত↔হাদিস সংযোগ |
| `npm run data:reminders` | `src/content/passages/`-এর প্রতিটি রেফারেন্স যাচাই করে `src/content/generated/library.json` লেখে |
| `REPORT=full npm run data:reminders` | রিভিউয়ের জন্য প্রতিটি উদ্ধৃতির পূর্ণ পাঠ প্রিন্ট করে |
| `DEEDS=salah,quran npx tsx scripts/data/reminders.ts` | শুধু এই আমলগুলো যাচাই (কিছু লেখে না) |
| `npm run ref -- bukhari:527 muslim:82a q:19:59` | যেকোনো রেফারেন্সের পাঠ ও মান দেখা |
| `npm run ref -- --search "সালাত ছেড়ে"` | হাদিসে খোঁজা (শুধু সহীহ/হাসান) |
| `npm test` | ইউনিট ও ইন্টিগ্রেশন টেস্ট |
| `npm run vapid` | পুশের VAPID কী তৈরি |
| `npm run worker` | আলাদা প্রসেসে শিডিউলার |
| `npm run android` | অফলাইন Android APK তৈরি |

## রিমাইন্ডারে নতুন উদ্ধৃতি যোগ করা

`src/content/passages/<আমল>.json`-এ শুধু রেফারেন্স যোগ করুন — টেক্সট নয়:

```json
{ "ref": "muslim:82a", "tone": "warning", "excerpt": "বান্দা এবং শিরক ও কুফরের মধ্যে পার্থক্য হচ্ছে সালাত ছেড়ে দেয়া।" }
```

হাদিসের `excerpt` (নোটিফিকেশনে যা দেখায়) বাধ্যতামূলক এবং মূল বাংলা পাঠের হুবহু অংশ হতে হবে; শুধু এক ওয়াক্তের হাদিসে
`"prayers": ["asr"]` দিন। `tone` ঠিক হয় যা দেখানো হয় তা দিয়ে: পরিণাম বলা থাকলে `warning`, পুরস্কার বলা থাকলে `virtue`,
শুধু আদেশ/নিয়ম/ঘটনা হলে `guidance`। তারপর `npm run data:reminders` চালান — একই হাদিসের অন্য সনদ (`82a`/`82b`), একই আয়াত দুবার,
বা দুই আমলে একই লেখা থাকলেও বিল্ড থামবে।
রেফারেন্সের নম্বর sunnah.com-এর মতো; সহীহ মুসলিমে ফুয়াদ আবদুল বাকী নম্বর, একাধিক সনদ হলে ক, খ… (`82a`, `82b`)।

## উৎস ও কৃতজ্ঞতা

- কুরআন: [Quran.com API](https://quran.com) (উসমানি ও ইমলায়ি পাঠ; অনুবাদ: ড. আবু বকর মুহাম্মাদ যাকারিয়া, তাইসীরুল কুরআন — তাওহীদ পাবলিকেশন্স,
  Saheeh International) ও [fawazahmed0/quran-api](https://github.com/fawazahmed0/quran-api) (মাওলানা মুহিউদ্দীন খান)
- হাদিস: [fawazahmed0/hadith-api](https://github.com/fawazahmed0/hadith-api) (আরবি/বাংলা/ইংরেজি ও মান-নির্ণয়),
  [AhmedBaset/hadith-json](https://github.com/AhmedBaset/hadith-json) (sunnah.com থেকে সংকলিত অতিরিক্ত গ্রন্থ)
- তিলাওয়াত: [everyayah.com](https://everyayah.com) · নামাজের সময়: [adhan-js](https://github.com/batoulapps/adhan-js)
- ফন্ট: Amiri Quran, Amiri, Tiro Bangla, Noto Serif/Sans Bengali (Google Fonts, OFL)

অনুবাদগুলোর স্বত্ব সংশ্লিষ্ট অনুবাদক/প্রকাশকের; বাণিজ্যিক ব্যবহারের আগে তাঁদের শর্ত দেখে নিন।

তৈরি করেছে **QBEXEL** · প্রতিষ্ঠাতা: ইফতেখার মাহমুদ আলভি ও সামিউল আলম খান রিয়াদ

---

## English summary

**Tazkirah** is a Bengali-first PWA that reminds users of the Islamic deeds they want to keep up (the five daily prayers,
Jumu'ah, Quran recitation, kindness to parents, avoiding backbiting, …) at the right moment — prayer times computed for their
location, or a time they choose — via web push and/or email. Every reminder is a **verbatim** Quran ayah or **sahih/hasan**
hadith with its reference; the app writes no religious content of its own. The catalog (`src/content/passages/*.json`)
holds only references; `npm run data:reminders` fails the build if a reference is missing, a hadith
is graded weak, a notification excerpt is not an exact substring of the source translation, or the same text appears twice.
Each passage is tagged by what its shown text states: a consequence of neglect (`warning`), a reward (`virtue`), or
neither (`guidance`); a user who picks warnings gets only warnings. Each deed's passages rotate in a fixed order, so
none comes back before the whole list has been shown.

Also included: a full Quran reader (Uthmani script, three Bengali translations, English, per-ayah audio, bookmarks), 17 hadith
collections (50,603 narrations with grades), full-text search in Bengali/English/Arabic, and automatic detection of hadiths
that literally quote an ayah.

Stack: Next.js 16 (App Router), React 19, Tailwind CSS 4, SQLite (better-sqlite3, FTS5), adhan-js, web-push, nodemailer.
Run `npm install && npm run data && npm run dev`. See the tables above for configuration and deployment.
