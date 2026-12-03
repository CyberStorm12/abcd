import { test } from "node:test";
import assert from "node:assert/strict";
import { isActive, isReminderPath, landing } from "@/components/app-shell";

test("reminder pages are recognised with or without the trailing slash and query", () => {
  for (const p of ["/r", "/r/", "/r/?d=salah&ref=muslim%3A82a&p=asr", "/r?d=salah&ref=q%3A2%3A3", "/r/?d=salah&ref=x&test=1"]) {
    assert.equal(isReminderPath(p), true, p);
  }
  for (const p of ["/", "/quran", "/quran/2/", "/rx", "/start/", "/search/?q=r", "/amal/"]) {
    assert.equal(isReminderPath(p), false, p);
  }
});

test("while the setup is to be done, only the setup and reminder pages stay open", () => {
  assert.equal(landing("/", null, true), "/start");
  assert.equal(landing("/quran/2/", null, true), "/start");
  assert.equal(landing("/start/", null, true), null);
  assert.equal(landing("/start", null, true), null);
  // a reminder tapped during the setup (or a cold start from its notification) shows its passage
  assert.equal(landing("/r/", null, true), null);
  assert.equal(landing("/r", null, true), null);
});

test("a page a WebView reload left is reopened, unless the setup gate keeps it shut", () => {
  const r = "/r/?d=salah&ref=muslim%3A82a&p=asr&day=2026-12-02";
  assert.equal(landing("/", r, true), r);
  assert.equal(landing("/", r, false), r);
  assert.equal(landing("/", "/start/", true), "/start/");
  assert.equal(landing("/", "/quran/2/#255", false), "/quran/2/#255");
  // the gate wins over any other page
  assert.equal(landing("/", "/quran/2/#255", true), "/start");
  assert.equal(landing("/start/", "/amal/", true), null);
});

test("once the setup is done nothing is redirected", () => {
  for (const p of ["/", "/start/", "/r/", "/quran/2/", "/amal/"]) assert.equal(landing(p, null, false), null, p);
});

test("the tab bar: the dua pages under আজ (opened from the home), the status and voice pages under আমল", () => {
  const tab = (path: string) => ["/", "/quran", "/hadith", "/search", "/amal"].filter((h) => isActive(path, h));
  assert.deepEqual(tab("/"), ["/"]);
  assert.deepEqual(tab("/r/"), ["/"]);
  assert.deepEqual(tab("/ramadan/"), ["/"]);
  assert.deepEqual(tab("/dua/"), ["/"]);
  assert.deepEqual(tab("/dua/quran/"), ["/"]);
  assert.deepEqual(tab("/adhkar"), ["/"]);
  assert.deepEqual(tab("/qibla/"), ["/"]);
  assert.deepEqual(tab("/qibla"), ["/"]);
  // the khatm plan is the Quran's
  assert.deepEqual(tab("/quran/khatm/"), ["/quran"]);
  assert.deepEqual(tab("/status/"), ["/amal"]);
  // what voice control understands: opened from the Amal page's voice settings
  assert.deepEqual(tab("/voice/"), ["/amal"]);
  assert.deepEqual(tab("/voice"), ["/amal"]);
  assert.deepEqual(tab("/amal/"), ["/amal"]);
  assert.deepEqual(tab("/quran/2/"), ["/quran"]);
  assert.deepEqual(tab("/hadith/bukhari/"), ["/hadith"]);
  assert.deepEqual(tab("/search/"), ["/search"]);
  // the setup and the about page are no tab's
  assert.deepEqual(tab("/start/"), []);
  assert.deepEqual(tab("/about/"), []);
  assert.deepEqual(tab("/privacy/"), []);
});
