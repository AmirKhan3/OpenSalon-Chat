import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";

process.env.SEED_DEMO_DATA = "false";
delete process.env.STAFF_PASSWORD;
delete process.env.STRIPE_SECRET_KEY;
for (const name of ["SMS_PROVIDER", "TELNYX_API_KEY", "TELNYX_FROM_NUMBER", "TWILIO_ACCOUNT_SID", "TWILIO_FROM_NUMBER"]) delete process.env[name];
process.env.PUBLIC_URL = "https://shop.test";

const db = await import("./db.js");
const { default: app } = await import("./index.js");
const { setShopClock } = await import("./shoptime.js");
const agent = await import("./agent.js");
const auto = await import("./automations.js");
const blocks = await import("./blocks.js");
const tools = await import("./stafftools.js");
const { saveSettings } = await import("./settings.js");

after(async () => {
  await auto.automationsIdle();
  await agent.agentIdle();
  setShopClock();
  await db.closeDB();
});

// New York is on winter time (UTC-5) in the first week of March 2026.
const NOW = "2026-03-02T15:00:00Z"; // Monday, 10:00 in New York
const MON = "2026-03-02";
const TUE = "2026-03-03";
const WED = "2026-03-04";
const SAT = "2026-03-07";
const SUN = "2026-03-08";
const NEXT_TUE = "2026-03-10";

beforeEach(async () => {
  await auto.automationsIdle();
  await agent.agentIdle();
  setShopClock(() => new Date(NOW));
  await db.resetDB("pglite:memory");
  await db.exec(`
    INSERT INTO staff (name, title, color) VALUES ('Marcus', 'Owner', '#111111'), ('Dre', 'Barber', '#222222');
    INSERT INTO services (name, duration, price, category) VALUES ('Haircut', 30, 35, 'Cuts');
    INSERT INTO clients (name, email, phone) VALUES ('Jamie Rivera', 'jamie@example.com', '(555) 555-0101'), ('Sam Lee', '', '+15555550199');
  `);
  await saveSettings({ shop_name: "Marcus Cuts", timezone: "America/New_York" });
});

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method, headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

async function use(name: string, input: object): Promise<any> {
  const all = tools.staffTools({}) as Record<string, any>;
  assert.ok(all[name], `no tool ${name}`);
  return all[name].execute(input, { toolCallId: "t", messages: [] });
}

async function visit(date: string, start: string, end: string, staff = 1, status = "booked") {
  await db.run(
    `INSERT INTO appointments (identifier, client_id, staff_id, status, scheduled_date, start_time, end_time, total_price, source)
     VALUES (?, 1, ?, ?, ?, ?, ?, 35, 'staff')`,
    [`B-${date}-${start}-${staff}-${status}`, staff, status, date, start, end],
  );
}

const lunch = (over: object = {}) => ({ staff_id: 1, weekdays: [1, 2, 3, 4, 5], start_time: "12:00", end_time: "13:00", reason: "Lunch", ...over });
const slots = async (date: string, staff = 1) =>
  ((await call("GET", `/api/public/availability?date=${date}&service_ids=1&staff_id=${staff}`)).body.slots as { time: string }[]).map((s) => s.time);

test("a repeating block shows on its days only, between its first and last date", async () => {
  const rule = await blocks.createBlockRule({ ...lunch(), start_date: TUE, end_date: NEXT_TUE });
  const all = await blocks.blockedBetween(MON, "2026-03-15");
  // Tuesday to Friday, then Monday and Tuesday. Not the Monday before the first date, not the weekend.
  assert.deepEqual(all.map((b) => b.blocked_date), [TUE, WED, "2026-03-05", "2026-03-06", "2026-03-09", NEXT_TUE]);
  assert.ok(all.every((b) => b.id < 0 && b.rule_id === rule.id && b.start_time === "12:00" && b.reason === "Lunch"));
  assert.equal(new Set(all.map((b) => b.id)).size, all.length);
  // Only that barber.
  assert.equal((await blocks.blockedBetween(MON, "2026-03-15", 2)).length, 0);
  assert.equal((await blocks.blockedBetween(MON, "2026-03-15", 1)).length, 6);
});

test("a one-day block and a repeating block come back together, in time order", async () => {
  await blocks.createBlockRule({ ...lunch(), start_date: MON, end_date: null });
  await db.run("INSERT INTO blocked_slots (staff_id, blocked_date, start_time, end_time, reason) VALUES (1, ?, '09:00', '10:00', 'Dentist')", [TUE]);
  const day = await blocks.blockedBetween(TUE, TUE);
  assert.deepEqual(day.map((b) => [b.reason, b.rule_id ?? null]), [["Dentist", null], ["Lunch", day[1].rule_id]]);
  assert.ok(day[0].id > 0 && day[1].id < 0);
});

test("one day can be opened, and the other days stay blocked", async () => {
  const rule = await blocks.createBlockRule({ ...lunch(), start_date: MON, end_date: null });
  assert.equal(await blocks.skipBlockRuleDate(rule, TUE), true);
  assert.equal(await blocks.skipBlockRuleDate(rule, TUE), true); // twice is fine
  assert.equal(await blocks.skipBlockRuleDate(rule, SAT), false); // not a day of this block
  assert.deepEqual((await blocks.blockedBetween(MON, WED)).map((b) => b.blocked_date), [MON, WED]);
  await blocks.deleteBlockRule(rule.id);
  assert.equal((await blocks.blockedBetween(MON, WED)).length, 0);
  assert.equal((await db.query("SELECT * FROM block_rule_skips")).length, 0);
});

test("a repeating block closes the time for online booking", async () => {
  assert.ok((await slots(TUE)).includes("12:00"));
  await blocks.createBlockRule({ ...lunch(), start_date: MON, end_date: null });
  const tue = await slots(TUE);
  assert.ok(!tue.includes("12:00") && !tue.includes("12:30"));
  assert.ok(tue.includes("11:30") && tue.includes("13:00"));
  // The other barber is still open, and so is a day the block is not on.
  assert.ok((await slots(TUE, 2)).includes("12:00"));
  // A booking in that time is refused for staff too.
  const made = await call("POST", "/api/appointments", { client_id: 1, staff_id: 1, scheduled_date: WED, start_time: "12:30", service_ids: [1] });
  assert.equal(made.status, 409);
});

test("bad repeating blocks are refused with a plain reason", () => {
  assert.match(blocks.blockRuleProblem({ ...lunch({ weekdays: [] }), start_date: MON, end_date: null })!, /at least one day/);
  assert.match(blocks.blockRuleProblem({ ...lunch({ start_time: "9:00" }), start_date: MON, end_date: null })!, /HH:MM/);
  assert.match(blocks.blockRuleProblem({ ...lunch({ end_time: "12:00" }), start_date: MON, end_date: null })!, /end after it starts/);
  assert.ok(blocks.blockRuleProblem({ ...lunch(), start_date: "2026-02-30", end_date: null }));
  assert.ok(blocks.blockRuleProblem({ ...lunch(), start_date: TUE, end_date: MON }));
  assert.equal(blocks.blockRuleProblem({ ...lunch(), start_date: MON, end_date: null }), null);
  // The same day twice is fine. A day that does not exist is not.
  assert.equal(blocks.blockRuleProblem({ ...lunch({ weekdays: [1, 1, 2] }), start_date: MON, end_date: null }), null);
  assert.match(blocks.blockRuleProblem({ ...lunch({ weekdays: [1, 7] }), start_date: MON, end_date: null })!, /at least one day/);
  assert.equal(blocks.describeWeekdays([1, 2, 3, 4, 5]), "Weekdays");
  assert.equal(blocks.describeWeekdays([0, 1, 2, 3, 4, 5, 6]), "Every day");
  assert.equal(blocks.describeWeekdays([1]), "Monday");
});

test("the API adds, lists, opens one day of, and removes a repeating block", async () => {
  await visit(WED, "12:30", "13:00");
  await visit(TUE, "12:00", "12:30", 1, "cancelled");
  await visit(WED, "12:00", "12:30", 2);
  const made = await call("POST", "/api/block-rules", lunch());
  assert.equal(made.status, 201);
  // The booking in the way stays, and comes back as a warning. Cancelled and other barbers do not count.
  assert.deepEqual(made.body.bookings.map((b: any) => [b.date, b.start_time, b.client]), [[WED, "12:30", "Jamie Rivera"]]);
  assert.equal((await db.query("SELECT * FROM appointments WHERE status = 'booked'")).length, 2);

  const list = await call("GET", "/api/block-rules");
  assert.equal(list.body.rules.length, 1);
  assert.deepEqual([list.body.rules[0].staff_name, list.body.rules[0].weekdays, list.body.rules[0].start_date], ["Marcus", [1, 2, 3, 4, 5], MON]);

  const cal = await call("GET", `/api/calendar?start=${MON}&end=${SUN}`);
  assert.equal(cal.body.blocked_slots.length, 5);
  assert.equal(cal.body.blocked_slots[0].rule_id, made.body.id);
  assert.equal(cal.body.blocked_slots[0].staff_name, "Marcus");

  assert.equal((await call("POST", `/api/block-rules/${made.body.id}/skip`, { date: TUE })).status, 200);
  assert.equal((await call("POST", `/api/block-rules/${made.body.id}/skip`, { date: SAT })).status, 400);
  assert.equal((await call("POST", "/api/block-rules/999/skip", { date: TUE })).status, 404);
  assert.equal((await call("GET", `/api/calendar?start=${MON}&end=${SUN}`)).body.blocked_slots.length, 4);

  // Saving the same break twice (a double tap) does not make a second one.
  const again = await call("POST", "/api/block-rules", lunch());
  assert.equal(again.status, 400);
  assert.match(again.body.error, /already saved/);
  assert.equal((await call("GET", "/api/block-rules")).body.rules.length, 1);
  // The same break from an earlier first day is a new one: the saved one does not cover those days.
  const earlier = await call("POST", "/api/block-rules", lunch({ start_date: "2020-01-06" }));
  assert.equal(earlier.status, 201, JSON.stringify(earlier.body));
  assert.equal((await call("DELETE", `/api/block-rules/${earlier.body.id}`)).status, 200);
  assert.equal((await call("POST", "/api/block-rules", lunch({ weekdays: [] }))).status, 400);
  assert.equal((await call("POST", "/api/block-rules", lunch({ staff_id: 99 }))).status, 400);
  assert.equal((await call("POST", "/api/block-rules", lunch({ end_time: "11:00" }))).status, 400);

  assert.equal((await call("DELETE", `/api/block-rules/${made.body.id}`)).status, 200);
  assert.equal((await call("GET", "/api/block-rules")).body.rules.length, 0);
});

test("Tolly blocks lunch every day with one call, and can open one day or remove it", async () => {
  await visit(WED, "12:30", "13:00");
  const done = await use("block_repeating_time", { staff_id: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], start: "12:00", end: "13:00", reason: "Lunch" });
  assert.equal(done.ok, true);
  assert.deepEqual([done.barber, done.days, done.time, done.from, done.until], ["Marcus", "Every day", "12:00-13:00", MON, ""]);
  assert.match(done.warning, /1 booking is already in this time/);
  assert.equal(done.bookings_in_this_time[0].client, "Jamie Rivera");
  assert.equal((await db.query("SELECT * FROM block_rules")).length, 1);
  assert.equal((await db.query("SELECT * FROM blocked_slots")).length, 0);

  // Asking again adds nothing.
  const again = await use("block_repeating_time", { staff_id: 1, weekdays: [6, 5, 4, 3, 2, 1, 0], start: "12:00", end: "13:00", reason: "Lunch" });
  assert.match(again.error, /already has this repeating block/);
  assert.equal((await db.query("SELECT * FROM block_rules")).length, 1);
  assert.match((await use("block_repeating_time", { staff_id: 9, weekdays: [1], start: "12:00", end: "13:00", reason: "" })).error, /no barber/);
  assert.match((await use("block_repeating_time", { staff_id: 1, weekdays: [1], start: "13:00", end: "12:00", reason: "" })).error, /end after it starts/);

  // The day view and the list both show it.
  const day = await use("get_schedule", { date: TUE });
  assert.deepEqual(day.blocked, [{ start_time: "12:00", end_time: "13:00", reason: "Lunch", barber: "Marcus", repeating_block_id: done.repeating_block_id }]);
  const list = await use("list_repeating_blocks", {});
  assert.deepEqual(list.repeating_blocks.map((r: any) => [r.repeating_block_id, r.barber, r.days, r.time]), [[done.repeating_block_id, "Marcus", "Every day", "12:00-13:00"]]);

  const one = await use("remove_repeating_block", { repeating_block_id: done.repeating_block_id, only_date: TUE });
  assert.deepEqual([one.ok, one.date, one.day], [true, TUE, "Tuesday"]);
  assert.equal((await use("get_schedule", { date: TUE })).blocked.length, 0);
  assert.equal((await use("get_schedule", { date: WED })).blocked.length, 1);

  assert.equal((await use("remove_repeating_block", { repeating_block_id: done.repeating_block_id })).ok, true);
  assert.equal((await use("get_schedule", { date: WED })).blocked.length, 0);
  assert.match((await use("remove_repeating_block", { repeating_block_id: done.repeating_block_id })).error, /no repeating block/);
});

test("one day of a repeating block gets a new time, and a booking in the way is asked about first", async () => {
  const made = await call("POST", "/api/block-rules", lunch());
  const rule = made.body.id;
  await visit(TUE, "13:00", "13:30");
  const day = (extra: object = {}) => ({ date: TUE, blocked_date: TUE, start_time: "12:30", end_time: "13:30", ...extra });

  // A booking is in the way: nothing changes, and the day is still part of the repeating block.
  const clash = await call("POST", `/api/block-rules/${rule}/move-day`, day());
  assert.equal(clash.status, 409);
  assert.equal(clash.body.conflicts.length, 1);
  assert.equal((await db.query("SELECT * FROM block_rule_skips")).length, 0);
  assert.equal((await db.query("SELECT * FROM blocked_slots")).length, 0);

  // A bad request also changes nothing.
  assert.equal((await call("POST", `/api/block-rules/${rule}/move-day`, day({ end_time: "12:00" }))).status, 400);
  assert.equal((await call("POST", `/api/block-rules/${rule}/move-day`, day({ date: SAT }))).status, 400);
  assert.equal((await call("POST", `/api/block-rules/${rule}/move-day`, day({ staff_id: 999 }))).status, 400);
  assert.equal((await call("POST", "/api/block-rules/999/move-day", day())).status, 404);
  assert.equal((await db.query("SELECT * FROM block_rule_skips")).length, 0);

  // The day's own old time does not count as in the way.
  const free = await call("POST", `/api/block-rules/${rule}/move-day`, day({ start_time: "12:15", end_time: "13:00" }));
  assert.equal(free.status, 200);
  const cal = await call("GET", `/api/calendar?start=${MON}&end=${SUN}`);
  assert.equal(cal.body.blocked_slots.length, 5);
  const single = cal.body.blocked_slots.find((b: any) => b.blocked_date === TUE);
  assert.deepEqual([single.rule_id, single.start_time, single.end_time], [null, "12:15", "13:00"]);

  // A second tap on the same day does not make a second block.
  assert.equal((await call("POST", `/api/block-rules/${rule}/move-day`, day({ start_time: "12:15", end_time: "13:00" }))).status, 400);
  assert.equal((await db.query("SELECT * FROM blocked_slots")).length, 1);

  // "Change anyway" saves over the booking.
  const forced = await call("POST", `/api/block-rules/${rule}/move-day`, { date: WED, blocked_date: TUE, start_time: "13:00", end_time: "13:30", allow_conflict: true });
  assert.equal(forced.status, 200);
  assert.equal((await db.query("SELECT * FROM blocked_slots")).length, 2);
});
