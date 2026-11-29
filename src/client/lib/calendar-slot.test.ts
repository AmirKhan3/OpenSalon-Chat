import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarSlotMinutes, drawRange, edgeSide, formatCalendarTime, inkOn, moveRange, pointerMinutes, resizeRange } from "./calendar-slot.ts";

test("calendar clicks round to the nearest 15-minute slot", () => {
  const dayStart = 7 * 60;
  const dayEnd = 21 * 60;
  const height = 14 * 64;
  const tenSeventeenOffset = ((10 * 60 + 17 - dayStart) / (dayEnd - dayStart)) * height;

  assert.equal(calendarSlotMinutes(tenSeventeenOffset, height, dayStart, dayEnd), 10 * 60 + 15);
  assert.equal(formatCalendarTime(10 * 60 + 15), "10:15");
});

test("calendar clicks stay inside the visible booking day", () => {
  const dayStart = 7 * 60;
  const dayEnd = 21 * 60;

  assert.equal(calendarSlotMinutes(-50, 896, dayStart, dayEnd), dayStart);
  assert.equal(calendarSlotMinutes(1000, 896, dayStart, dayEnd), dayEnd - 15);
  assert.equal(formatCalendarTime(dayEnd - 15), "20:45");
});

test("a collapsed calendar safely falls back to opening time", () => {
  assert.equal(calendarSlotMinutes(100, 0, 420, 1260), 420);
});

test("clock times read like a phone calendar", async () => {
  const { formatClock, formatRange } = await import("./calendar-slot.ts");
  assert.equal(formatClock("09:00"), "9 AM");
  assert.equal(formatClock("13:30"), "1:30 PM");
  assert.equal(formatClock("00:05"), "12:05 AM");
  assert.equal(formatClock("12:00"), "12 PM");
  assert.equal(formatClock("09:15", false), "9:15");
  assert.equal(formatClock("soon"), "soon");
  assert.equal(formatRange("09:00", "09:30"), "9 – 9:30 AM");
  assert.equal(formatRange("11:30", "12:15"), "11:30 AM – 12:15 PM");
  assert.equal(formatRange("14:00", "15:00"), "2 – 3 PM");
});

test("text on a colour block stays readable", async () => {
  const { inkOn } = await import("./calendar-slot.ts");
  assert.equal(inkOn("#0b6e99"), "#ffffff");
  assert.equal(inkOn("#000"), "#ffffff");
  assert.equal(inkOn("#fde047"), "#1d1916");
  assert.equal(inkOn("#c4912f"), "#1d1916");
  assert.equal(inkOn("#3a4a5c"), "#ffffff");
  assert.equal(inkOn("#FFFFFF"), "#1d1916");
  assert.equal(inkOn("not a colour"), "#ffffff");
});

test("text on a missing colour is white", () => {
  assert.equal(inkOn(null), "#ffffff");
  assert.equal(inkOn(undefined), "#ffffff");
});

const DAY_START = 7 * 60;
const DAY_END = 21 * 60;

test("the pointer maps to a minute of the day and stays inside it", () => {
  assert.equal(pointerMinutes(0, 896, DAY_START, DAY_END), DAY_START);
  assert.equal(pointerMinutes(448, 896, DAY_START, DAY_END), 14 * 60);
  assert.equal(pointerMinutes(-50, 896, DAY_START, DAY_END), DAY_START);
  assert.equal(pointerMinutes(5000, 896, DAY_START, DAY_END), DAY_END);
  assert.equal(pointerMinutes(10, 0, DAY_START, DAY_END), DAY_START);
});

test("a moved item keeps its length, lands on a slot and stays in the day", () => {
  assert.deepEqual(moveRange(10 * 60 + 8, 45, DAY_START, DAY_END), { start: 10 * 60 + 15, end: 11 * 60 });
  assert.deepEqual(moveRange(10 * 60 + 7, 45, DAY_START, DAY_END), { start: 10 * 60, end: 10 * 60 + 45 });
  // Dragged above the first hour or below the last one.
  assert.deepEqual(moveRange(5 * 60, 60, DAY_START, DAY_END), { start: DAY_START, end: DAY_START + 60 });
  assert.deepEqual(moveRange(20 * 60 + 50, 60, DAY_START, DAY_END), { start: 20 * 60, end: DAY_END });
  // An odd length is kept as it is.
  assert.deepEqual(moveRange(9 * 60, 50, DAY_START, DAY_END), { start: 9 * 60, end: 9 * 60 + 50 });
});

test("a resized item keeps its start and is never shorter than one slot", () => {
  assert.deepEqual(resizeRange(10 * 60, 11 * 60 + 5, DAY_END), { start: 10 * 60, end: 11 * 60 });
  assert.deepEqual(resizeRange(10 * 60, 9 * 60, DAY_END), { start: 10 * 60, end: 10 * 60 + 15 });
  assert.deepEqual(resizeRange(20 * 60, 23 * 60, DAY_END), { start: 20 * 60, end: DAY_END });
  // A start that is off the slot lines still gets an end after it.
  assert.deepEqual(resizeRange(10 * 60 + 5, 10 * 60 + 6, DAY_END), { start: 10 * 60 + 5, end: 10 * 60 + 20 });
});

test("a drawn stretch starts at 30 minutes and follows the pointer both ways", () => {
  // Just pressed: the slot under the finger, 30 minutes long.
  assert.deepEqual(drawRange(10 * 60 + 10, 10 * 60 + 10, DAY_START, DAY_END), { start: 10 * 60, end: 10 * 60 + 30 });
  // Pulled down.
  assert.deepEqual(drawRange(10 * 60 + 10, 12 * 60 + 2, DAY_START, DAY_END), { start: 10 * 60, end: 12 * 60 });
  // Pulled up: the first slot stays in.
  assert.deepEqual(drawRange(10 * 60 + 10, 9 * 60 + 2, DAY_START, DAY_END), { start: 9 * 60, end: 10 * 60 + 15 });
  // The edges of the day.
  assert.deepEqual(drawRange(20 * 60 + 50, 20 * 60 + 50, DAY_START, DAY_END), { start: 20 * 60 + 45, end: DAY_END });
  assert.deepEqual(drawRange(7 * 60 + 5, 6 * 60, DAY_START, DAY_END), { start: DAY_START, end: DAY_START + 15 });
  assert.deepEqual(drawRange(12 * 60, 30 * 60, DAY_START, DAY_END), { start: 12 * 60, end: DAY_END });
});

test("a dragged item held at a side edge turns the day", () => {
  assert.equal(edgeSide(70, 56, 390), -1);
  assert.equal(edgeSide(88, 56, 390), 0);
  assert.equal(edgeSide(200, 56, 390), 0);
  assert.equal(edgeSide(357, 56, 390), 0);
  assert.equal(edgeSide(358, 56, 390), 1);
  assert.equal(edgeSide(400, 56, 390), 1);
  // Too narrow to have a middle: no edge at all.
  assert.equal(edgeSide(10, 0, 80), 0);
});
