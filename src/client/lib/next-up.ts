/** What the Home screen shows on top: the visit in the chair now, or the next one today. */

export interface UpItem {
  id: number;
  status: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
}

export interface NextUp<T extends UpItem> { kind: "now" | "next"; appointment: T }

/** Visits that are still ahead, or can be in the chair. */
const OPEN = ["pending", "booked", "confirmed"];

const byStart = (a: UpItem, b: UpItem) => a.start_time.localeCompare(b.start_time) || a.id - b.id;

/**
 * The visit to show for this date and clock time ("HH:MM").
 * "now" is a visit that was started, or one whose time slot holds the clock.
 * "next" is the first visit later today. Nothing today means nothing to show.
 */
export function nextUp<T extends UpItem>(list: T[], date: string, clock: string): NextUp<T> | null {
  const todays = list.filter((a) => a.scheduled_date === date).sort(byStart);

  const started = todays.find((a) => a.status === "in_progress");
  if (started) return { kind: "now", appointment: started };

  const inSlot = todays.find((a) => OPEN.includes(a.status) && a.start_time <= clock && clock < a.end_time);
  if (inSlot) return { kind: "now", appointment: inSlot };

  const later = todays.find((a) => OPEN.includes(a.status) && a.start_time > clock);
  return later ? { kind: "next", appointment: later } : null;
}

/** The clock time of a moment, as "HH:MM" in the device's time. */
export function clockOf(moment: Date): string {
  return `${String(moment.getHours()).padStart(2, "0")}:${String(moment.getMinutes()).padStart(2, "0")}`;
}

/** Whole minutes from the clock to a later time, such as a start or an end. Never below zero. */
export function minutesUntil(clock: string, start: string): number {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return Math.max(0, mins(start) - mins(clock));
}

/** Minutes a visit has run past its end time. Never below 0. */
export function minutesPast(clock: string, end: string): number {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return Math.max(0, mins(clock) - mins(end));
}

/** What a screen reader hears for a visit happening now. */
export function nowWords(left: number, over: number): string {
  if (over > 0) return `over by ${inWords(over).slice(3)}`;
  return left > 0 ? `ends ${inWords(left)}` : "";
}

/** "in 5 min", "in 1 hr", "in 2 hr 10 min". */
export function inWords(minutes: number): string {
  if (minutes < 1) return "now";
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `in ${hours} hr` : `in ${hours} hr ${rest} min`;
}

/** The short count for the small pill: "5m", "1h", "2h 10m". */
export function shortWait(minutes: number): string {
  if (minutes < 1) return "0m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** The count for the folded pill, where room is tight: minutes under an hour, then whole hours ("25m", "2h"). */
export function pillWait(minutes: number): string {
  return minutes < 60 ? shortWait(minutes) : `${Math.round(minutes / 60)}h`;
}

/** How far a visit is along at this clock time, from 0 to 1. */
export function progressOf(clock: string, start: string, end: string): number {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const length = mins(end) - mins(start);
  if (!(length > 0)) return 0;
  return Math.min(1, Math.max(0, (mins(clock) - mins(start)) / length));
}

/** The short line for a visit: "Now" or "Soon". The card shows the times. */
export function upLabel(kind: "now" | "next"): string {
  return kind === "now" ? "Now" : "Soon";
}

/**
 * What the visit on show is. When it changes, the card opens again:
 * a new visit came up, or the one that was coming up has started.
 */
export function upKey(up: NextUp<UpItem> | null): string {
  return up ? `${up.appointment.id}:${up.kind}` : "";
}

/** True on an iPhone or iPad. An iPad can say it is a Mac, so touch points decide. */
export function isIos(userAgent: string, platform = "", touchPoints = 0): boolean {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return platform === "MacIntel" && touchPoints > 1;
}

/** Tip amounts for the quick buttons, from the price of the visit. */
export function tipFor(price: number, percent: number): string {
  if (!Number.isFinite(price) || price <= 0 || percent <= 0) return "";
  return (Math.round(price * percent) / 100).toFixed(2);
}
