import assert from "node:assert/strict";
import { test } from "node:test";
import { collectWidgets, MAX_WIDGETS, MAX_WIDGET_JSON, parseWidgets, widgetsFor } from "./widgets.js";

const money = (n: number) => `$${n.toFixed(2)}`;
const row = (over: Record<string, unknown> = {}) => ({
  reference: "APT-1", date: "2026-11-27", time: "09:00-09:30", client: "Jamie Rivera", barber: "Marcus", services: "Haircut", price: "$30.00", status: "confirmed", ...over,
});

test("widgetsFor: a day has its bookings and its blocked time", () => {
  const [w] = widgetsFor("get_schedule", {
    date: "2026-11-27", day: "Friday", bookings: [{ ...row(), date: undefined }],
    blocked: [{ start_time: "12:00", end_time: "13:00", reason: "Lunch", barber: "Marcus" }],
  });
  assert.equal(w.kind, "day");
  if (w.kind !== "day") return;
  // A booking with no date takes the day's date.
  assert.equal(w.bookings[0].date, "2026-11-27");
  assert.deepEqual(w.blocked, [{ start: "12:00", end: "13:00", reason: "Lunch", barber: "Marcus" }]);
});

test("widgetsFor: an error, an unknown tool, or a bad result gives no card", () => {
  assert.deepEqual(widgetsFor("get_schedule", { error: "No such day." }), []);
  assert.deepEqual(widgetsFor("something_new", { ok: true }), []);
  assert.deepEqual(widgetsFor("get_schedule", null), []);
  assert.deepEqual(widgetsFor("get_schedule", "text"), []);
  assert.deepEqual(widgetsFor("get_schedule", [1, 2]), []);
  // An action that did not work gives no "done" card.
  assert.deepEqual(widgetsFor("create_appointment", { ok: false }), []);
});

test("widgetsFor: wrong types become empty values, never a crash", () => {
  const [w] = widgetsFor("find_client", { clients: [{ client_id: "x", name: 5, phone: null, staff_notes: {}, coming_bookings: "no" }, "junk"] });
  assert.deepEqual(w, { kind: "clients", clients: [{ id: 0, name: "5", phone: "", notes: "", last_visit: "", coming: [] }] });
});

test("widgetsFor: a client card keeps the staff notes and coming visits", () => {
  const [w] = widgetsFor("find_client", {
    clients: [{ client_id: 7, name: "Sam Lee", phone: "+15550001111", staff_notes: "Likes a low fade.", last_visit: "2026-11-01",
      coming_bookings: [{ reference: "APT-9", date: "2026-12-01", time: "10:00-10:30", status: "confirmed" }] }],
  });
  if (w.kind !== "clients") return assert.fail("not a clients card");
  assert.equal(w.clients[0].notes, "Likes a low fade.");
  assert.equal(w.clients[0].coming[0].reference, "APT-9");
});

test("widgetsFor: open times, services, barbers, products", () => {
  const [open] = widgetsFor("check_availability", { date: "2026-11-27", day: "Friday", minutes: 30, open_times: [{ time: "09:00" }, { time: "09:30" }, {}] });
  assert.deepEqual(open.kind === "open_times" && open.times, ["09:00", "09:30"]);

  const both = widgetsFor("list_services_and_barbers", { services: [{ name: "Haircut", minutes: 30, price: "$30.00" }], barbers: [{ name: "Marcus", color: "#336699" }] });
  assert.deepEqual(both.map((w) => w.kind), ["services", "staff"]);
  assert.equal(both[0].kind === "services" && both[0].services[0].on, true);

  const [products] = widgetsFor("list_products", { products: [{ name: "Pomade", stock: 2, low: true }] });
  assert.equal(products.kind === "products" && products.products[0].low, true);
});

test("widgetsFor: income uses the shop's money format and keeps the numbers for bars", () => {
  const [w] = widgetsFor("income_report", {
    start: "2026-11-01", end: "2026-11-30", income: 1200.5, services: 1000, tips: 220.5, refunds: 20,
    by_month: [{ month: "2026-11", income: 1200.5 }], by_method: [{ method: "card", total: 900 }, { name: "Cash", total: 300.5 }], by_barber: [{ barber: "Marcus", total: 1200.5 }],
  }, money);
  if (w.kind !== "income") return assert.fail("not an income card");
  assert.deepEqual(w.totals[0], { label: "Income", text: "$1200.50", value: 1200.5 });
  assert.deepEqual(w.by_month, [{ label: "2026-11", text: "$1200.50", value: 1200.5 }]);
  assert.deepEqual(w.by_method.map((m) => m.label), ["card", "Cash"]);
});

test("widgetsFor: a report counts bookings and lists top services", () => {
  const [w] = widgetsFor("get_report", { start: "2026-11-01", end: "2026-11-30", bookings: 12, completed: 10, no_shows: 1, booked_value: 400, top_services: [{ service: "Haircut", bookings: 8 }] }, money);
  if (w.kind !== "report") return assert.fail("not a report card");
  assert.deepEqual(w.stats.find((s) => s.label === "Bookings"), { label: "Bookings", value: "12" });
  assert.deepEqual(w.stats.find((s) => s.label === "Booked"), { label: "Booked", value: "$400.00" });
  assert.deepEqual(w.top_services, [{ label: "Haircut", text: "8", value: 8 }]);
});

test("widgetsFor: an action gives a done card with only the lines that have a value", () => {
  const [w] = widgetsFor("create_appointment", { ok: true, client: "Jamie Rivera", day: "Friday", date: "2026-11-27", time: "09:00", reference: "APT-3", warning: "Outside shop hours." });
  assert.deepEqual(w, {
    kind: "done", tool: "create_appointment", title: "Appointment booked",
    lines: [{ label: "Client", value: "Jamie Rivera" }, { label: "When", value: "Friday 2026-11-27 09:00" }, { label: "Reference", value: "APT-3" }],
    warning: "Outside shop hours.", note: "",
  });
  const [saved] = widgetsFor("update_settings", { ok: true, changed: ["agent_name", "shop_name"] });
  assert.deepEqual(saved.kind === "done" && saved.lines, [{ label: "Changed", value: "agent name, shop name" }]);
});

test("widgetsFor: long text is cut", () => {
  const [w] = widgetsFor("preview_automation", { text: "x".repeat(5000), appointment: { client_name: "Sam" } });
  assert.equal(w.kind === "text_preview" && w.text.length, 700);
  assert.equal(w.kind === "text_preview" && w.to, "Sam");
});

test("collectWidgets: empty lists give no card", () => {
  assert.deepEqual(collectWidgets([
    { toolName: "get_schedule", output: { date: "2026-11-27", bookings: [], blocked: [] } },
    { toolName: "find_client", output: { clients: [] } },
    { toolName: "check_availability", output: { date: "2026-11-27", open_times: [] } },
  ]), []);
});

test("collectWidgets: the same day asked twice shows once, with the newest data", () => {
  const out = collectWidgets([
    { toolName: "get_schedule", output: { date: "2026-11-27", bookings: [row()] } },
    { toolName: "get_schedule", output: { date: "2026-11-28", bookings: [row({ date: "2026-11-28" })] } },
    { toolName: "get_schedule", output: { date: "2026-11-27", bookings: [row(), row({ reference: "APT-2" })] } },
  ]);
  assert.deepEqual(out.map((w) => w.kind === "day" && [w.date, w.bookings.length]), [["2026-11-28", 1], ["2026-11-27", 2]]);
});

test("collectWidgets: after an action, the lookups before it are dropped", () => {
  const out = collectWidgets([
    { toolName: "find_client", output: { clients: [{ client_id: 1, name: "Jamie" }] } },
    { toolName: "check_availability", output: { date: "2026-11-27", open_times: [{ time: "09:00" }] } },
    { toolName: "create_appointment", output: { ok: true, client: "Jamie", reference: "APT-3" } },
    { toolName: "get_schedule", output: { date: "2026-11-27", bookings: [row()] } },
  ]);
  assert.deepEqual(out.map((w) => w.kind), ["done", "day"]);
});

test("collectWidgets: a list read only to find an id gives no card when another tool ran", () => {
  const barbers = { toolName: "list_services_and_barbers", output: { services: [{ name: "Haircut", minutes: 30, price: "$30.00" }], barbers: [{ name: "Marcus", color: "#336699" }] } };
  // The action failed, so there is no "done" card. The barber list still must not show.
  assert.deepEqual(collectWidgets([barbers, { toolName: "block_time", output: { error: "Nothing was blocked." } }]), []);
  assert.deepEqual(collectWidgets([barbers, { toolName: "get_schedule", output: { date: "2026-11-27", bookings: [row()] } }]).map((w) => w.kind), ["day"]);
  // Asked for on its own, it shows.
  assert.deepEqual(collectWidgets([barbers]).map((w) => w.kind), ["services", "staff"]);
});

test("widgetsFor: a repeating block gives a done card, with a warning for bookings in the way", () => {
  const [w] = widgetsFor("block_repeating_time", { ok: true, barber: "Marcus", days: "Every day", time: "12:00-13:00", reason: "Lunch", from: "2026-11-28", until: "", warning: "1 booking is already in this time and stays booked. Tell the owner." });
  if (w.kind !== "done") return assert.fail("not a done card");
  assert.equal(w.title, "Repeating block added");
  assert.ok(w.lines.some((l) => l.label === "Days" && l.value === "Every day"));
  assert.ok(!w.lines.some((l) => l.label === "Until"));
  assert.match(w.warning, /1 booking/);
  const [one] = widgetsFor("remove_repeating_block", { ok: true, barber: "Marcus", date: "2026-12-04", day: "Friday", time: "12:00-13:00", reason: "Lunch", kept: "The other days stay blocked." });
  assert.equal(one.kind === "done" && one.title, "Repeating block removed");
});

test("collectWidgets: bad entries are skipped and the count and size are capped", () => {
  assert.deepEqual(collectWidgets([{}, { toolName: 5, output: {} }, { toolName: "get_schedule" }] as never), []);

  const many = Array.from({ length: 10 }, (_, i) => ({ toolName: "get_schedule", output: { date: `2026-11-${10 + i}`, bookings: [row()] } }));
  const capped = collectWidgets(many);
  assert.equal(capped.length, MAX_WIDGETS);
  // The newest ones are kept.
  const newest = capped.at(-1);
  assert.equal(newest?.kind === "day" && newest.date, "2026-11-19");

  const big = Array.from({ length: 6 }, (_, i) => ({
    toolName: "list_appointments",
    output: { bookings: Array.from({ length: 60 }, (_, j) => row({ reference: `APT-${i}-${j}`, services: "s".repeat(200), date: `2026-11-${10 + i}` })) },
  }));
  const fit = collectWidgets(big);
  assert.ok(fit.length >= 1 && fit.length < 6);
  assert.ok(JSON.stringify(fit).length <= MAX_WIDGET_JSON);
});

test("parseWidgets: bad or missing data gives none", () => {
  assert.deepEqual(parseWidgets(null), []);
  assert.deepEqual(parseWidgets(""), []);
  assert.deepEqual(parseWidgets("not json"), []);
  assert.deepEqual(parseWidgets('{"kind":"day"}'), []);
  assert.deepEqual(parseWidgets('[1,"x",{"no":"kind"},{"kind":"done","tool":"t","title":"T","lines":[],"warning":"","note":""}]').map((w) => w.kind), ["done"]);
});

test("collectWidgets: two actions of the same kind keep two cards, and two different booking lists stay apart", () => {
  const done = collectWidgets([
    { toolName: "delete_client", output: { ok: true } },
    { toolName: "delete_client", output: { ok: true } },
  ]);
  assert.deepEqual(done.map((w) => w.kind), ["done", "done"]);

  const lists = collectWidgets([
    { toolName: "list_appointments", output: { bookings: [row()] } },
    { toolName: "list_appointments", output: { bookings: [row({ reference: "APT-9", client: "Sam Lee" })] } },
    { toolName: "list_appointments", output: { bookings: [row()] } },
  ]);
  assert.deepEqual(lists.map((w) => w.kind === "bookings" && w.bookings[0].reference), ["APT-9", "APT-1"]);
});
