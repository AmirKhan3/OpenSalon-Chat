import { INK, PAPER } from "./palette.ts";
export function calendarSlotMinutes(
  offsetY: number,
  height: number,
  dayStart: number,
  dayEnd: number,
  interval = 15,
): number {
  if (height <= 0 || dayEnd <= dayStart || interval <= 0) return dayStart;

  const ratio = Math.min(1, Math.max(0, offsetY / height));
  const minute = dayStart + ratio * (dayEnd - dayStart);
  const rounded = dayStart + Math.round((minute - dayStart) / interval) * interval;
  return Math.min(dayEnd - interval, Math.max(dayStart, rounded));
}

export function formatCalendarTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

/** "09:00" becomes "9 AM" and "13:30" becomes "1:30 PM". Without the period: "9" and "1:30". */
export function formatClock(time: string, withPeriod = true): string {
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(h)) return time;
  const hour = h % 12 === 0 ? 12 : h % 12;
  const text = m ? `${hour}:${String(m).padStart(2, "0")}` : `${hour}`;
  return withPeriod ? `${text} ${h % 24 < 12 ? "AM" : "PM"}` : text;
}

/** "9 – 9:30 AM", or "11:30 AM – 12:15 PM" when the two times are on different sides of noon. */
export function formatRange(start: string, end: string): string {
  const morning = (time: string) => Number(time.split(":")[0]) % 24 < 12;
  return `${formatClock(start, morning(start) !== morning(end))} – ${formatClock(end)}`;
}

/** The text colour to use on top of a solid colour: white on dark colours, near black on light ones. */
export function inkOn(color: string | null | undefined): typeof PAPER | typeof INK {
  const hex = (color ?? "").trim().replace(/^#/, "");
  const full = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return PAPER;
  const lum = luminance(full);
  // Pick whichever of the two has the higher WCAG contrast.
  return (lum + 0.05) / (luminance(INK.slice(1)) + 0.05) > 1.05 / (lum + 0.05) ? INK : PAPER;
}

/** WCAG relative luminance of a six-digit hex colour (no #). */
function luminance(hex: string): number {
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A stretch of the day, in minutes after midnight. */
export interface MinuteRange { start: number; end: number }

/** The minute of the day under a pointer, not rounded. */
export function pointerMinutes(offsetY: number, height: number, dayStart: number, dayEnd: number): number {
  if (height <= 0 || dayEnd <= dayStart) return dayStart;
  const ratio = Math.min(1, Math.max(0, offsetY / height));
  return dayStart + ratio * (dayEnd - dayStart);
}

const snap = (minutes: number, interval: number) => Math.round(minutes / interval) * interval;

/**
 * Which side edge a dragged item is held at: -1 for the left, 1 for the right, 0 for neither.
 * Held there, the calendar turns to the day before or the day after.
 */
export function edgeSide(x: number, left: number, right: number, zone = 32): -1 | 0 | 1 {
  if (right - left < zone * 3) return 0;
  if (x < left + zone) return -1;
  if (x >= right - zone) return 1;
  return 0;
}

/** A dragged item: it keeps its length, lands on a slot line, and stays inside the day. */
export function moveRange(start: number, length: number, dayStart: number, dayEnd: number, interval = 15): MinuteRange {
  const size = Math.min(Math.max(length, interval), dayEnd - dayStart);
  const from = Math.min(dayEnd - size, Math.max(dayStart, snap(start, interval)));
  return { start: from, end: from + size };
}

/** A dragged bottom edge: the start stays, and the item is never shorter than one slot. */
export function resizeRange(start: number, pointer: number, dayEnd: number, interval = 15): MinuteRange {
  const end = Math.min(dayEnd, Math.max(start + interval, snap(pointer, interval)));
  return { start, end: Math.max(end, start + 1) };
}

/**
 * A new stretch drawn from where the finger went down. It starts as `first`
 * minutes long, grows as the pointer moves down, and turns upward when the
 * pointer goes above the first slot.
 */
export function drawRange(anchor: number, pointer: number, dayStart: number, dayEnd: number, interval = 15, first = 30): MinuteRange {
  const top = Math.min(dayEnd - interval, Math.max(dayStart, Math.floor(anchor / interval) * interval));
  if (pointer < top) {
    return { start: Math.max(dayStart, Math.min(top - interval, snap(pointer, interval))), end: top + interval };
  }
  const end = Math.max(top + first, snap(pointer, interval));
  return { start: top, end: Math.max(top + interval, Math.min(dayEnd, end)) };
}
