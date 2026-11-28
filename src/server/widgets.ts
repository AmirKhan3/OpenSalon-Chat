/**
 * Cards for the barber's private chat with the assistant.
 *
 * When the assistant uses a staff tool, the result is turned into a "widget":
 * a small piece of data the dashboard draws as a card (a day, a client, a
 * report). Widgets are made from the real tool results, never from the
 * assistant's words. They are saved only in the staff assistant chat.
 */

export interface BookingRow {
  reference: string; date: string; time: string; client: string; barber: string; services: string; price: string; status: string;
}
export interface BlockedRow { start: string; end: string; reason: string; barber: string }
export interface ClientCard {
  id: number; name: string; phone: string; notes: string; last_visit: string;
  coming: { reference: string; date: string; time: string; status: string }[];
}
export interface Amount { label: string; text: string; value: number }
export interface Line { label: string; value: string }

export type Widget =
  | { kind: "day"; date: string; day: string; bookings: BookingRow[]; blocked: BlockedRow[] }
  | { kind: "bookings"; bookings: BookingRow[]; note: string }
  | { kind: "clients"; clients: ClientCard[] }
  | { kind: "open_times"; date: string; day: string; minutes: number; times: string[]; note: string }
  | { kind: "services"; services: { name: string; minutes: number; price: string; category: string; on: boolean }[] }
  | { kind: "staff"; staff: { name: string; title: string; phone: string; color: string; on: boolean }[] }
  | { kind: "products"; products: { name: string; brand: string; price: string; stock: number; low: boolean }[] }
  | { kind: "income"; start: string; end: string; totals: Amount[]; by_month: Amount[]; by_method: Amount[]; by_barber: Amount[]; note: string }
  | { kind: "report"; start: string; end: string; stats: Line[]; by_barber: Amount[]; top_services: Amount[] }
  | { kind: "automations"; automations: { name: string; on: boolean; summary: string; last_run: string }[] }
  | { kind: "runs"; name: string; runs: { status: string; detail: string; at: string; client: string }[] }
  | { kind: "shop"; name: string; lines: Line[]; hours: { name: string; closed: boolean; open: string; close: string }[] }
  | { kind: "chats"; chats: { name: string; channel: string; unread: number; last_message: string; last_from: string }[] }
  | { kind: "text_preview"; text: string; to: string }
  | { kind: "done"; tool: string; title: string; lines: Line[]; warning: string; note: string };

/** The most widgets one answer can carry. */
export const MAX_WIDGETS = 6;
/** The most saved text for one answer's widgets. */
export const MAX_WIDGET_JSON = 60_000;

type Rec = Record<string, unknown>;
type Money = (amount: number) => string;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 300): string => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "").slice(0, max);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const recs = (v: unknown, max: number): Rec[] => (Array.isArray(v) ? v.filter(isRec).slice(0, max) : []);
const lines = (pairs: [string, unknown][]): Line[] =>
  pairs.map(([label, value]) => ({ label, value: str(value) })).filter((l) => l.value !== "");

const defaultMoney: Money = (n) => {
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n); } catch { return `$${n.toFixed(2)}`; }
};

const booking = (b: Rec, date = ""): BookingRow => ({
  reference: str(b.reference, 40), date: str(b.date, 10) || date, time: str(b.time, 20), client: str(b.client, 80), barber: str(b.barber, 80),
  services: str(b.services, 200), price: str(b.price, 20), status: str(b.status, 20),
});

const when = (o: Rec): string => [str(o.day), str(o.date), str(o.time)].filter(Boolean).join(" ");

/** Titles for the "done" card of each action. */
const DONE: Record<string, { title: string; lines: (o: Rec) => [string, unknown][] }> = {
  text_client: { title: "Text sent", lines: (o) => [["To", o.sent_to]] },
  move_appointment: { title: "Appointment moved", lines: (o) => [["Client", o.client], ["When", when(o)], ["Barber", o.barber], ["Reference", o.reference]] },
  cancel_appointment: { title: "Appointment cancelled", lines: (o) => [["Client", o.client], ["Was", when(o)], ["Refund", o.refund], ["Reference", o.reference]] },
  create_appointment: {
    title: "Appointment booked",
    lines: (o) => [["Client", o.client], ["When", when(o)], ["Barber", o.barber], ["Services", o.services], ["Price", o.price], ["Reference", o.reference]],
  },
  delete_appointment: { title: "Appointment deleted", lines: (o) => [["Client", o.client], ["Was", when(o)]] },
  block_time: { title: "Time blocked", lines: (o) => [["Barber", o.barber], ["When", when(o)]] },
  block_repeating_time: {
    title: "Repeating block added",
    lines: (o) => [["Barber", o.barber], ["Days", o.days], ["Time", o.time], ["For", o.reason], ["From", o.from], ["Until", o.until]],
  },
  remove_repeating_block: {
    title: "Repeating block removed",
    lines: (o) => [["Barber", o.barber], ["Days", o.days], ["Only on", o.date ? when({ day: o.day, date: o.date }) : ""], ["Time", o.time], ["For", o.reason], ["Note", o.kept]],
  },
  record_payment: {
    title: "Payment recorded",
    lines: (o) => [["Client", o.client], ["Amount", o.amount], ["Tip", o.tip], ["Method", o.method], ["Paid on", o.paid_on], ["Still due", o.still_due], ["Reference", o.reference]],
  },
  add_client: { title: "Client added", lines: (o) => [["Name", o.name], ["Phone", o.phone]] },
  update_client: { title: "Client updated", lines: (o) => [["Name", o.name], ["Phone", o.phone], ["Email", o.email]] },
  delete_client: { title: "Client deleted", lines: () => [] },
  create_staff: { title: "Barber added", lines: (o) => [["Name", o.name]] },
  update_staff: { title: "Barber updated", lines: (o) => [["Name", o.name], ["Taking bookings", o.on === undefined ? "" : o.on ? "Yes" : "No"]] },
  delete_staff: { title: "Barber deleted", lines: () => [] },
  create_service: { title: "Service added", lines: (o) => [["Name", o.name], ["Minutes", o.minutes], ["Price", o.price]] },
  update_service: { title: "Service updated", lines: (o) => [["Name", o.name], ["Minutes", o.minutes], ["Price", o.price], ["On the menu", o.on === undefined ? "" : o.on ? "Yes" : "No"]] },
  delete_service: { title: "Service removed", lines: () => [] },
  create_product: { title: "Product added", lines: (o) => [["Name", o.name], ["Price", o.price], ["In stock", o.stock]] },
  update_product: { title: "Product updated", lines: (o) => [["Name", o.name], ["Price", o.price], ["In stock", o.stock]] },
  delete_product: { title: "Product deleted", lines: () => [] },
  create_automation: { title: "Automation created", lines: (o) => automationLines(o) },
  update_automation: { title: "Automation updated", lines: (o) => automationLines(o) },
  delete_automation: { title: "Automation deleted", lines: () => [] },
  run_automation_now: { title: "Automation started", lines: () => [] },
  update_settings: { title: "Settings saved", lines: (o) => [["Changed", Array.isArray(o.changed) ? o.changed.map((k) => str(k).replace(/_/g, " ")).join(", ") : ""]] },
};

function automationLines(o: Rec): [string, unknown][] {
  const a = isRec(o.automation) ? o.automation : o;
  return [["Name", a.name], ["What it does", a.summary], ["Status", a.on === undefined ? "" : a.on ? "On" : "Off"]];
}

/** The widgets for one tool result. An error result, or a tool we do not know, gives none. */
export function widgetsFor(tool: string, output: unknown, money: Money = defaultMoney): Widget[] {
  if (!isRec(output) || typeof output.error === "string") return [];
  const o = output;
  const amount = (label: unknown, value: unknown): Amount => ({ label: str(label, 60), text: money(num(value)), value: num(value) });

  switch (tool) {
    case "get_schedule":
      return [{
        kind: "day", date: str(o.date, 10), day: str(o.day, 20),
        bookings: recs(o.bookings, 40).map((b) => booking(b, str(o.date, 10))),
        blocked: recs(o.blocked, 20).map((b) => ({ start: str(b.start_time, 5), end: str(b.end_time, 5), reason: str(b.reason, 120), barber: str(b.barber, 80) })),
      }];
    case "list_appointments":
      return [{ kind: "bookings", bookings: recs(o.bookings, 60).map((b) => booking(b)), note: str(o.note) }];
    case "find_client":
      return [{
        kind: "clients",
        clients: recs(o.clients, 5).map((c) => ({
          id: num(c.client_id), name: str(c.name, 80), phone: str(c.phone, 30), notes: str(c.staff_notes, 400), last_visit: str(c.last_visit, 10),
          coming: recs(c.coming_bookings, 5).map((b) => ({ reference: str(b.reference, 40), date: str(b.date, 10), time: str(b.time, 20), status: str(b.status, 20) })),
        })),
      }];
    case "check_availability":
      return [{
        kind: "open_times", date: str(o.date, 10), day: str(o.day, 20), minutes: num(o.minutes),
        times: recs(o.open_times, 48).map((t) => str(t.time, 5)).filter(Boolean), note: str(o.note),
      }];
    case "list_services_and_barbers":
    case "list_services":
    case "list_staff": {
      const out: Widget[] = [];
      if (Array.isArray(o.services)) {
        out.push({
          kind: "services",
          services: recs(o.services, 40).map((s) => ({ name: str(s.name, 80), minutes: num(s.minutes), price: str(s.price, 20), category: str(s.category, 40), on: s.on !== false })),
        });
      }
      const people = Array.isArray(o.staff) ? o.staff : o.barbers;
      if (Array.isArray(people)) {
        out.push({
          kind: "staff",
          staff: recs(people, 30).map((s) => ({ name: str(s.name, 80), title: str(s.title, 60), phone: str(s.phone, 30), color: str(s.color, 20), on: s.on !== false })),
        });
      }
      return out;
    }
    case "list_products":
      return [{
        kind: "products",
        products: recs(o.products, 40).map((p) => ({ name: str(p.name, 80), brand: str(p.brand, 60), price: str(p.price, 20), stock: num(p.stock), low: p.low === true })),
      }];
    case "income_report":
      return [{
        kind: "income", start: str(o.start, 10), end: str(o.end, 10),
        totals: [amount("Income", o.income), amount("Services", o.services), amount("Tips", o.tips), amount("Refunds", o.refunds)],
        by_month: recs(o.by_month, 24).map((m) => amount(m.month, m.income)),
        by_method: recs(o.by_method, 10).map((m) => amount(m.name || m.method, m.total)),
        by_barber: recs(o.by_barber, 20).map((b) => amount(b.barber, b.total)),
        note: str(o.note),
      }];
    case "get_report":
      return [{
        kind: "report", start: str(o.start, 10), end: str(o.end, 10),
        stats: [
          { label: "Bookings", value: String(num(o.bookings)) }, { label: "Completed", value: String(num(o.completed)) },
          { label: "Cancelled", value: String(num(o.cancelled)) }, { label: "No-shows", value: String(num(o.no_shows)) },
          { label: "New clients", value: String(num(o.new_clients)) }, { label: "Booked", value: money(num(o.booked_value)) },
          { label: "Completed value", value: money(num(o.completed_value)) },
        ],
        by_barber: recs(o.by_barber, 20).map((b) => amount(b.barber, b.booked_value)),
        top_services: recs(o.top_services, 10).map((s) => ({ label: str(s.service, 60), text: String(num(s.bookings)), value: num(s.bookings) })),
      }];
    case "list_automations":
      return [{
        kind: "automations",
        automations: recs(o.automations, 30).map((a) => ({ name: str(a.name, 80), on: a.on === true, summary: str(a.summary, 240), last_run: str(a.last_run, 30) })),
      }];
    case "automation_history":
      return [{
        kind: "runs", name: str(o.name, 80),
        runs: recs(o.runs, 20).map((r) => ({ status: str(r.status, 20), detail: str(r.detail, 240), at: str(r.created_at, 30), client: str(r.client_name, 80) })),
      }];
    case "preview_automation":
      return [{ kind: "text_preview", text: str(o.text, 700), to: isRec(o.appointment) ? str(o.appointment.client_name, 80) : "" }];
    case "chats_needing_reply":
      return [{
        kind: "chats",
        chats: recs(o.chats, 20).map((c) => ({
          name: str(c.name, 80), channel: str(c.channel, 10), unread: num(c.unread), last_message: str(c.last_message, 200), last_from: str(c.last_from, 20),
        })),
      }];
    case "get_settings":
      return [{
        kind: "shop", name: str(o.shop_name, 80),
        lines: lines([["Address", o.address], ["Time zone", o.timezone], ["Assistant", o.agent_name]]),
        hours: recs(o.hours, 7).map((h) => ({ name: str(h.name, 12), closed: h.closed === true, open: str(h.open, 5), close: str(h.close, 5) })),
      }];
    default: {
      const done = DONE[tool];
      if (!done || o.ok !== true) return [];
      return [{ kind: "done", tool, title: done.title, lines: lines(done.lines(o)), warning: str(o.warning), note: str(o.note) }];
    }
  }
}

/** Two widgets with the same key show the same thing. Only the newest is kept. */
function keyOf(w: Widget): string {
  switch (w.kind) {
    case "day": case "open_times": return `${w.kind}:${w.date}`;
    case "runs": return `runs:${w.name}`;
    case "income": case "report": return `${w.kind}:${w.start}:${w.end}`;
    case "bookings": return `bookings:${w.bookings.map((b) => b.reference).join(",")}`;
    case "clients": return `clients:${w.clients.map((c) => c.id).join(",")}`;
    case "text_preview": return `text_preview:${w.text}`;
    default: return w.kind;
  }
}

/** Lists with nothing in them are not worth a card. The assistant says so in words. */
function isEmpty(w: Widget): boolean {
  switch (w.kind) {
    case "day": return w.bookings.length + w.blocked.length === 0;
    case "bookings": return w.bookings.length === 0;
    case "clients": return w.clients.length === 0;
    case "open_times": return w.times.length === 0;
    case "services": return w.services.length === 0;
    case "staff": return w.staff.length === 0;
    case "products": return w.products.length === 0;
    case "automations": return w.automations.length === 0;
    case "runs": return w.runs.length === 0;
    case "chats": return w.chats.length === 0;
    case "text_preview": return w.text === "";
    default: return false;
  }
}

/**
 * The widgets for one answer, from every tool result of the run, oldest first.
 * After an action, the lookups made before it are dropped: the card shows what
 * was done, not what the assistant read on the way. The lists the assistant reads
 * only to find an id (the barbers, the services) are also dropped when it used
 * any other tool in the same answer, even one that failed.
 */
const ID_LOOKUPS = new Set(["list_services_and_barbers", "list_services", "list_staff"]);

export function collectWidgets(results: { toolName?: unknown; output?: unknown }[], money: Money = defaultMoney): Widget[] {
  let all: Widget[] = [];
  const onlyLookups = results.every((r) => typeof r?.toolName !== "string" || ID_LOOKUPS.has(r.toolName));
  for (const r of results) {
    if (typeof r?.toolName !== "string") continue;
    if (!onlyLookups && ID_LOOKUPS.has(r.toolName)) continue;
    let made: Widget[] = [];
    try { made = widgetsFor(r.toolName, r.output, money); } catch { made = []; }
    all.push(...made.filter((w) => !isEmpty(w)));
  }
  const lastDone = all.map((w) => w.kind).lastIndexOf("done");
  if (lastDone >= 0) all = all.filter((w, i) => w.kind === "done" || i > lastDone);

  const newest = new Map<string, Widget>();
  // Every action keeps its own card, even two of the same kind.
  all.forEach((w, i) => { const k = w.kind === "done" ? `done:${i}` : keyOf(w); newest.delete(k); newest.set(k, w); });
  let out = [...newest.values()].slice(-MAX_WIDGETS);
  while (out.length > 0 && JSON.stringify(out).length > MAX_WIDGET_JSON) out = out.slice(1);
  return out;
}

/** Read saved widgets. Bad or missing data gives none. */
export function parseWidgets(raw: string | null | undefined): Widget[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    return Array.isArray(data) ? (data.filter((w) => isRec(w) && typeof w.kind === "string") as Widget[]) : [];
  } catch { return []; }
}
