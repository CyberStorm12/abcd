import type { Metadata } from "next";
import Link from "next/link";
import { Divider } from "@/components/ornament";
import { IS_APP } from "@/lib/target";

export const metadata: Metadata = {
  title: "গোপনীয়তা নীতি",
  description: "তাযকিরাহ অ্যাপ ও ওয়েবসাইট কোন তথ্য কোথায় রাখে, কোন অনুমতি কেন চায়, আর সব তথ্য কীভাবে মোছা যায়।",
};

/*
 * The privacy policy of both the Android app and the website, the same page in both builds (on the website it is
 * also the Play Store's privacy-policy address). It says what the code does; when the code changes what is kept
 * or sent, this page changes with it, and so does UPDATED:
 * - the app: state in the WebView's storage and the native side's shared preferences and files, on the phone
 *   only; the network only for recitation audio (the hosts in src/lib/recitation.ts); voice control
 *   (VoicePlugin.java, src/lib/voice-native.ts): the microphone only while the mic is pressed, the words made out
 *   by the phone's speech recognition service, nothing kept or sent by the app, answers said by the phone's
 *   text-to-speech; Android's own backup (res/xml/backup_rules.xml, data_extraction_rules.xml); the permissions
 *   in AndroidManifest.xml and the plugins' merged ones (POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM, RECORD_AUDIO);
 * - the website: what src/server/appdb.ts keeps and prune() drops; the wipe in components/amal.tsx.
 */
const UPDATED = "৩ ডিসেম্বর ২০২৬";
const AMAL_HREF = IS_APP ? "/amal/" : "/amal";

/** A point with its lead words in bold. */
function Point({ lead, children }: { lead: string; children: React.ReactNode }) {
  return (
    <p className="leading-8 text-ink-2">
      <strong className="font-semibold text-ink">{lead}</strong> {children}
    </p>
  );
}

const PERMISSIONS: [name: string, why: string][] = [
  ["নোটিফিকেশন", "রিমাইন্ডার ও অ্যালার্ম দেখাতে।"],
  ["ঠিক সময়ে অ্যালার্ম", "রিমাইন্ডার, ফজর ও সাহরির অ্যালার্ম আর জামাতের নীরব সময় ঠিক মিনিটে শুরু করতে, আর উইজেটের মিনিট ঠিক রাখতে।"],
  ["লক স্ক্রিনে পুরো পর্দা", "ফোন লক থাকলেও অ্যালার্ম ও রিমাইন্ডারের পর্দা দেখাতে, যেমন ঘড়ির অ্যালার্ম দেখায়।"],
  ["অন্য অ্যাপের ওপরে দেখানো (ঐচ্ছিক)", "পুরো পর্দার রিমাইন্ডার চালু করলে, অন্য অ্যাপ খোলা থাকলেও রিমাইন্ডার ও অ্যালার্ম সামনে আনতে।"],
  ["বিরক্ত করবেন না (ঐচ্ছিক)", "আপনি চালু করলে জামাতের সময় ফোনকে ‘বিরক্ত করবেন না’-তে নিতে। না দিলে ফোন শুধু ভাইব্রেটে যায়।"],
  ["অবস্থান (ঐচ্ছিক)", "‘বর্তমান লোকেশন ব্যবহার করুন’ চাপলে আপনার এলাকা খুঁজতে, নামাজের সময় আর কিবলার দিক হিসাবের জন্য। তালিকা থেকে জেলা বেছে নিলে এটি লাগে না।"],
  ["ফোন চালু হলে চলা", "ফোন আবার চালু হলে, অ্যাপ আপডেট হলে বা ঘড়ি বদলালে রিমাইন্ডার, অ্যালার্ম আর উইজেট আবার সাজাতে।"],
  ["স্ক্রিন বন্ধেও চলা", "স্ক্রিন বন্ধ থাকলেও তিলাওয়াত, ‘শুনুন’ আর অ্যালার্মের শব্দ শেষ পর্যন্ত চালাতে, আর সূরার ডাউনলোড শেষ করতে।"],
  ["কম্পন", "অ্যালার্ম আর গণনার ছোট কম্পনের জন্য।"],
  ["মাইক্রোফোন (ঐচ্ছিক)", "ভয়েসে বলতে: মাইক বোতাম চাপলে শুধু তখনই কয়েক সেকেন্ড শোনে। না দিলে ভয়েসে বলা যায় না, বাকি অ্যাপ চলে।"],
  ["ইন্টারনেট", "অ্যাপ নিজে শুধু তিলাওয়াতের অডিও আনতে।"],
];

export default function PrivacyPage() {
  return (
    <div className="rise mx-auto max-w-2xl gutter pt-8 pb-10 sm:px-6">
      <h1 className="display text-[2.1rem] text-ink">গোপনীয়তা নীতি</h1>
      <p className="mt-2 text-[0.95rem] text-ink-3">তাযকিরাহ অ্যাপ (Android) ও ওয়েবসাইট · সর্বশেষ হালনাগাদ: {UPDATED}</p>

      <section aria-labelledby="short" className="mt-8">
        <h2 id="short" className="display text-[1.4rem]">
          সংক্ষেপে
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 leading-8 text-ink-2">
          <li>কোনো বিজ্ঞাপন নেই। কোনো ট্র্যাকিং বা ব্যবহারের হিসাব (analytics) নেই। অ্যাকাউন্ট খুলতে হয় না।</li>
          <li>নাম, ফোন নম্বর বা ইমেইল ছাড়াই সব চলে।</li>
          <li>অ্যাপে আপনার সব তথ্য শুধু আপনার ফোনেই থাকে; আমাদের কাছে কিছুই আসে না।</li>
          <li>ভয়েসে বলা কথা অ্যাপ রেকর্ড করে না, রাখে না; আমাদের কাছেও আসে না।</li>
          <li>ওয়েবসাইটে রিমাইন্ডার পাঠাতে যতটুকু লাগে, শুধু ততটুকু আমাদের সার্ভারে থাকে।</li>
          <li>কোনো তথ্য বিক্রি করা হয় না; রিমাইন্ডার পৌঁছানোর বাইরে কাউকে দেওয়াও হয় না।</li>
        </ul>
      </section>

      <Divider className="my-10" />

      <section aria-labelledby="app" className="space-y-4">
        <h2 id="app" className="display text-[1.4rem]">
          অ্যাপে (Android)
        </h2>
        <Point lead="এই ফোনেই থাকে:">
          বাছাই করা আমল ও রিমাইন্ডারের সময়, এলাকা, নামাজের টিক, কাযার হিসাব (নিজে থেকে যোগ হওয়া চালু থাকলে, অ্যাপ কোন দিন খোলা
          হয়েছিল তাও), বুকমার্ক, খতমের পরিকল্পনা, অ্যালার্ম, জামাতের নীরব
          সময়, উইজেটের সময়সূচি, ভয়েসের ভাষা ও উত্তর মুখে বলা হবে কি না, আর ডাউনলোড করা তিলাওয়াত। এগুলো অ্যাপের নিজের জায়গায় থাকে; অন্য অ্যাপ পড়তে পারে না, আমরাও পাই না।
        </Point>
        <Point lead="অ্যাপ নিজে ইন্টারনেট ব্যবহার করে শুধু তিলাওয়াতে:">
          তিলাওয়াত শুনলে বা ডাউনলোড করলে অডিও আসে everyayah.com থেকে; না পেলে cdn.islamic.network, verses.quran.com বা
          quranicaudio.com থেকে। সেই সার্ভার শুধু জানে কোন আয়াতের অডিও চাওয়া হলো, আর ইন্টারনেটের নিয়মে আপনার আইপি ঠিকানা দেখে।
          এর বাইরে অ্যাপ ইন্টারনেটে কিছুই পাঠায় না; আপনার অবস্থান বা অন্য কোনো তথ্য ফোনের বাইরে যায় না।
        </Point>
        <Point lead="লিংক, শেয়ার ও Play Store:">
          হাদিসের উৎস বা অন্য কোনো লিংকে চাপ দিলে সেই ওয়েবসাইট খোলে, সেখানে সেই সাইটের নিয়ম। যা শেয়ার করেন, তা শুধু আপনার বেছে
          নেওয়া অ্যাপে যায়। ‘Play Store-এ আপডেট দেখুন’ আর বাংলা কণ্ঠের বোতাম Play Store বা ফোনের সেটিংস খোলে; অ্যাপ নিজে
          কখনো আপডেট খোঁজে না।
        </Point>
        <Point lead="ভয়েসে বলা (মাইক):">
          মাইক্রোফোন চালু হয় শুধু মাইক বোতাম চাপলে, কয়েক সেকেন্ডের জন্য; পেছনে চুপচাপ কখনো শোনে না। যতটুকু বলেন, তা লেখায় রূপ দেয় ফোনের
          কথা চেনার সেবা। বেশিরভাগ ফোনে সেটা Google-এর সেবা, যা কথাটা ইন্টারনেটে Google-এর কাছে পাঠিয়ে লেখা বানায়; কিছু ফোনে, ভাষাটা
          ফোনে নামানো থাকলে, কাজটা ফোনেই হয়। অ্যাপ শুধু সেই লেখাটুকু পায়, সাথে সাথে কাজে লাগায়, রেখে দেয় না। অ্যাপ আপনার কণ্ঠ রেকর্ড
          করে না, রাখে না, নিজের কোনো সার্ভারে পাঠায় না। উত্তর মুখে বলে ফোনের নিজের পড়ে-শোনানোর সেবা।
        </Point>
        <Point lead="বাংলায় শোনা:">
          অর্থ বা হাদিস বাংলায় শোনাতে অ্যাপ ফোনের নিজের পড়ে-শোনানোর সেবা (যেমন Google-এর Speech Services) ব্যবহার করে; পড়ার
          লেখাটুকু শুধু সেই সেবাকে দেওয়া হয়।
        </Point>
        <Point lead="ফোনের ব্যাকআপ:">
          ফোনে Google ব্যাকআপ চালু থাকলে Android নিজে এই অ্যাপের তথ্যের (ডাউনলোড করা তিলাওয়াত ছাড়া) একটি কপি আপনার Google
          অ্যাকাউন্টে রাখে, যাতে নতুন ফোনে সব ফিরে আসে। Android ৯ বা পরের ফোনে স্ক্রিন-লক থাকলে কপিটি তা দিয়ে তালাবদ্ধ (এনক্রিপ্ট)
          থাকে; আমরা এটি দেখতে পাই না। ফোনের সেটিংস থেকে এই ব্যাকআপ বন্ধ করা যায়।
        </Point>
        <Point lead="কিবলার দিক:">
          আপনার বাছাই করা এলাকা থেকে ফোনেই হিসাব হয়। কম্পাসের জন্য ফোনের নিজের সেন্সর পড়া হয় শুধু পাতাটি খোলা থাকলে; এর জন্য কোনো
          অনুমতি লাগে না, আর কিছুই ফোনের বাইরে যায় না।
        </Point>
        <Point lead="নিজের ব্যাকআপ ফাইল:">‘ব্যাকআপ’ দিয়ে ফাইল বানালে সেটি আপনি যেখানে রাখেন, শুধু সেখানেই থাকে।</Point>
      </section>

      <section aria-labelledby="perms" className="mt-10">
        <h2 id="perms" className="display text-[1.4rem]">
          অনুমতি, আর কেন লাগে
        </h2>
        <p className="mt-1 text-[0.95rem] text-ink-3">ঐচ্ছিকগুলো না দিলেও অ্যাপ চলে; শুধু সেই কাজটি হয় না।</p>
        <dl className="mt-4 space-y-4">
          {PERMISSIONS.map(([name, why]) => (
            <div key={name}>
              <dt className="font-semibold text-ink">{name}</dt>
              <dd className="leading-8 text-ink-2">{why}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Divider className="my-10" />

      <section aria-labelledby="web" className="space-y-4">
        <h2 id="web" className="display text-[1.4rem]">
          ওয়েবসাইটে
        </h2>
        <p className="leading-8 text-ink-2">
          ওয়েবসাইট ব্রাউজারে চলে, তাই নোটিফিকেশন বা ইমেইলে রিমাইন্ডার পাঠাতে আমাদের সার্ভারকে কিছু তথ্য রাখতে হয়:
        </p>
        <ul className="list-disc space-y-2 pl-5 leading-8 text-ink-2">
          <li>এই ডিভাইসের একটি এলোমেলো কোড। এটি নাম বা অ্যাকাউন্ট নয়।</li>
          <li>রিমাইন্ডারের সেটিংস, এলাকাসহ (নামাজের সময় হিসাবের জন্য)।</li>
          <li>ইমেইলে রিমাইন্ডার চাইলে আপনার ইমেইল ঠিকানা। ঠিকানা যাচাই না হওয়া পর্যন্ত রিমাইন্ডার যায় না; প্রতিটি ইমেইলের নিচে বন্ধ করার লিংক থাকে।</li>
          <li>
            ব্রাউজারের নোটিফিকেশন চালু করলে ব্রাউজারের দেওয়া একটি ঠিকানা। রিমাইন্ডার তালাবদ্ধ (এনক্রিপ্ট) অবস্থায় আপনার ব্রাউজারের নির্মাতার
            পুশ সেবা (যেমন Google, Mozilla বা Apple) হয়ে আসে।
          </li>
          <li>নামাজ বা আমলে ‘হয়েছে’ চিহ্ন, যাতে সেটির রিমাইন্ডার আর না আসে। ১২০ দিন পরে মুছে যায়।</li>
          <li>কোন রিমাইন্ডার কখন পাঠানো হলো, তার তালিকা। ৪০ দিন পরে মুছে যায়।</li>
          <li>প্রতিটি আমলের উদ্ধৃতি কোন পর্যন্ত দেখানো হয়েছে, যাতে একই কথা বারবার না আসে।</li>
        </ul>
        <p className="leading-8 text-ink-2">
          ইমেইল বা নোটিফিকেশন কিছুই চালু না থাকলে, আর ৩০ দিন কিছু না বদলালে, এই ডিভাইসের সব তথ্য সার্ভার থেকে নিজে থেকেই মুছে যায়।
          বাকি সব (কাযার হিসাব, বুকমার্ক, খতমের পরিকল্পনা ইত্যাদি) শুধু আপনার ব্রাউজারেই থাকে।
        </p>
        <p className="leading-8 text-ink-2">
          আমাদের সার্ভারের প্রোগ্রাম আপনার আইপি ঠিকানা কোথাও লিখে রাখে না; অতিরিক্ত অনুরোধ ঠেকাতে অল্প সময় শুধু মেমোরিতে রাখে। ইমেইল
          যায় একটি ইমেইল পাঠানোর সেবা (SMTP) দিয়ে। ইমেইলের লেখা ঠিকমতো দেখাতে তাতে Google Fonts-এর লিংক থাকে, তাই ইমেইল খুললে
          আপনার ইমেইল অ্যাপ সেখান থেকে ফন্ট আনতে পারে। তিলাওয়াত শুনলে অডিও অ্যাপের মতোই everyayah.com ইত্যাদি থেকে আসে।
        </p>
      </section>

      <Divider className="my-10" />

      <section aria-labelledby="delete" className="space-y-4">
        <h2 id="delete" className="display text-[1.4rem]">
          সব তথ্য মুছে ফেলা
        </h2>
        <p className="leading-8 text-ink-2">
          ‘আমল’ পাতার একেবারে নিচে ‘আমার সব তথ্য মুছে ফেলুন’ চাপুন, তারপর ‘হ্যাঁ, মুছে ফেলুন’।
        </p>
        <Point lead="অ্যাপে:">
          এই ফোনে রাখা আপনার সব তথ্য আর সাজানো রিমাইন্ডার মুছে যায়। ডাউনলোড করা তিলাওয়াত আলাদা থাকে; সূরার পাতা থেকে মোছা যায়।
          অ্যাপ আনইনস্টল করলেও এই ফোন থেকে সব মুছে যায়। ফোনের Google ব্যাকআপ চালু থাকলে সেখানে শেষ কপিটি থাকে (আবার ইনস্টল করলে
          ফিরে আসে); Android নতুন ব্যাকআপ নিলে আগেরটি মুছে দেয়।
        </Point>
        <Point lead="ওয়েবসাইটে:">
          এই ব্রাউজারের সব তথ্য, আর সার্ভারে রাখা এই ডিভাইসের সবকিছু (সেটিংস, ইমেইল ঠিকানা, নোটিফিকেশনের ঠিকানা, চিহ্ন ও তালিকা) সাথে
          সাথে মুছে যায়।
        </Point>
        <Link href={AMAL_HREF} className="btn btn-quiet">
          ‘আমল’ পাতা খুলুন
        </Link>
      </section>

      <section aria-labelledby="ask" className="mt-10">
        <h2 id="ask" className="display text-[1.4rem]">
          প্রশ্ন থাকলে
        </h2>
        <p className="mt-3 leading-8 text-ink-2">
          এই নীতি নিয়ে প্রশ্ন থাকলে Play Store-এ তাযকিরাহ-র পাতায় দেওয়া ডেভেলপারের ইমেইলে লিখুন। নীতি বদলালে এই পাতাও বদলাবে, ওপরের
          তারিখসহ।
        </p>
      </section>

      <Divider className="my-10" />

      <section aria-labelledby="english" lang="en">
        <h2 id="english" className="display text-[1.4rem]">
          In short, in English
        </h2>
        <div className="mt-3 space-y-3 leading-7 text-ink-2">
          <p>
            Tazkirah has no ads, no tracking or analytics, and no accounts. In the Android app everything you enter stays on your phone. The
            app uses the internet only to fetch Quran recitation audio (everyayah.com, or the same recordings from cdn.islamic.network,
            verses.quran.com or quranicaudio.com), and opens a website, the share sheet or the Play Store only when you tap for it. Location is
            optional, used on the phone to find your area for prayer times and the qibla, and never sent anywhere; the qibla page reads the
            phone&apos;s compass sensor only while it is open. Voice control is optional: the microphone is used only while you press the mic
            button, for a few seconds. What you say is turned into text by the phone&apos;s speech recognition service (Google&apos;s on most
            phones, over the internet; on some phones, with the language downloaded, on the phone itself). The app gets only that text, uses it
            at once and keeps nothing; it never records your voice or sends anything to a server of its own. Answers are spoken by the
            phone&apos;s own text-to-speech. If your phone&apos;s Google backup is on,
            Android keeps an encrypted copy of the app&apos;s data (without downloaded recitations) in your Google account.
          </p>
          <p>
            Permissions: notifications; exact alarms (reminders, the Fajr and sehri alarms, jamaat silence, the widget&apos;s minutes);
            full-screen alarms and, optionally, display over other apps; optionally Do Not Disturb access (jamaat silence) and location;
            starting after a reboot; foreground media playback and wake lock (recitation and alarm sound with the screen off, and finishing a
            surah download); vibration; optionally the microphone (voice control, only for a few seconds after a mic button is pressed);
            internet (the app&apos;s own use: recitation audio only).
          </p>
          <p>
            The website keeps on its server only what it needs to send reminders: a random device code, your reminder settings including your
            area, your email address if you choose email reminders, your browser&apos;s push address if you allow notifications, done-marks
            (120 days), a log of sent reminders (40 days) and each deed&apos;s place in its rotation. A device with no email or push that has
            not changed for 30 days is deleted. Nothing is sold, or shared beyond delivering reminders.
          </p>
          <p>
            To delete everything, open “আমল” and tap “আমার সব তথ্য মুছে ফেলুন” (delete all my data) at the bottom. On the website this also
            deletes the server&apos;s copy at once.
          </p>
        </div>
      </section>
    </div>
  );
}
