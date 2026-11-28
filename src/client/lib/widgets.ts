/** Small helpers for the cards in the assistant chat. No screen code here, so they are easy to test. */

import { parseDate, shiftDate } from "./dates";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^(\d{1,2}):(\d{2})/;

/** "14:30" -> "2:30 PM". Anything else comes back as it is. */
export function clock(time: string): string {
  const m = CLOCK.exec(time.trim());
  if (!m) return time.trim();
  const h = Number(m[1]);
  if (h > 23 || Number(m[2]) > 59) return time.trim();
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** "09:00-09:30" -> start "9:00 AM", end "9:30 AM". A single time has no end. */
export function timeRange(time: string): { start: string; end: string } {
  const [a = "", b = ""] = time.split("-");
  return { start: clock(a), end: b ? clock(b) : "" };
}

/** Sort key for a time of day: minutes after midnight. Unknown times go last. */
export function minutesOf(time: string): number {
  const m = CLOCK.exec(time.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : 24 * 60;
}

/** Rows in day order, one group per day. Rows with no date share one group at the end. */
export function groupByDay<T extends { date: string }>(rows: T[]): { date: string; rows: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = DAY.test(row.date) ? row.date : "";
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a < b ? -1 : a > b ? 1 : 0))
    .map(([date, list]) => ({ date, rows: list }));
}

export interface StripDay { date: string; letter: string; number: string; count: number }

/**
 * A row of days for a short list of bookings: every day from the first to the
 * last, with how many bookings each has. Only for 2 to 7 days. A longer list
 * gets no strip.
 */
export function dayStrip(rows: { date: string }[]): StripDay[] {
  const dates = rows.map((r) => r.date).filter((d) => DAY.test(d)).sort();
  if (dates.length === 0) return [];
  const first = dates[0];
  const last = dates[dates.length - 1];
  const out: StripDay[] = [];
  for (let date = first, i = 0; date <= last; date = shiftDate(date, 1), i += 1) {
    if (i >= 7) return [];
    const d = parseDate(date);
    if (Number.isNaN(d.getTime())) return [];
    out.push({
      date,
      letter: d.toLocaleDateString("en-US", { weekday: "short" }),
      number: String(d.getDate()),
      count: dates.filter((x) => x === date).length,
    });
  }
  return out.length >= 2 ? out : [];
}

/** How wide a bar is, in percent of the biggest one. A value above zero is never too thin to see. */
export function barWidth(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || value <= 0 || max <= 0) return 0;
  return Math.max(4, Math.min(100, Math.round((value / max) * 100)));
}

/** The biggest value in a list, or 0. */
export function biggest(rows: { value: number }[]): number {
  return rows.reduce((max, r) => (Number.isFinite(r.value) && r.value > max ? r.value : max), 0);
}

/** "Marcus Reed" -> "MR". One name gives one letter. No name gives "?". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : "";
  return (first + last).toUpperCase();
}

/** "2026-11-27" -> "Fri, Nov 27". Anything else comes back as it is. */
export function dayLabel(date: string): string {
  if (!DAY.test(date)) return date;
  const d = parseDate(date);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** "Nov 1 to Nov 30", or one day when both ends are the same. */
export function rangeLabel(start: string, end: string): string {
  const short = (date: string) => {
    if (!DAY.test(date)) return date;
    const d = parseDate(date);
    return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };
  if (!start && !end) return "";
  if (!end || start === end) return short(start);
  if (!start) return short(end);
  return `${short(start)} to ${short(end)}`;
}

/** "2026-11" -> "Nov". Anything else comes back as it is. */
export function monthLabel(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return month;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
  return Number.isNaN(d.getTime()) ? month : d.toLocaleDateString("en-US", { month: "short" });
}

/** "3 bookings", "1 booking". */
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** A saved time ("2026-11-27 14:05:00" in UTC, or ISO) as "Nov 27, 9:05 AM" on this device. Anything else comes back as it is. */
export function shortWhen(stamp: string): string {
  const s = stamp.trim();
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s)) return s;
  const iso = s.replace(" ", "T");
  const d = new Date(/[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
