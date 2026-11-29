import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";

process.env.SEED_DEMO_DATA = "false";
delete process.env.STAFF_PASSWORD;
delete process.env.STRIPE_SECRET_KEY;
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_only";
process.env.PUBLIC_URL = "https://shop.example";

const db = await import("./db.js");
const { default: app } = await import("./index.js");
const { setShopClock } = await import("./shoptime.js");
const { setStripeClient } = await import("./stripe.js");
const sms = await import("./smsprovider.js");

after(() => { setStripeClient(); sms.setSmsProvider(); setShopClock(); return db.closeDB(); });

// Monday 2 March 2026, 10:00 in New York.
const NOW = "2026-03-02T15:00:00Z";
const TUE = "2026-03-03";
const SAM = "+15555550199";

const sessions: { id: string; amountCents: number }[] = [];
const sent: { to: string; body: string }[] = [];
let fail = "";

beforeEach(async () => {
  delete process.env.STAFF_PASSWORD;
  setShopClock(() => new Date(NOW));
  sessions.length = 0; sent.length = 0; fail = "";
  setStripeClient({
    async createCheckoutSession(input) {
      const id = `cs_test_${sessions.length + 1}`;
      sessions.push({ id, amountCents: input.amountCents });
      return { id, url: `https://stripe.test/pay/${id}` };
    },
    async expireCheckoutSession() { /* nothing to do */ },
    async refund() { return { id: "re_test_1" }; },
  });
  sms.setSmsProvider({
    name: "fake", from: "+15555550000",
    send: async (to, body) => {
      if (fail) return { ok: false, reason: fail };
      sent.push({ to, body });
      return { ok: true, id: `out-${sent.length}` };
    },
  });
  await db.resetDB("pglite:memory");
  await db.exec(`
    INSERT INTO staff (name, title, color) VALUES ('Marcus', 'Owner', '#111111');
    INSERT INTO services (name, duration, price, category) VALUES ('Haircut', 30, 35, 'Cuts'), ('Beard Trim', 15, 15, 'Beard');
    INSERT INTO products (name, price, stock) VALUES ('Pomade', 18, 2), ('Comb', 6, 0);
  `);
});

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() as any };
}

/** A $35 booking for Sam. Returns its id. */
async function booking(time = "10:00"): Promise<number> {
  const made = await call("POST", "/api/public/bookings", { name: "Sam Lee", phone: "(555) 555-0199", date: TUE, time, service_ids: [1] });
  assert.equal(made.status, 201);
  // The booking itself sends a text. Only texts after it count here.
  sent.length = 0;
  return (await db.get<{ id: number }>("SELECT id FROM appointments ORDER BY id DESC LIMIT 1"))!.id;
}
const due = async (id: number) => (await call("GET", `/api/appointments/${id}/payments`)).body.due;
const stock = async (id: number) => (await db.get<{ stock: number }>("SELECT stock FROM products WHERE id = ?", [id]))!.stock;
const add = (id: number, body: object) => call("POST", `/api/appointments/${id}/extras`, body);

// ── Add to a visit ─────────────────────────────────────────────────

test("a service added at the chair raises the price of the visit", async () => {
  const id = await booking();
  const res = await add(id, { kind: "service", ref_id: 2 });
  assert.equal(res.status, 201);
  assert.equal(res.body.total_price, 50);
  assert.equal(res.body.extras.length, 1);
  assert.equal(res.body.extras[0].name, "Beard Trim");
  assert.equal(res.body.extras[0].price, 15);
  assert.equal(await due(id), 50);
});

test("a product takes one from the shelf, and gives it back when removed", async () => {
  const id = await booking();
  const res = await add(id, { kind: "product", ref_id: 1 });
  assert.equal(res.body.total_price, 53);
  assert.equal(await stock(1), 1);

  const gone = await call("DELETE", `/api/appointments/${id}/extras/${res.body.extras[0].id}`);
  assert.equal(gone.status, 200);
  assert.equal(gone.body.total_price, 35);
  assert.equal(gone.body.extras.length, 0);
  assert.equal(await stock(1), 2);
});

test("a product with none on the shelf can still be sold, and the count stays at zero", async () => {
  const id = await booking();
  const res = await add(id, { kind: "product", ref_id: 2 });
  assert.equal(res.status, 201);
  assert.equal(await stock(2), 0);
  await call("DELETE", `/api/appointments/${id}/extras/${res.body.extras[0].id}`);
  assert.equal(await stock(2), 0);
});

test("the price can be changed at the chair, and 'other' needs a name and a price", async () => {
  const id = await booking();
  assert.equal((await add(id, { kind: "service", ref_id: 2, price: 10 })).body.total_price, 45);
  assert.equal((await add(id, { kind: "other", name: "Late fee", price: 5.5 })).body.total_price, 50.5);
  assert.match((await add(id, { kind: "other", price: 5 })).body.error, /name/);
  assert.match((await add(id, { kind: "other", name: "Wax" })).body.error, /price/);
  assert.equal((await add(id, { kind: "service", ref_id: 99 })).status, 404);
  assert.equal((await add(999, { kind: "other", name: "Wax", price: 5 })).status, 404);
  assert.equal((await call("GET", `/api/appointments/${id}/extras`)).body.extras.length, 2);
});

test("nothing is added to a cancelled booking", async () => {
  const id = await booking();
  await db.run("UPDATE appointments SET status = 'cancelled' WHERE id = ?", [id]);
  const res = await add(id, { kind: "service", ref_id: 2 });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /cancelled/);
});

test("an item that is already paid for cannot be removed", async () => {
  const id = await booking();
  const res = await add(id, { kind: "service", ref_id: 2 });
  const paid = await call("POST", `/api/appointments/${id}/payments`, { amount: 50, tip: 0, method: "cash", complete: false });
  assert.equal(paid.status, 201);
  const gone = await call("DELETE", `/api/appointments/${id}/extras/${res.body.extras[0].id}`);
  assert.equal(gone.status, 400);
  assert.match(gone.body.error, /already paid/);
  assert.equal((await call("GET", `/api/appointments/${id}/extras`)).body.total_price, 50);
  // An item of another booking is not found here.
  const other = await booking("14:00");
  assert.equal((await call("DELETE", `/api/appointments/${other}/extras/${res.body.extras[0].id}`)).status, 404);
});

// ── Text a pay link ────────────────────────────────────────────────

test("text a pay link: the client gets a signed text with the Stripe page", async () => {
  const id = await booking();
  await add(id, { kind: "product", ref_id: 1 });
  const res = await call("POST", `/api/appointments/${id}/pay-link/text`, { tip: 7 });
  assert.equal(res.status, 201);
  assert.equal(res.body.sent_to, "Sam Lee");
  assert.equal(res.body.amount, 53);
  assert.equal(sessions[0].amountCents, 6000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, SAM);
  assert.match(sent[0].body, /^Here is your link to pay \$60\.00: https:\/\/stripe\.test\/pay\/cs_test_1\n- /);
  // Nothing is paid until Stripe says so.
  assert.equal(await due(id), 53);
});

test("text a pay link: no text goes out when it cannot, and no pay page is made first", async () => {
  const id = await booking();
  await db.run("UPDATE chat_threads SET opted_out = 1");
  let res = await call("POST", `/api/appointments/${id}/pay-link/text`, {});
  assert.equal(res.status, 400);
  assert.match(res.body.error, /opted out/);
  await db.run("UPDATE chat_threads SET opted_out = 0");

  sms.setSmsProvider(null);
  res = await call("POST", `/api/appointments/${id}/pay-link/text`, {});
  assert.match(res.body.error, /not set up/);
  assert.equal(sessions.length, 0);
  assert.equal(sent.length, 0);

  assert.equal((await call("POST", "/api/appointments/999/pay-link/text", {})).status, 404);
});

test("text a pay link: a text the carrier refused is an error", async () => {
  const id = await booking();
  fail = "carrier said no";
  const res = await call("POST", `/api/appointments/${id}/pay-link/text`, {});
  assert.equal(res.status, 502);
  assert.match(res.body.error, /was not sent \(carrier said no\)/);
});

test("text a pay link: Stripe must be connected", async () => {
  const id = await booking();
  setStripeClient(null);
  const res = await call("POST", `/api/appointments/${id}/pay-link/text`, {});
  assert.equal(res.status, 400);
  assert.equal(sent.length, 0);
});

test("a refused product stays on the shelf", async () => {
  const id = await booking("14:00");
  const before = await stock(1);
  const res = await add(id, { kind: "product", ref_id: 1, price: 99999999 });
  assert.equal(res.status, 400);
  assert.equal(await stock(1), before);
  assert.equal(await due(id), 35);
});

test("a service that is turned off cannot be added", async () => {
  const id = await booking("15:00");
  await db.run("UPDATE services SET active = 0 WHERE id = ?", [2]);
  try {
    const res = await add(id, { kind: "service", ref_id: 2 });
    assert.equal(res.status, 400);
    assert.equal(await due(id), 35);
  } finally {
    await db.run("UPDATE services SET active = 1 WHERE id = ?", [2]);
  }
});
