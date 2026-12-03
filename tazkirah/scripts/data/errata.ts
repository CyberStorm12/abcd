/**
 * Repairs to the Bengali source texts, shared by the reminder library (scripts/data/reminders.ts) and the
 * corpus build (scripts/data/build.ts, next to its own QURAN_ERRATA).
 *
 *  - repairBnMarks: marks the digital sources left in an impossible order, put right without changing a
 *    letter (a vowel sign typed twice, া + ে typed for ো, a hasanta after a vowel sign, a space before ঃ,
 *    a soft hyphen inside a word); and letters they left in another script's form (Assamese ৰ and ৱ for
 *    র, ৷ for the danda, অ + া for আ), which look alike in print but which search and the phone's
 *    Bengali voice take for other letters.
 *  - BN_ERRATA: reviewed corrections of typing slips, each checked against the Arabic and the English.
 *    Key: zakaria|taisirul|muhiuddin:surah:ayah, or collection:ref for a hadith (Muslim by its Fuad
 *    number, as cited). The wrong text must occur exactly once, so a changed source fails the build
 *    instead of passing silently.
 */

/**
 * Words whose Assamese letter stood for another one than র (a ব, a ন্ব, a য়), or lost a letter with it,
 * each read in its sentence against the Arabic. Every other ৰ and ৱ is a র. The build fails if a ৰ
 * read as র makes "নারী" (woman) where the Prophet ﷺ is named.
 */
const ASSAMESE_WORDS = new Map<string, string>([
  ["আৰূ", "আবূ"], // tirmidhi:1293
  ["অাৰু", "আবু"], // tirmidhi:292
  ["ৰলেন", "বলেন"], // tirmidhi:1239
  ["হৰে", "হবে"], // muslim:2354a
  ["জুৱ্\u{200C}নি", "জুব্\u{200C}নি"], // muslim:2722 الجبن
  ["ইৰনু", "ইবনু"], // tirmidhi:959
  ["ৱানানো", "বানানো"], // tirmidhi:1868
  ["যেভাৰে", "যেভাবে"], // tirmidhi:3102
  ["ৱিদায়", "বিদায়"], // tirmidhi:3443
  ["পূর্ণাঙ্গভাৰে", "পূর্ণাঙ্গভাবে"], // tirmidhi:3632
  ["আয়ৰ", "আয়ব"], // nasai:2861 শু'আয়ব
  ["মুসায়্যাৰ", "মুসায়্যাব"], // nasai:2882
  ["উৰাই", "উবাই"], // malik:248 أبي بن كعب
  ["চক্ষুদ্ৰয়", "চক্ষুদ্বয়"], // malik:262
  ["এৰং", "এবং"], // malik:1370
  ["ৰণনা", "বর্ণনা"], // malik:1470
  ["রাসূলুল্লাৰ", "রাসূলুল্লাহ"], // malik:1184
  ["মাতীৰু", "মাতীনু"], // tirmidhi:3507 المتين
  ["রাগাৱিত", "রাগান্বিত"], // tirmidhi:2191
  ["ক্রোধাৰিত", "ক্রোধান্বিত"], // malik:743
  ["ত্ৰমণ", "ভ্রমণ"], // zakaria 17:1 أسرى بعبده
  ["আতাসমৰ্পণকারী", "আত্মসমর্পণকারী"], // zakaria 37:26 مستسلمون
  ["সমৰ্থ্য", "সামর্থ্য"], // zakaria 65:7 من سعته
  ["প্ৰাথী", "প্রার্থী"], // zakaria 55:29 يسأله
  ["শক্ৰতাও", "শত্রুতাও"], // zakaria 93:3 وما قلى
  ["মৰ্যদার", "মর্যাদার"], // tirmidhi:3570
  ["প্রত্যাৰ্তন", "প্রত্যাবর্তন"], // muslim:1531d
  ["নিৰ্ভযোগ্য", "নির্ভরযোগ্য"], // tirmidhi:789
  ["তাহাৰ্জ্জুদের", "তাহাজ্জুদের"], // tirmidhi:438
  ["মুয়াৰ্যযিন", "মুয়াযযিন"], // muslim:763l
  ["মুওয়াৰ্যযিন", "মুওয়াযযিন"], // muslim:385
  ["মুয়াৰ্যযিনকে", "মুয়াযযিনকে"], // muslim:699a
  ["মুহাৰ্যযিম", "মুহাযযিম"], // tirmidhi:850 المهزم
  ["ফাৰ্যলিকা", "ফাযলিকা"], // tirmidhi:315 فضلك
  ["তাইৰ্মী", "তাইমী"], // tirmidhi:897 التيمي
  ["বাৰ্ত্তী", "বাত্তী"], // tirmidhi:1132 البتي
  ["নাৰী", "নবী"], // tirmidhi:781, 1046 النبي (not নারী, "woman")
  ["নাৰীৰ", "নায়ীর"], // tirmidhi:3404 الروض النضير, "রাওযুন নায়ীর" elsewhere in this edition
]);

/** Marks in an impossible order, repaired without changing a letter, and letters in another script's form. Idempotent. */
export function repairBnMarks(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\u{AD}/gu, "") // soft hyphens left inside words
    .replace(/([\u{9BE}-\u{9CC}\u{9D7}])\1+/gu, "$1") // a vowel sign typed twice: অনুুগত
    .replace(/\u{9BE}\u{9C7}/gu, "\u{9CB}") // া + ে typed for ো: বলছাে
    .replace(/([\u{9BE}-\u{9CC}\u{9D7}])\u{9CD}/gu, "$1") // a hasanta after a vowel sign: সিজদা্
    .replace(/\s+\u{983}/gu, "\u{983}") // ঃ typed as a colon after a space: বললেন ঃ
    .replace(/[\u{980}-\u{9FF}\u{200C}\u{200D}]+/gu, (w) => ASSAMESE_WORDS.get(w) ?? w) // the words listed above
    .replace(/[\u{9F0}\u{9F1}]/gu, "\u{9B0}") // Assamese ৰ, ৱ typed for র: গ্ৰহণ, হুৱায়রা
    .replace(/\u{9F7}/gu, "\u{964}") // ৷ typed for the danda
    .replace(/\u{985}\u{9BE}/gu, "\u{986}") // অ + া typed for আ
    .normalize("NFC");
}

export const BN_ERRATA: Record<string, [wrong: string, right: string][]> = {
  // Abu Bakr Zakaria
  "zakaria:2:10": [["ব্যধি", "ব্যাধি"]], // مرضا
  "zakaria:2:219": [["সম্পর্কে জিজ্জেস", "সম্পর্কে জিজ্ঞেস"], ["আপনাকে জিজ্জেস", "আপনাকে জিজ্ঞেস"]],
  "zakaria:2:239": [["জেভাবে", "যেভাবে"], ["তমাদের", "তোমাদের"]],
  "zakaria:2:271": [["সম্মক", "সম্যক"]],
  "zakaria:3:180": [["সত্ত্বাধিকার", "স্বত্বাধিকার"]], // ميراث
  "zakaria:5:13": [["থেকৈ", "থেকে"]],
  "zakaria:5:90": [["পূর্তিপূজার", "মূর্তিপূজার"]], // الأنصاب
  "zakaria:6:72": [["সমাবেত", "সমবেত"]],
  "zakaria:6:151": [["‘তোমারা তাঁর", "‘তোমরা তাঁর"], ["ভয়ে তোমার তোমাদের", "ভয়ে তোমরা তোমাদের"]], // ألا تشركوا … ولا تقتلوا أولادكم
  "zakaria:7:26": [["সর্বোওম", "সর্বোত্তম"], ["নিদর্শসমূহের", "নিদর্শনসমূহের"]],
  "zakaria:7:156": [["অয়াতসমূহে", "আয়াতসমূহে"]],
  "zakaria:7:201": [["স্বরণ", "স্মরণ"]], // تذكروا
  "zakaria:9:103": [["গ্রহন", "গ্রহণ"], ["তেদের জন্য", "তাদের জন্য"], ["তোদের জন্য প্রশান্তি কর।", "তাদের জন্য প্রশান্তিকর।"]], // وصل عليهم إن صلاتك سكن لهم
  "zakaria:14:40": [["কয়েমকারী", "কায়েমকারী"]],
  "zakaria:16:117": [["যন্ত্রণাদয়ক", "যন্ত্রণাদায়ক"]], // عذاب أليم
  "zakaria:17:37": [["পরবত", "পর্বত"]],
  "zakaria:20:130": [["আপ্রেন", "পারেন"]], // لعلك ترضى
  "zakaria:33:32": [["কমল", "কোমল"]], // فلا تخضعن بالقول
  "zakaria:54:17": [["এতএব", "অতএব"]],
  "zakaria:57:16": [["অরঃপর", "অতঃপর"]],
  "zakaria:62:9": [["স্বরণে", "স্মরণে"]], // إلى ذكر الله
  "zakaria:62:11": [["সর্বেশ্রেষ্ঠ", "সর্বশ্রেষ্ঠ"]],
  "zakaria:63:10": [["রিফিক", "রিযিক"]], // رزقناكم
  // Taisirul and Muhiuddin Khan: signs in an impossible order that the repair above cannot settle
  "taisirul:36:6": [["পিৃতপুরুষদেরকে", "পিতৃপুরুষদেরকে"]], // آباؤهم
  "muhiuddin:3:156": [["সবকিছুৃই", "সবকিছুই"]],
  "muhiuddin:6:99": [["সেুগুলো", "সেগুলো"]],
  "muhiuddin:7:181": [["ন্যায়চিার", "ন্যায়বিচার"]], // وبه يعدلون
  // hadith
  "abudawud:1309": [["স্মরণকাণীর", "স্মরণকারিণীর"]], // الذاكرين والذاكرات
  "abudawud:3677": [["বস্ত্তর", "বস্তুর"]],
  "bukhari:614": [["হে আল্লাহ্-এ পরিপূর্ণ", "হে আল্লাহ্! এ পরিপূর্ণ"]], // اللهم رب هذه الدعوة التامة: "O Allah, Lord of this perfect call"
  "ibnmajah:277": [["ব্যাক্তই", "ব্যক্তিই"]], // ولا يحافظ على الوضوء إلا مؤمن
  "ibnmajah:3409": [["হয়েছিলা", "হয়েছিল"]],
  "ibnmajah:3849": [["দেু’টির", "দু’টির"]], // وهما في الجنة
  "ibnmajah:4020": [["পাপসক্ত", "পাপাসক্ত"]],
  "ibnmajah:4179": [["অবলন্বন", "অবলম্বন"]],
  "malik:403": [["সর্বাপেক্ষ বড়", "সর্বাপেক্ষা বড়"]],
  "muslim:107": [["কথা বললেন না", "কথা বলবেন না"], ["অহঙ্কার দরিদ্র", "অহঙ্কারী দরিদ্র"]], // لا يكلمهم الله … عائل مستكبر
  "muslim:232b": [["গুনাসমূহকে", "গুনাহসমূহকে"]],
  "muslim:234a": [["ওয় আন্না", "ওয়া আন্না"]], // وأن محمدا
  "muslim:386": [["দীনন", "দীনান"]], // دينا
  "muslim:438a": [["আল্লাহর তাদেরকে", "আল্লাহ তাদেরকে"]], // حتى يؤخرهم الله
  "muslim:713a": [["অনুগ্রহপ্রার্থ)", "অনুগ্রহপ্রার্থী)"]], // اللهم إني أسألك من فضلك
  "muslim:755a": [["রাতে জগতে পারবে", "রাতে জাগতে পারবে"]], // أن يقوم آخره
  "muslim:1342": [["বিধানকার কাজের", "বিধানকারী কাজের"]], // ومن العمل ما ترضى
  "muslim:1555c": [["নারী সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম রলেছেনঃ", "নবী সাল্লাল্লাহু আলাইহি ওয়াসাল্লাম বলেছেনঃ"]], // أن النبي صلى الله عليه وسلم قال
  "muslim:2588": [["সম্ভষ্টি", "সন্তুষ্টি"]],
  "nasai:857": [["পৃর্বে", "পূর্বে"]],
  "nasai:1292": [["বেশি রেশি", "বেশি বেশি"]], // واجتهدوا في الدعاء
  "nasai:1297": [["শুনাহ", "গুনাহ"]],
  "nasai:2562": [["ঘূণাবোধ", "ঘৃণাবোধ"]],
  "nasai:2582": [["আত্মীয়াত্রার", "আত্মীয়তার"]], // صلة
  "tirmidhi:265": [["রুকৃ", "রুকূ"]],
  "tirmidhi:614": [["পস্থায়", "পন্থায়"]],
  "tirmidhi:1899": [["তা'আলার সস্তুষ্টি", "তা'আলার সন্তুষ্টি"]],
  "tirmidhi:2009": [["লজ্জা-সন্ত্রম", "লজ্জা-সম্ভ্রম"]], // الحياء
  "tirmidhi:2016": [["হউগোল", "হট্টগোল"]],
  "tirmidhi:2027": [["লজ্জা-সন্ত্রম", "লজ্জা-সম্ভ্রম"]], // الحياء
  "tirmidhi:3533": [["গুনাহগুসমূহ", "গুনাহসমূহ"]],
};

for (const [key, pairs] of Object.entries(BN_ERRATA)) {
  if (!/^(?:(?:zakaria|taisirul|muhiuddin):\d+:\d+|[a-z]+:\d+[a-z]*)$/.test(key)) throw new Error(`BN_ERRATA: bad key "${key}"`);
  for (const [wrong, right] of pairs) {
    if (!wrong || right.includes(wrong)) throw new Error(`BN_ERRATA ${key}: "${right}" must not contain "${wrong}"`);
  }
}

/**
 * The text with the corrections listed for `key`. Each wrong text must occur exactly once. Unless
 * `strict` (the build, which always starts from the source), text that already carries a correction
 * (the wrong words gone, the right ones there) passes unchanged, so applying twice changes nothing.
 */
export function applyBnErrata(key: string, text: string, strict = false): string {
  for (const [wrong, right] of BN_ERRATA[key] ?? []) {
    const n = text.split(wrong).length - 1;
    if (n === 1) text = text.replace(wrong, () => right);
    else if (strict || n > 1 || !text.includes(right)) throw new Error(`erratum ${key} no longer matches "${wrong}"`);
  }
  return text;
}
