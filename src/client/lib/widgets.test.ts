import assert from "node:assert/strict";
import { test } from "node:test";
import { barWidth, biggest, clock, countOf, dayLabel, dayStrip, groupByDay, initials, minutesOf, monthLabel, rangeLabel, shortWhen, timeRange } from "./widgets.ts";

test("clock: 24-hour times read as AM and PM", () => {
  assert.equal(clock("00:05"), "12:05 AM");
  assert.equal(clock("09:00"), "9:00 AM");
  assert.equal(clock("12:00"), "12:00 PM");
  assert.equal(clock("14:30"), "2:30 PM");
  assert.equal(clock(" 23:59 "), "11:59 PM");
  // Anything else comes back as it is.
  assert.equal(clock("25:00"), "25:00");
  assert.equal(clock("noon"), "noon");
  assert.equal(clock(""), "");
});

test("timeRange: a start and an end, or just a start", () => {
  assert.deepEqual(timeRange("09:00-09:30"), { start: "9:00 AM", end: "9:30 AM" });
  assert.deepEqual(timeRange("13:15"), { start: "1:15 PM", end: "" });
  assert.deepEqual(timeRange(""), { start: "", end: "" });
});

test("minutesOf: sorts times, with unknown ones last", () => {
  assert.equal(minutesOf("09:30"), 570);
  assert.equal(minutesOf("09:30-10:00"), 570);
  assert.equal(minutesOf("soon"), 1440);
  assert.deepEqual(["14:00", "?", "09:00"].sort((a, b) => minutesOf(a) - minutesOf(b)), ["09:00", "14:00", "?"]);
});

test("groupByDay: one group per day in date order, undated rows last", () => {
  const groups = groupByDay([{ date: "2026-11-28", n: 1 }, { date: "", n: 2 }, { date: "2026-11-27", n: 3 }, { date: "2026-11-28", n: 4 }, { date: "soon", n: 5 }]);
  assert.deepEqual(groups.map((g) => [g.date, g.rows.map((r) => r.n)]), [["2026-11-27", [3]], ["2026-11-28", [1, 4]], ["", [2, 5]]]);
  assert.deepEqual(groupByDay([]), []);
});

test("dayStrip: every day from first to last, only for 2 to 7 days", () => {
  const strip = dayStrip([{ date: "2026-11-27" }, { date: "2026-11-29" }, { date: "2026-11-27" }]);
  assert.deepEqual(strip.map((d) => [d.date, d.letter, d.number, d.count]), [["2026-11-27", "Fri", "27", 2], ["2026-11-28", "Sat", "28", 0], ["2026-11-29", "Sun", "29", 1]]);
  // Across a month end.
  assert.deepEqual(dayStrip([{ date: "2026-11-30" }, { date: "2026-12-01" }]).map((d) => d.number), ["30", "1"]);
  // One day, more than a week, or no dates: no strip.
  assert.deepEqual(dayStrip([{ date: "2026-11-27" }, { date: "2026-11-27" }]), []);
  assert.deepEqual(dayStrip([{ date: "2026-11-01" }, { date: "2026-11-08" }]), []);
  assert.equal(dayStrip([{ date: "2026-11-01" }, { date: "2026-11-07" }]).length, 7);
  assert.deepEqual(dayStrip([{ date: "" }, { date: "next week" }]), []);
  assert.deepEqual(dayStrip([]), []);
});

test("barWidth and biggest: bars are a share of the biggest value", () => {
  assert.equal(biggest([{ value: 5 }, { value: 20 }, { value: Number.NaN }, { value: -3 }]), 20);
  assert.equal(biggest([]), 0);
  assert.equal(barWidth(20, 20), 100);
  assert.equal(barWidth(5, 20), 25);
  // A small value still shows. Zero, a refund, or no total shows nothing.
  assert.equal(barWidth(0.1, 1000), 4);
  assert.equal(barWidth(0, 20), 0);
  assert.equal(barWidth(-5, 20), 0);
  assert.equal(barWidth(5, 0), 0);
  assert.equal(barWidth(50, 20), 100);
  assert.equal(barWidth(Number.NaN, 20), 0);
});

test("initials: first and last name", () => {
  assert.equal(initials("Marcus Reed"), "MR");
  assert.equal(initials("  jamie  de la  cruz "), "JC");
  assert.equal(initials("Sam"), "S");
  assert.equal(initials("   "), "?");
});

test("dayLabel, rangeLabel, monthLabel: short dates", () => {
  assert.equal(dayLabel("2026-11-27"), "Fri, Nov 27");
  assert.equal(dayLabel("tomorrow"), "tomorrow");
  assert.equal(rangeLabel("2026-11-01", "2026-11-30"), "Nov 1 to Nov 30");
  assert.equal(rangeLabel("2026-11-27", "2026-11-27"), "Nov 27");
  assert.equal(rangeLabel("2026-11-27", ""), "Nov 27");
  assert.equal(rangeLabel("", "2026-11-30"), "Nov 30");
  assert.equal(rangeLabel("", ""), "");
  assert.equal(monthLabel("2026-11"), "Nov");
  assert.equal(monthLabel("2026-01"), "Jan");
  assert.equal(monthLabel("November"), "November");
});

test("countOf: one or many", () => {
  assert.equal(countOf(1, "booking"), "1 booking");
  assert.equal(countOf(0, "booking"), "0 bookings");
  assert.equal(countOf(3, "reply", "replies"), "3 replies");
});

test("shortWhen: saved times read in this device's time, anything else is left alone", () => {
  const want = new Date("2026-11-27T14:05:00Z").toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  assert.equal(shortWhen("2026-11-27 14:05:00"), want);
  assert.equal(shortWhen("2026-11-27T14:05:00Z"), want);
  assert.equal(shortWhen("2026-11-27T14:05:00.000Z"), want);
  assert.equal(shortWhen("2026-11-27T09:05:00-05:00"), want);
  assert.equal(shortWhen("yesterday"), "yesterday");
  assert.equal(shortWhen("2026-11-27"), "2026-11-27");
  assert.equal(shortWhen(""), "");
});
