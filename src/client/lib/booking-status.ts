/** The states a booking can be in, in the order a visit moves through them, with the words the barber reads. */
export const BOOKING_STATUSES = [
  { value: "pending", label: "Waiting for pre-pay", short: "Pre-pay" },
  { value: "booked", label: "Booked", short: "Booked" },
  { value: "confirmed", label: "Confirmed", short: "Confirmed" },
  { value: "in_progress", label: "In progress", short: "In progress" },
  { value: "completed", label: "Completed", short: "Completed" },
  { value: "cancelled", label: "Cancelled", short: "Cancelled" },
  { value: "no_show", label: "No show", short: "No show" },
] as const;

/** The choices of the filter above the list of bookings: all of them first, then each state. */
export const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "All" },
  ...BOOKING_STATUSES.map((s) => ({ value: s.value, label: s.short })),
];

/**
 * The states the barber can set by hand. A booking only waits for its pre-pay by itself,
 * so that choice shows only while the booking is in it.
 */
export function statusChoices(current: string): { value: string; label: string }[] {
  return BOOKING_STATUSES
    .filter((s) => s.value !== "pending" || current === "pending")
    .map((s) => ({ value: s.value, label: s.label }));
}

/** The day of a booking in a few letters: "Dec 1". Another year than this one is shown: "Dec 1, 2025". */
export function bookingDay(date: string, now: Date = new Date()): string {
  const text = date ?? "";
  const [y, m, d] = text.slice(0, 10).split("-").map(Number);
  const day = new Date(y, m - 1, d);
  // A date that is not a real day ("2026-02-31", "soon") is shown as it came, not as some other day.
  if (!y || day.getFullYear() !== y || day.getMonth() !== m - 1 || day.getDate() !== d) return text;
  return day.toLocaleDateString("en-US", y === now.getFullYear()
    ? { month: "short", day: "numeric" }
    : { month: "short", day: "numeric", year: "numeric" });
}

/** The name of a booking: who it is for and the day, as in "Tony Russo, Dec 1". */
export function bookingTitle(clientName: string | null | undefined, date: string, now: Date = new Date()): string {
  return `${clientName?.trim() || "Client"}, ${bookingDay(date, now)}`;
}
