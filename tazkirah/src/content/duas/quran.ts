/**
 * কুরআনের দোয়া: whole ayahs that are themselves supplications (رَبَّنَا / رَبِّ …), read from the bundled
 * Quran. The text, the reader's translation and the citation come from the corpus (scripts/data/duas.ts);
 * `why` is the reason for the choice, for the reviewing alim, and is never shown. 40–60 ayahs in all (the
 * test checks it).
 */
import type { QuranListSource } from "./sources";

export const QURAN_DUAS: QuranListSource[] = [
  { ref: "2:127-128", why: "Ibrahim and Ismail's supplication while raising the House: rabbana taqabbal minna, rabbana waj'alna muslimayni lak" },
  { ref: "2:201", why: "The supplication rabbana atina fid-dunya hasanah, as the Quran gives it" },
  { ref: "2:250", why: "The believers' supplication for patience and firmness: rabbana afrigh 'alayna sabran" },
  { ref: "2:286", why: "The last ayah of al-Baqarah: rabbana la tu'akhidhna … wa'fu 'anna waghfir lana warhamna" },
  { ref: "3:8-9", why: "The supplication of the firmly grounded in knowledge: rabbana la tuzigh qulubana" },
  { ref: "3:16", why: "The supplication of the God-fearing: rabbana innana amanna faghfir lana dhunubana" },
  { ref: "3:38", why: "Zakariyya's supplication for righteous offspring: rabbi hab li min ladunka dhurriyyatan tayyibah" },
  { ref: "3:53", why: "The disciples' supplication: rabbana amanna bima anzalta" },
  { ref: "3:147", why: "The supplication of those who fought with the prophets: rabbana-ghfir lana dhunubana wa israfana" },
  { ref: "3:191-194", why: "The supplication of those who reflect on creation: rabbana ma khalaqta hadha batila … (four ayahs of supplication)" },
  { ref: "7:23", why: "Adam and Hawwa's supplication: rabbana zalamna anfusana" },
  { ref: "7:126", why: "The believing magicians' supplication: rabbana afrigh 'alayna sabran wa tawaffana muslimin" },
  { ref: "7:151", why: "Musa's supplication: rabbi-ghfir li wa li-akhi" },
  { ref: "10:85-86", why: "The supplication of Musa's people: rabbana la taj'alna fitnatan … wa najjina bi-rahmatik" },
  { ref: "11:47", why: "Nuh's supplication: rabbi inni a'udhu bika an as'alaka ma laysa li bihi 'ilm" },
  { ref: "12:101", why: "Yusuf's supplication: tawaffani musliman wa alhiqni bis-salihin" },
  { ref: "14:40-41", why: "Ibrahim's supplication: rabbij-'alni muqimas-salah … rabbana-ghfir li wa li-walidayya" },
  { ref: "17:24", why: "The supplication for parents the ayah commands: rabbir-hamhuma kama rabbayani saghira" },
  { ref: "17:80", why: "The supplication the ayah commands: rabbi adkhilni mudkhala sidq" },
  { ref: "18:10", why: "The young men of the cave: rabbana atina min ladunka rahmah" },
  { ref: "20:25-28", why: "Musa's supplication: rabbish-rah li sadri … (four ayahs)" },
  { ref: "21:83", why: "Ayyub's call to his Lord: anni massaniyad-durru wa anta arhamur-rahimin" },
  { ref: "21:87", why: "Yunus's call in the darkness: la ilaha illa anta subhanaka inni kuntu minaz-zalimin" },
  { ref: "21:89", why: "Zakariyya's call: rabbi la tadharni fardan" },
  { ref: "23:29", why: "The supplication the ayah commands: rabbi anzilni munzalan mubaraka" },
  { ref: "23:97-98", why: "Seeking refuge as the ayahs command: rabbi a'udhu bika min hamazatish-shayatin" },
  { ref: "23:109", why: "The supplication of a party of Allah's servants: rabbana amanna faghfir lana warhamna" },
  { ref: "23:118", why: "The supplication the ayah commands: rabbi-ghfir warham" },
  { ref: "25:65-66", why: "The servants of the Most Merciful: rabbanas-rif 'anna 'adhaba jahannam" },
  { ref: "25:74", why: "The servants of the Most Merciful: rabbana hab lana min azwajina wa dhurriyyatina" },
  { ref: "26:83-85", why: "Ibrahim's supplication: rabbi hab li hukman … (three ayahs)" },
  { ref: "27:19", why: "Sulayman's supplication: rabbi awzi'ni an ashkura ni'matak" },
  { ref: "28:16", why: "Musa's supplication: rabbi inni zalamtu nafsi faghfir li" },
  { ref: "28:24", why: "Musa's supplication: rabbi inni lima anzalta ilayya min khayrin faqir" },
  { ref: "29:30", why: "Lut's supplication: rabbin-surni 'alal-qawmil-mufsidin" },
  { ref: "37:100", why: "Ibrahim's supplication: rabbi hab li minas-salihin" },
  { ref: "46:15", why: "The supplication of one who reaches forty: rabbi awzi'ni an ashkura ni'matak … wa aslih li fi dhurriyyati" },
  { ref: "59:10", why: "The supplication of those who came after: rabbana-ghfir lana wa li-ikhwanina" },
  { ref: "60:5", why: "The supplication of Ibrahim and those with him: rabbana la taj'alna fitnatan lilladhina kafaru" },
  { ref: "66:11", why: "The supplication of Fir'awn's wife: rabbi-bni li 'indaka baytan fil-jannah" },
  { ref: "71:28", why: "Nuh's supplication: rabbi-ghfir li wa li-walidayya" },
];
