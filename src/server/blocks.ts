/**
 * Blocked time: single blocks (blocked_slots) and repeating blocks (block_rules).
 * Every reader goes through blockedBetween, so a repeating block closes the time
 * for clients, for Tolly and for the calendar in the same way.
 */
import { get, query, run } from "./db.js";
import { TIME, addDays, daysBetween, isValidDate, weekdayOf } from "./shoptime.js";

export interface BlockRule {
  id: number;
  staff_id: number;
  /** 0 = Sunday ... 6 = Saturday, sorted. */
  weekdays: number[];
  start_time: string;
  end_time: string;
  reason: string;
  start_date: string;
  end_date: string | null;
}

export interface Blocked {
  /** The blocked_slots id, or a negative number for a day of a repeating block. */
  id: number;
  /** Set when this day comes from a repeating block. */
  rule_id: number | null;
  staff_id: number;
  blocked_date: string;
  start_time: string;
  end_time: string;
  reason: string;
}

type RuleRow = Omit<BlockRule, "weekdays"> & { weekdays: string; reason: string | null };

export function parseWeekdays(text: string): number[] {
  const days = text.split(",").map((d) => d.trim()).filter((d) => d !== "").map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  return [...new Set(days)].sort((a, b) => a - b);
}

const toRule = (row: RuleRow): BlockRule => ({
  id: row.id, staff_id: row.staff_id, weekdays: parseWeekdays(row.weekdays),
  start_time: row.start_time, end_time: row.end_time, reason: row.reason ?? "",
  start_date: row.start_date, end_date: row.end_date || null,
});

const RULE_COLUMNS = "id, staff_id, weekdays, start_time, end_time, reason, start_date, end_date";

export async function listBlockRules(staffId?: number): Promise<BlockRule[]> {
  const rows = await query<RuleRow>(
    `SELECT ${RULE_COLUMNS} FROM block_rules ${staffId ? "WHERE staff_id = ?" : ""} ORDER BY start_time, id`,
    staffId ? [staffId] : [],
  );
  return rows.map(toRule);
}

export async function getBlockRule(id: number): Promise<BlockRule | null> {
  const row = await get<RuleRow>(`SELECT ${RULE_COLUMNS} FROM block_rules WHERE id = ?`, [id]);
  return row ? toRule(row) : null;
}

/** A stable, negative id for one day of a repeating block. It never meets a blocked_slots id. */
export function occurrenceId(ruleId: number, date: string): number {
  return -(ruleId * 100_000 + daysBetween("2000-01-01", date));
}

/** The days of `rule` from `from` to `to` (both included), before skips. */
export function ruleDates(rule: BlockRule, from: string, to: string): string[] {
  const first = rule.start_date > from ? rule.start_date : from;
  const last = rule.end_date && rule.end_date < to ? rule.end_date : to;
  const dates: string[] = [];
  if (!isValidDate(first) || !isValidDate(last)) return dates;
  for (let date = first; date <= last; date = addDays(date, 1)) {
    if (rule.weekdays.includes(weekdayOf(date))) dates.push(date);
  }
  return dates;
}

/** All blocked time from `from` to `to` (both included): single blocks and the days of repeating blocks. */
export async function blockedBetween(from: string, to: string, staffId?: number): Promise<Blocked[]> {
  const singles = await query<Omit<Blocked, "rule_id" | "reason"> & { reason: string | null }>(
    `SELECT id, staff_id, blocked_date, start_time, end_time, reason FROM blocked_slots
     WHERE blocked_date >= ? AND blocked_date <= ? ${staffId ? "AND staff_id = ?" : ""}`,
    staffId ? [from, to, staffId] : [from, to],
  );
  const out: Blocked[] = singles.map((b) => ({ ...b, rule_id: null, reason: b.reason ?? "" }));

  const rules = (await listBlockRules(staffId)).filter((r) => r.start_date <= to && (!r.end_date || r.end_date >= from));
  if (rules.length > 0) {
    const skips = await query<{ rule_id: number; skip_date: string }>(
      "SELECT rule_id, skip_date FROM block_rule_skips WHERE skip_date >= ? AND skip_date <= ?", [from, to],
    );
    const skipped = new Set(skips.map((s) => `${s.rule_id}|${s.skip_date}`));
    for (const rule of rules) {
      for (const date of ruleDates(rule, from, to)) {
        if (skipped.has(`${rule.id}|${date}`)) continue;
        out.push({
          id: occurrenceId(rule.id, date), rule_id: rule.id, staff_id: rule.staff_id, blocked_date: date,
          start_time: rule.start_time, end_time: rule.end_time, reason: rule.reason,
        });
      }
    }
  }
  return out.sort((a, b) =>
    a.blocked_date.localeCompare(b.blocked_date) || a.start_time.localeCompare(b.start_time) || a.id - b.id);
}

export interface NewBlockRule {
  staff_id: number;
  weekdays: number[];
  start_time: string;
  end_time: string;
  reason?: string;
  start_date: string;
  end_date?: string | null;
}

/** Why a new repeating block cannot be saved, or null when it is fine. */
export function blockRuleProblem(rule: NewBlockRule): string | null {
  const days = parseWeekdays(rule.weekdays.join(","));
  if (days.length === 0 || rule.weekdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return "Pick at least one day of the week.";
  if (!TIME.test(rule.start_time) || !TIME.test(rule.end_time)) return "Times must be HH:MM.";
  if (rule.end_time <= rule.start_time) return "The block must end after it starts.";
  if (!isValidDate(rule.start_date)) return "The first day must be a date like 2026-03-02.";
  if (rule.end_date && !isValidDate(rule.end_date)) return "The last day must be a date like 2026-03-02.";
  if (rule.end_date && rule.end_date < rule.start_date) return "The last day must not be before the first day.";
  return null;
}

/**
 * A saved repeating block with the same barber, days, times and last day that
 * already covers the first day of the new one, if there is one.
 */
export async function sameBlockRule(rule: NewBlockRule): Promise<BlockRule | null> {
  const days = parseWeekdays(rule.weekdays.join(",")).join(",");
  return (await listBlockRules(rule.staff_id)).find((r) =>
    r.start_time === rule.start_time && r.end_time === rule.end_time && r.weekdays.join(",") === days &&
    (r.end_date || null) === (rule.end_date || null) && r.start_date <= rule.start_date) ?? null;
}

/** Saves a repeating block. Check it with blockRuleProblem first. */
export async function createBlockRule(rule: NewBlockRule): Promise<BlockRule> {
  const row = await get<{ id: number }>(
    `INSERT INTO block_rules (staff_id, weekdays, start_time, end_time, reason, start_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [rule.staff_id, parseWeekdays(rule.weekdays.join(",")).join(","), rule.start_time, rule.end_time,
      (rule.reason ?? "").trim(), rule.start_date, rule.end_date || null],
  );
  return (await getBlockRule(row!.id))!;
}

export async function deleteBlockRule(id: number): Promise<void> {
  await run("DELETE FROM block_rules WHERE id = ?", [id]);
}

/** Takes one day out of a repeating block. False when the block does not fall on that day. */
export async function skipBlockRuleDate(rule: BlockRule, date: string): Promise<boolean> {
  if (!isValidDate(date) || !ruleDates(rule, date, date).includes(date)) return false;
  await run(
    "INSERT INTO block_rule_skips (rule_id, skip_date) VALUES (?, ?) ON CONFLICT (rule_id, skip_date) DO NOTHING",
    [rule.id, date],
  );
  return true;
}

export interface Clash { date: string; start_time: string; end_time: string; client: string }

/** Bookings already on the calendar that the repeating block covers, in the next `days` days. They stay booked. */
export async function bookingsUnderRule(rule: BlockRule, today: string, days = 365): Promise<Clash[]> {
  const from = rule.start_date > today ? rule.start_date : today;
  const to = addDays(today, days);
  const dates = new Set(ruleDates(rule, from, to));
  if (dates.size === 0) return [];
  const rows = await query<{ scheduled_date: string; start_time: string; end_time: string; client: string | null }>(
    `SELECT a.scheduled_date, a.start_time, a.end_time, c.name AS client
     FROM appointments a LEFT JOIN clients c ON c.id = a.client_id
     WHERE a.staff_id = ? AND a.status != 'cancelled' AND a.scheduled_date >= ? AND a.scheduled_date <= ?
       AND a.start_time < ? AND a.end_time > ?
     ORDER BY a.scheduled_date, a.start_time`,
    [rule.staff_id, from, to, rule.end_time, rule.start_time],
  );
  return rows.filter((r) => dates.has(r.scheduled_date))
    .map((r) => ({ date: r.scheduled_date, start_time: r.start_time, end_time: r.end_time, client: r.client || "Client" }));
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Every day", "Weekdays", "Monday, Wednesday". */
export function describeWeekdays(days: number[]): string {
  const key = [...days].sort((a, b) => a - b).join(",");
  if (key === "0,1,2,3,4,5,6") return "Every day";
  if (key === "1,2,3,4,5") return "Weekdays";
  if (key === "0,6") return "Weekends";
  return days.map((d) => DAY_NAMES[d]).join(", ");
}
