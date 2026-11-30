import { test } from "node:test";
import assert from "node:assert/strict";
import { clockOf, inWords, isIos, minutesPast, minutesUntil, nextUp, nowWords, pillWait, progressOf, shortWait, tipFor, upKey, upLabel } from "./next-up.ts";

const DAY = "2026-03-03";
const visit = (id: number, start: string, end: string, status = "booked", date = DAY) => ({
  id, status, scheduled_date: date, start_time: start, end_time: end,
});

test("nothing today means nothing to show", () => {
  assert.equal(nextUp([], DAY, "09:00"), null);
  assert.equal(nextUp([visit(1, "10:00", "10:30", "booked", "2026-03-04")], DAY, "09:00"), null);
});

test("the next visit today is coming up", () => {
  const list = [visit(2, "14:00", "14:30"), visit(1, "10:00", "10:30")];
  const up = nextUp(list, DAY, "09:00");
  assert.equal(up?.kind, "next");
  assert.equal(up?.appointment.id, 1);
});

test("a visit whose slot holds the clock is happening now", () => {
  const list = [visit(1, "10:00", "10:30"), visit(2, "14:00", "14:30")];
  assert.deepEqual(nextUp(list, DAY, "10:00"), { kind: "now", appointment: list[0] });
  assert.deepEqual(nextUp(list, DAY, "10:29"), { kind: "now", appointment: list[0] });
  // The slot is over, so the later visit is next.
  assert.equal(nextUp(list, DAY, "10:30")?.appointment.id, 2);
});

test("a started visit wins, also when it runs late", () => {
  const list = [visit(1, "10:00", "10:30", "in_progress"), visit(2, "10:30", "11:00")];
  const up = nextUp(list, DAY, "10:45");
  assert.equal(up?.kind, "now");
  assert.equal(up?.appointment.id, 1);
});

test("cancelled, missed and finished visits are skipped", () => {
  const list = [
    visit(1, "10:00", "10:30", "cancelled"),
    visit(2, "10:00", "10:30", "no_show"),
    visit(3, "10:00", "10:30", "completed"),
  ];
  assert.equal(nextUp(list, DAY, "10:10"), null);
  assert.equal(nextUp(list, DAY, "09:00"), null);
});

test("after the last visit of the day there is nothing", () => {
  assert.equal(nextUp([visit(1, "10:00", "10:30")], DAY, "18:00"), null);
});

test("clock helpers", () => {
  assert.equal(clockOf(new Date(2026, 2, 3, 9, 5)), "09:05");
  assert.equal(minutesUntil("09:00", "10:30"), 90);
  assert.equal(minutesUntil("11:00", "10:30"), 0);
  assert.equal(inWords(0), "now");
  assert.equal(inWords(5), "in 5 min");
  assert.equal(inWords(60), "in 1 hr");
  assert.equal(inWords(130), "in 2 hr 10 min");
});

test("isIos knows iPhones, and iPads that say they are a Mac", () => {
  assert.equal(isIos("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), true);
  assert.equal(isIos("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)"), true);
  assert.equal(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 5), true);
  assert.equal(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "MacIntel", 0), false);
  assert.equal(isIos("Mozilla/5.0 (Linux; Android 14; Pixel 8)", "Linux armv8l", 5), false);
});

test("tip buttons use the price of the visit", () => {
  assert.equal(tipFor(35, 20), "7.00");
  assert.equal(tipFor(35, 15), "5.25");
  assert.equal(tipFor(0, 20), "");
  assert.equal(tipFor(35, 0), "");
});

test("the visit line says Now or Soon", () => {
  assert.equal(upLabel("now"), "Now");
  assert.equal(upLabel("next"), "Soon");
});

test("the card opens again for a new visit, or when the visit starts", () => {
  const visit = { id: 4, status: "booked", scheduled_date: "2026-05-01", start_time: "10:00", end_time: "10:30" };
  assert.equal(upKey(null), "");
  assert.equal(upKey({ kind: "next", appointment: visit }), "4:next");
  assert.notEqual(upKey({ kind: "next", appointment: visit }), upKey({ kind: "now", appointment: visit }));
  assert.notEqual(upKey({ kind: "next", appointment: visit }), upKey({ kind: "next", appointment: { ...visit, id: 5 } }));
});

test("the small pill counts the wait in a few letters", () => {
  assert.equal(shortWait(0), "0m");
  assert.equal(shortWait(5), "5m");
  assert.equal(shortWait(59), "59m");
  assert.equal(shortWait(60), "1h");
  assert.equal(shortWait(130), "2h 10m");
});

test("the bar shows how far a visit is along", () => {
  assert.equal(progressOf("10:00", "10:00", "10:30"), 0);
  assert.equal(progressOf("10:15", "10:00", "10:30"), 0.5);
  assert.equal(progressOf("10:15:00", "10:00:00", "10:30:00"), 0.5);
  assert.equal(progressOf("11:00", "10:00", "10:30"), 1);
  assert.equal(progressOf("09:00", "10:00", "10:30"), 0);
  assert.equal(progressOf("10:00", "10:00", "10:00"), 0);
});

test("the folded pill rounds a long wait to whole hours", () => {
  assert.equal(pillWait(0), "0m");
  assert.equal(pillWait(25), "25m");
  assert.equal(pillWait(59), "59m");
  assert.equal(pillWait(60), "1h");
  assert.equal(pillWait(130), "2h");
  assert.equal(pillWait(170), "3h");
});

test("a visit that runs long counts the minutes past its end", () => {
  assert.equal(minutesPast("10:25", "10:30"), 0);
  assert.equal(minutesPast("10:30", "10:30"), 0);
  assert.equal(minutesPast("10:42", "10:30"), 12);
  assert.equal(minutesPast("11:45:00", "10:30:00"), 75);
});

test("a visit happening now is read out with its time left, or its time over", () => {
  assert.equal(nowWords(12, 0), "ends in 12 min");
  assert.equal(nowWords(70, 0), "ends in 1 hr 10 min");
  assert.equal(nowWords(0, 5), "over by 5 min");
  assert.equal(nowWords(0, 60), "over by 1 hr");
  assert.equal(nowWords(0, 0), "");
});
