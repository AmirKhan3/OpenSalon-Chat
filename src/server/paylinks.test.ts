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
const { setStripeClient, signWebhook } = await import("./stripe.js");

after(() => { setStripeClient(); return db.closeDB(); });

// Monday 2 March 2026, 10:00 in New York.
const NOW = "2026-03-02T15:00:00Z";
const TODAY = "2026-03-02";
const TUE = "2026-03-03";
let now = new Date(NOW);

/** A fake Stripe. It records what the app asked for. */
const fake = {
  sessions: [] as { id: string; url: string; amountCents: number; kind?: string; successUrl: string }[],
  expired: [] as string[],
  failCheckout: false,
};

function useFakeStripe() {
  setStripeClient({
    async createCheckoutSession(input) {
      if (fake.failCheckout) throw new Error("Stripe is down");
      const id = `cs_test_${fake.sessions.length + 1}`;
      const session = { id, url: `https://stripe.test/pay/${id}`, amountCents: input.amountCents, kind: input.kind, successUrl: input.successUrl };
      fake.sessions.push(session);
      return { id, url: session.url };
    },
    async expireCheckoutSession(id) { fake.expired.push(id); },
    async refund() { return { id: "re_test_1" }; },
  });
}

beforeEach(async () => {
  delete process.env.STAFF_PASSWORD;
  now = new Date(NOW);
  setShopClock(() => now);
  fake.sessions = []; fake.expired = []; fake.failCheckout = false;
  useFakeStripe();
  await db.resetDB("pglite:memory");
  await db.exec(`
    INSERT INTO staff (name, title, color) VALUES ('Marcus', 'Owner', '#111111');
    INSERT INTO services (name, duration, price, category) VALUES ('Haircut', 30, 35, 'Cuts');
  `);
});

async function call(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method, headers: { "content-type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() as any };
}

/** A $35 booking with no pre-pay. Returns its id. `date` moves it to another day. */
async function booking(time = "10:00", date = TUE): Promise<number> {
  const made = await call("POST", "/api/public/bookings", { name: "Sam Lee", phone: "(555) 555-0199", date: TUE, time, service_ids: [1] });
  assert.equal(made.status, 201);
  const row = await db.get<{ id: number }>("SELECT id FROM appointments ORDER BY id DESC LIMIT 1");
  if (date !== TUE) await db.run("UPDATE appointments SET scheduled_date = ? WHERE id = ?", [date, row!.id]);
  return row!.id;
}

const payments = async (id: number) => (await call("GET", `/api/appointments/${id}/payments`)).body;
const statusOf = async (id: number) => (await db.get<{ status: string }>("SELECT status FROM appointments WHERE id = ?", [id]))!.status;
const notes = async () => (await db.query<{ content: string }>("SELECT content FROM appointment_notes ORDER BY id")).map((n) => n.content).join("\n");
const link = (id: number, body: object = {}) => call("POST", `/api/appointments/${id}/pay-link`, body);

async function webhook(type: string, object: object) {
  const payload = JSON.stringify({ id: "evt_test", type, data: { object } });
  const signature = signWebhook(payload, "whsec_test_only", Math.floor(now.getTime() / 1000));
  const res = await app.request("/api/stripe/webhook", { method: "POST", headers: { "content-type": "application/json", "stripe-signature": signature }, body: payload });
  return res.status;
}
const paid = (sessionId = "cs_test_1", intent = "pi_qr_1") =>
  webhook("checkout.session.completed", { id: sessionId, payment_status: "paid", payment_intent: intent });
/** A card charge as Stripe sends it for a payment taken in the Stripe app. */
const charge = (patch: object = {}) => ({
  id: "ch_app_1", payment_intent: "pi_app_1", paid: true, status: "succeeded", amount: 3500, currency: "usd",
  created: Math.floor(now.getTime() / 1000), payment_method_details: { card_present: { last4: "4242" } }, metadata: {}, ...patch,
});
const unmatched = async () => (await call("GET", "/api/stripe/payments/unmatched")).body.payments as { id: number; amount: number; card_last4: string }[];

// ── QR code to pay ─────────────────────────────────────────────────

test("QR code: the link is for what is still due, and goes back to the client's booking page", async () => {
  const id = await booking();
  const made = await link(id);
  assert.equal(made.status, 201);
  assert.equal(made.body.url, "https://stripe.test/pay/cs_test_1");
  assert.equal(made.body.session_id, "cs_test_1");
  assert.equal(made.body.amount, 35);
  assert.equal(made.body.tip, 0);
  assert.equal(fake.sessions[0].amountCents, 3500);
  assert.equal(fake.sessions[0].kind, "pay_link");
  assert.match(fake.sessions[0].successUrl, /^https:\/\/shop\.example\/book\/manage\/[^/]+\?thanks=1$/);
  // Nothing is paid until Stripe says so.
  assert.equal((await payments(id)).due, 35);
});

test("QR code: the amount and the tip are charged together", async () => {
  const id = await booking();
  const made = await link(id, { amount: 20, tip: 5 });
  assert.equal(made.status, 201);
  assert.equal(fake.sessions[0].amountCents, 2500);
});

test("QR code: refused without Stripe, for a cancelled booking, above what is due, and below 50 cents", async () => {
  const id = await booking();
  const over = await link(id, { amount: 40 });
  assert.equal(over.status, 400);
  assert.match(over.body.error, /Only \$35\.00 is still due/);
  const small = await link(id, { amount: 0.25 });
  assert.equal(small.status, 400);
  assert.match(small.body.error, /at least \$0\.50/);
  assert.equal((await link(999)).status, 404);

  await db.run("UPDATE appointments SET status = 'cancelled' WHERE id = ?", [id]);
  const gone = await link(id);
  assert.equal(gone.status, 400);
  assert.match(gone.body.error, /cancelled/);

  setStripeClient();
  const none = await link(id);
  assert.equal(none.status, 400);
  assert.match(none.body.error, /Connect Stripe first/);
  assert.equal(fake.sessions.length, 0);
});

test("QR code: the same code is shown again, and a new amount stops the old code", async () => {
  const id = await booking();
  const first = await link(id);
  const again = await link(id);
  assert.equal(again.body.session_id, first.body.session_id);
  assert.equal(fake.sessions.length, 1);

  const other = await link(id, { amount: 20 });
  assert.equal(other.body.session_id, "cs_test_2");
  assert.deepEqual(fake.expired, ["cs_test_1"]);

  // With under five minutes left, a fresh code is made.
  now = new Date(now.getTime() + 27 * 60_000);
  const late = await link(id, { amount: 20 });
  assert.equal(late.body.session_id, "cs_test_3");
});

test("QR code: when Stripe fails, the barber gets a plain message", async () => {
  const id = await booking();
  fake.failCheckout = true;
  const made = await link(id);
  assert.equal(made.status, 502);
  assert.match(made.body.error, /Stripe did not answer/);
});

test("QR code paid: the payment is on the booking once, even when Stripe tells us twice", async () => {
  const id = await booking();
  await link(id, { amount: 35, tip: 5 });
  assert.equal(await paid(), 200);
  assert.equal(await paid(), 200);
  const view = await payments(id);
  assert.equal(view.payments.length, 1);
  assert.equal(view.payments[0].method, "card_online");
  assert.equal(view.payments[0].stripe_ref, "cs_test_1");
  assert.equal(view.payments[0].amount, 35);
  assert.equal(view.payments[0].tip, 5);
  assert.equal(view.due, 0);
  assert.equal(await statusOf(id), "confirmed");
  assert.match(await notes(), /\$40\.00 was paid by QR code\./);
});

test("QR code paid with 'complete': the visit is completed", async () => {
  const id = await booking();
  await link(id, { complete: true });
  await paid();
  assert.equal(await statusOf(id), "completed");
});

test("QR code not paid: an expired page leaves the booking as it was, and a new code works", async () => {
  const id = await booking();
  await link(id);
  assert.equal(await webhook("checkout.session.expired", { id: "cs_test_1" }), 200);
  assert.equal((await payments(id)).due, 35);
  assert.equal(await statusOf(id), "confirmed");
  assert.equal((await link(id)).body.session_id, "cs_test_2");
});

test("QR code refunded in Stripe: the refund is saved once and the money is due again", async () => {
  const id = await booking();
  await link(id);
  await paid();
  const refund = { id: "ch_qr_1", payment_intent: "pi_qr_1", amount_refunded: 3500 };
  await webhook("charge.refunded", refund);
  await webhook("charge.refunded", refund);
  const view = await payments(id);
  assert.equal(view.payments.length, 2);
  assert.equal(view.due, 35);
  assert.match(await notes(), /\$35\.00 was refunded in Stripe\./);
});

test("QR code: the charge event for the same payment does not count it twice", async () => {
  const id = await booking("10:00", TODAY);
  await link(id);
  // Stripe may send the charge first. With our mark on it, it is skipped.
  await webhook("charge.succeeded", charge({ id: "ch_qr_1", payment_intent: "pi_qr_1", metadata: { appointment_id: String(id) } }));
  await paid();
  // And after the page is paid, the same intent without the mark is skipped too.
  await webhook("charge.succeeded", charge({ id: "ch_qr_1", payment_intent: "pi_qr_1" }));
  assert.equal((await payments(id)).payments.length, 1);
  assert.deepEqual(await unmatched(), []);
});

// ── Payments taken in the Stripe app ───────────────────────────────

test("Stripe app payment: added by itself when one booking today owes exactly that amount", async () => {
  const id = await booking("10:00", TODAY);
  await booking("11:00"); // Tomorrow. It does not count.
  await webhook("charge.succeeded", charge());
  await webhook("charge.succeeded", charge()); // A second copy changes nothing.
  const view = await payments(id);
  assert.equal(view.payments.length, 1);
  assert.equal(view.payments[0].method, "card_in_person");
  assert.equal(view.payments[0].amount, 35);
  assert.equal(view.due, 0);
  assert.match(view.payments[0].note, /Card ending 4242/);
  assert.deepEqual(await unmatched(), []);
});

test("Stripe app payment: it waits for the barber when two bookings fit, or none", async () => {
  const a = await booking("10:00", TODAY);
  const b = await booking("11:00", TODAY);
  await webhook("charge.succeeded", charge());
  await webhook("charge.succeeded", charge({ id: "ch_app_2", payment_intent: "pi_app_2", amount: 1234 }));
  assert.equal((await payments(a)).payments.length, 0);
  assert.equal((await payments(b)).payments.length, 0);
  const waiting = await unmatched();
  assert.equal(waiting.length, 2);
  assert.deepEqual(waiting.map((p) => p.amount).sort(), [12.34, 35]);
  assert.equal(waiting.find((p) => p.amount === 35)!.card_last4, "4242");
});

test("Stripe app payment: unpaid, failed and other-currency charges are left out", async () => {
  await booking("10:00", TODAY);
  await webhook("charge.succeeded", charge({ paid: false }));
  await webhook("charge.succeeded", charge({ status: "failed" }));
  await webhook("charge.succeeded", charge({ currency: "eur" }));
  await webhook("charge.succeeded", charge({ amount: 0 }));
  assert.deepEqual(await unmatched(), []);
});

test("Stripe app payment: the barber adds it to a booking, and what is above the amount due is the tip", async () => {
  const a = await booking("10:00", TODAY);
  await booking("11:00", TODAY);
  await webhook("charge.succeeded", charge({ amount: 4000 }));
  const [waiting] = await unmatched();
  const done = await call("POST", `/api/stripe/payments/${waiting.id}/match`, { appointment_id: a });
  assert.equal(done.status, 200);
  const view = await payments(a);
  assert.equal(view.payments[0].amount, 35);
  assert.equal(view.payments[0].tip, 5);
  assert.equal(view.due, 0);
  assert.deepEqual(await unmatched(), []);
  // It cannot be added a second time.
  assert.equal((await call("POST", `/api/stripe/payments/${waiting.id}/match`, { appointment_id: a })).status, 404);

  // A refund in Stripe then comes off the same booking.
  await webhook("charge.refunded", { id: "ch_app_1", payment_intent: "pi_app_1", amount_refunded: 4000 });
  assert.equal((await payments(a)).due, 35);
});

test("Stripe app payment: not added to a cancelled or paid booking, and 'Not a booking' removes it", async () => {
  const a = await booking("10:00", TODAY);
  const b = await booking("11:00", TODAY);
  await webhook("charge.succeeded", charge());
  const [waiting] = await unmatched();

  await db.run("UPDATE appointments SET status = 'cancelled' WHERE id = ?", [a]);
  const gone = await call("POST", `/api/stripe/payments/${waiting.id}/match`, { appointment_id: a });
  assert.equal(gone.status, 400);
  assert.match(gone.body.error, /cancelled/);

  await call("POST", `/api/appointments/${b}/payments`, { amount: 35, method: "cash" });
  const full = await call("POST", `/api/stripe/payments/${waiting.id}/match`, { appointment_id: b });
  assert.equal(full.status, 400);
  assert.match(full.body.error, /already paid/);
  assert.equal((await call("POST", `/api/stripe/payments/${waiting.id}/match`, { appointment_id: 999 })).status, 404);

  assert.equal((await call("POST", `/api/stripe/payments/${waiting.id}/ignore`)).status, 200);
  assert.deepEqual(await unmatched(), []);
  assert.equal((await call("POST", `/api/stripe/payments/${waiting.id}/ignore`)).status, 404);
});

test("only staff can make a QR code or see Stripe payments", async () => {
  const id = await booking();
  process.env.STAFF_PASSWORD = "test only password";
  try {
    assert.equal((await link(id)).status, 401);
    assert.equal((await call("GET", "/api/stripe/payments/unmatched")).status, 401);
    assert.equal((await call("POST", "/api/stripe/payments/1/match", { appointment_id: id })).status, 401);
    assert.equal((await call("POST", "/api/stripe/payments/1/ignore")).status, 401);
  } finally {
    delete process.env.STAFF_PASSWORD;
  }
  assert.equal(fake.sessions.length, 0);
});

test("a QR code payment on a booking that waits for its pre-pay confirms it, and the hold does not cancel it", async () => {
  await call("PUT", "/api/settings", { prepay_mode: "fixed", prepay_amount: 10 });
  const id = await booking();
  assert.equal(await statusOf(id), "pending");
  const prepaySession = fake.sessions[0].id;

  const made = await link(id);
  assert.equal(made.status, 201);
  assert.equal(await paid(made.body.session_id), 200);

  const row = await db.get<{ status: string; prepay_status: string; hold_expires_at: string | null }>(
    "SELECT status, prepay_status, hold_expires_at FROM appointments WHERE id = ?", [id]);
  assert.deepEqual(row, { status: "confirmed", prepay_status: "void", hold_expires_at: null });
  assert.ok(fake.expired.includes(prepaySession), "the pre-pay page is stopped");

  // Long after the hold would have ended.
  now = new Date(now.getTime() + 3 * 60 * 60_000);
  const { releaseExpiredHolds } = await import("./prepay.js");
  await releaseExpiredHolds();
  assert.equal(await statusOf(id), "confirmed");
  assert.equal((await payments(id)).due, 0);
});

test("a QR code payment that cannot be saved gives Stripe an error, so Stripe sends it again", async () => {
  const id = await booking();
  const made = await link(id);
  // Break the saved code so the payment cannot be recorded.
  await db.run("UPDATE pay_links SET amount = 99999999 WHERE session_id = ?", [made.body.session_id]);
  assert.ok((await paid(made.body.session_id)) >= 500);
  assert.equal((await payments(id)).payments.length, 0);

  await db.run("UPDATE pay_links SET amount = 35 WHERE session_id = ?", [made.body.session_id]);
  assert.equal(await paid(made.body.session_id), 200);
  assert.equal((await payments(id)).payments.length, 1);
});

test("a Stripe app payment is dated by the day the card was charged, in shop time", async () => {
  const id = await booking("10:00", TODAY);
  // Charged Monday 23:30 New York. Stripe tells us a day late.
  const created = Math.floor(new Date("2026-03-03T04:30:00Z").getTime() / 1000);
  now = new Date("2026-03-03T16:00:00Z");
  assert.equal(await webhook("charge.succeeded", charge({ created })), 200);
  const saved = (await payments(id)).payments;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].paid_on, TODAY);
});
