import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOKING_STATUSES, STATUS_FILTERS, bookingDay, bookingTitle, statusChoices } from "./booking-status";

test("STATUS_FILTERS: all bookings come first, then one choice for each state", () => {
  assert.deepEqual(STATUS_FILTERS[0], { value: "", label: "All" });
  assert.equal(STATUS_FILTERS.length, BOOKING_STATUSES.length + 1);
  assert.equal(new Set(STATUS_FILTERS.map((f) => f.value)).size, STATUS_FILTERS.length);
});

test("statusChoices: waiting for pre-pay shows only while the booking waits", () => {
  assert.equal(statusChoices("booked").some((s) => s.value === "pending"), false);
  assert.equal(statusChoices("pending")[0].value, "pending");
  assert.equal(statusChoices("pending").length, statusChoices("booked").length + 1);
});

test("statusChoices: every other state can always be set", () => {
  assert.deepEqual(
    statusChoices("completed").map((s) => s.value),
    ["booked", "confirmed", "in_progress", "completed", "cancelled", "no_show"],
  );
});

test("bookingTitle: a booking is named by its client and its day", () => {
  const now = new Date(2026, 10, 29);
  assert.equal(bookingTitle("Tony Russo", "2026-12-01", now), "Tony Russo, Dec 1");
  assert.equal(bookingTitle("  Tony Russo ", "2026-12-01T00:00:00.000Z", now), "Tony Russo, Dec 1");
});

test("bookingTitle: a booking with no client name still gets a name", () => {
  const now = new Date(2026, 10, 29);
  assert.equal(bookingTitle("", "2026-12-01", now), "Client, Dec 1");
  assert.equal(bookingTitle(undefined, "2026-12-01", now), "Client, Dec 1");
});

test("bookingDay: another year is shown, and a bad date is left as it is", () => {
  const now = new Date(2026, 10, 29);
  assert.equal(bookingDay("2025-03-09", now), "Mar 9, 2025");
  assert.equal(bookingDay("2027-01-02", now), "Jan 2, 2027");
  assert.equal(bookingDay("soon", now), "soon");
  assert.equal(bookingDay("2026-02-31", now), "2026-02-31");
  assert.equal(bookingDay("2026-xx-05", now), "2026-xx-05");
  assert.equal(bookingDay(undefined as unknown as string, now), "");
  assert.equal(bookingDay("2026-12-01T10:00:00Z", now), "Dec 1");
});
