import { test } from "node:test";
import assert from "node:assert/strict";
import { BANGLA_MONTHS, banglaDate, banglaLabel, showsBanglaDate } from "@/lib/bangla-date";
import { bn } from "@/lib/bn";
import { addDays, type YMD } from "@/lib/time";

const day = (y: number, m: number, d: number): YMD => ({ y, m, d });
/** "১৭ অগ্রহায়ণ ১৪৩৩": the date without the calendar's name, compared as NFC (ড়, য় have two spellings). */
const short = (ymd: YMD) => {
  const b = banglaDate(ymd);
  return `${bn(b.day)} ${BANGLA_MONTHS[b.month - 1]} ${bn(b.year)}`.normalize("NFC");
};
const nfc = (s: string) => s.normalize("NFC");

test("the dates the proposal names, by Bangladesh's 2019 calendar", () => {
  assert.equal(short(day(2026, 12, 2)), nfc("১৭ অগ্রহায়ণ ১৪৩৩"));
  // a leap year's Falgun has 30 days
  assert.equal(short(day(2028, 3, 14)), nfc("৩০ ফাল্গুন ১৪৩৪"));
  assert.equal(short(day(2027, 4, 14)), nfc("১ বৈশাখ ১৪৩৪"));
  assert.equal(short(day(2027, 4, 13)), nfc("৩০ চৈত্র ১৪৩৩"));
  // the national days the revision was made for
  assert.equal(short(day(2026, 12, 16)), nfc("১ পৌষ ১৪৩৩"));
  assert.equal(short(day(2027, 2, 21)), nfc("৮ ফাল্গুন ১৪৩৩"));
  assert.equal(short(day(2027, 3, 26)), nfc("১২ চৈত্র ১৪৩৩"));
  assert.equal(nfc(banglaLabel(banglaDate(day(2026, 12, 2)))), nfc("১৭ অগ্রহায়ণ ১৪৩৩ বঙ্গাব্দ"));
});

test("every month's first day in one year, and in a year whose Falgun has 30 days", () => {
  const firsts: [YMD, number][] = [
    [day(2026, 4, 14), 1],
    [day(2026, 5, 15), 2],
    [day(2026, 6, 15), 3],
    [day(2026, 7, 16), 4],
    [day(2026, 8, 16), 5],
    [day(2026, 9, 16), 6],
    [day(2026, 10, 17), 7],
    [day(2026, 11, 16), 8],
    [day(2026, 12, 16), 9],
    [day(2027, 1, 15), 10],
    [day(2027, 2, 14), 11],
    [day(2027, 3, 15), 12],
  ];
  for (const [ymd, month] of firsts) {
    assert.deepEqual(banglaDate(ymd), { day: 1, month, year: 1433 }, `${ymd.y}-${ymd.m}-${ymd.d}`);
    // and the day before is the last of the month before
    const before = banglaDate(addDays(ymd, -1));
    assert.equal(before.month, month === 1 ? 12 : month - 1);
    assert.equal(before.year, month === 1 ? 1432 : 1433);
  }
  // 2027 is no leap year: Falgun 1433 ends on its 29th day; 2028 is: Falgun 1434 has a 30th
  assert.deepEqual(banglaDate(day(2027, 3, 14)), { day: 29, month: 11, year: 1433 });
  assert.deepEqual(banglaDate(day(2028, 3, 15)), { day: 1, month: 12, year: 1434 });
  assert.deepEqual(banglaDate(day(2028, 4, 13)), { day: 30, month: 12, year: 1434 });
});

test("the year is 365 days, 366 when its Falgun's February has a 29th, and the months add up", () => {
  for (const y of [2025, 2026, 2027, 2031, 2099, 2100]) {
    let days = 0;
    let last = banglaDate(day(y, 4, 14));
    assert.deepEqual(last, { day: 1, month: 1, year: y - 593 });
    for (let d = addDays(day(y, 4, 14), 1); !(d.m === 4 && d.d === 14); d = addDays(d, 1)) {
      const b = banglaDate(d);
      days++;
      // one day on from the day before, or the first of the next month
      assert.ok((b.month === last.month && b.day === last.day + 1) || (b.month === last.month + 1 && b.day === 1), `${d.y}-${d.m}-${d.d}`);
      last = b;
    }
    const leap = (y + 1) % 4 === 0 && ((y + 1) % 100 !== 0 || (y + 1) % 400 === 0);
    assert.equal(days + 1, leap ? 366 : 365, String(y));
    assert.equal(last.month, 12);
    assert.equal(last.day, 30);
  }
});

test("shown for a place in Bangladesh only", () => {
  assert.equal(showsBanglaDate("Asia/Dhaka"), true);
  assert.equal(showsBanglaDate("Asia/Dacca"), true);
  for (const tz of ["Asia/Kolkata", "Asia/Riyadh", "Europe/London", undefined]) assert.equal(showsBanglaDate(tz), false);
});
