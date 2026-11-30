import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import { get, query, run } from "./db.js";
import { MAX_PAYMENT, amountDue, cents, recordPayment } from "./payments.js";
import { MIN_PREPAY, closePrepayPaidAtShop, holdEnd, money, settlePrepayOnStaffChange } from "./prepay.js";
import { publicBaseUrl } from "./public.js";
import { getSettings } from "./settings.js";
import { shopNow, wallClock } from "./shoptime.js";
import { getStripe, stripeCurrency } from "./stripe.js";

/**
 * Two ways a card payment reaches a booking without typing it in:
 *
 * 1. QR code to pay. The barber shows a QR code. The client scans it and pays on
 *    a Stripe page on their own phone. Stripe tells us, and the booking is paid.
 *
 * 2. Payments taken outside Tolly, for example tap to pay in the Stripe app.
 *    Stripe tells us about each charge. When exactly one booking today still owes
 *    that amount, we add it there. Otherwise it waits for the barber to pick the booking.
 */

/** How long a QR code can be paid. Stripe's shortest is 30 minutes. */
const PAY_LINK_MINUTES = 30;
/** A QR code with less time left than this is replaced, not shown again. */
const REUSE_MARGIN_MS = 5 * 60_000;
/** Refunds of QR code payments carry this mark, so pre-pay refund sums leave them out. */
export const PAY_LINK_REFUND_MARK = "pl:";

function note(appointmentId: number, content: string): Promise<unknown> {
  return run("INSERT INTO appointment_notes (appointment_id, content) VALUES (?, ?)", [appointmentId, content]);
}

// ── QR code to pay ─────────────────────────────────────────────────

interface PayLinkRow {
  id: number; appointment_id: number; session_id: string; url: string; amount: number; tip: number;
  complete: number; payment_intent: string | null; status: string; expires_at: string;
}

export type PayLinkResult =
  | { ok: true; url: string; session_id: string; amount: number; tip: number; expires_at: string }
  | { ok: false; status: 400 | 404 | 502; error: string };

/** Stop the open QR codes of a booking, so an old one cannot be paid. */
async function endOpenLinks(appointmentId: number): Promise<void> {
  const open = await query<{ session_id: string }>(
    "UPDATE pay_links SET status = 'ended' WHERE appointment_id = ? AND status = 'open' RETURNING session_id", [appointmentId]);
  const stripe = getStripe();
  if (!stripe) return;
  // Best effort. If the client still pays an old page, the webhook records the money anyway.
  for (const row of open) await stripe.expireCheckoutSession(row.session_id).catch(() => undefined);
}

/** Make (or show again) the payment page for a booking. */
export async function createPayLink(
  appointmentId: number,
  input: { amount?: number; tip?: number; complete?: boolean },
  baseUrl: string,
): Promise<PayLinkResult> {
  const stripe = getStripe();
  if (!stripe) return { ok: false, status: 400, error: "Connect Stripe first. Then clients can pay by QR code." };
  const apt = await get<{ status: string; identifier: string; public_token: string | null }>(
    "SELECT status, identifier, public_token FROM appointments WHERE id = ?", [appointmentId]);
  if (!apt) return { ok: false, status: 404, error: "We could not find that booking." };
  if (apt.status === "cancelled") return { ok: false, status: 400, error: "This booking is cancelled." };

  const due = await amountDue(appointmentId);
  const amount = cents(input.amount ?? due);
  const tip = cents(input.tip ?? 0);
  if (!Number.isFinite(amount) || !Number.isFinite(tip) || amount < 0 || tip < 0) {
    return { ok: false, status: 400, error: "The amount and the tip cannot be negative." };
  }
  if (amount > due) {
    return {
      ok: false, status: 400,
      error: due > 0 ? `Only ${money(due)} is still due. Put anything extra in the tip.` : "This visit is already paid in full. Put anything extra in the tip.",
    };
  }
  const total = cents(amount + tip);
  if (total < MIN_PREPAY) return { ok: false, status: 400, error: `A card payment must be at least ${money(MIN_PREPAY)}.` };
  if (total > MAX_PAYMENT) return { ok: false, status: 400, error: "That amount is too high." };
  const complete = input.complete ? 1 : 0;

  // The same QR code again, when the barber closes and opens the sheet.
  const soon = new Date(wallClock().getTime() + REUSE_MARGIN_MS).toISOString();
  const same = await get<PayLinkRow>(
    `SELECT * FROM pay_links WHERE appointment_id = ? AND status = 'open' AND amount = ? AND tip = ? AND complete = ? AND expires_at > ?
     ORDER BY id DESC LIMIT 1`,
    [appointmentId, amount, tip, complete, soon]);
  if (same) return { ok: true, url: same.url, session_id: same.session_id, amount, tip, expires_at: same.expires_at };

  await endOpenLinks(appointmentId);
  const settings = await getSettings();
  const expires = holdEnd(PAY_LINK_MINUTES);
  const back = apt.public_token ? `${baseUrl}/book/manage/${apt.public_token}` : `${baseUrl}/book`;
  let made: string | null = null;
  try {
    const session = await stripe.createCheckoutSession({
      appointmentId,
      kind: "pay_link",
      description: `Payment for booking ${apt.identifier} at ${settings.shop_name}`,
      amountCents: Math.round(total * 100),
      expiresAt: Math.floor(expires.getTime() / 1000),
      successUrl: `${back}?thanks=1`,
      cancelUrl: back,
    });
    made = session.id;
    await run(
      "INSERT INTO pay_links (appointment_id, session_id, url, amount, tip, complete, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [appointmentId, session.id, session.url, amount, tip, complete, expires.toISOString()]);
    return { ok: true, url: session.url, session_id: session.id, amount, tip, expires_at: expires.toISOString() };
  } catch (err) {
    console.error("The QR code payment page could not be made:", err instanceof Error ? err.message : err);
    // The page exists but we could not save it. Stop it, so nobody pays a page we do not know.
    if (made) await stripe.expireCheckoutSession(made).catch(() => undefined);
    return { ok: false, status: 502, error: "Stripe did not answer. Try again in a moment." };
  }
}

/**
 * Stripe says a checkout was paid. Returns false when it is not one of our QR codes,
 * so the caller can try pre-pay. Safe to call twice for the same session.
 */
export async function payLinkPaid(sessionId: string, paymentIntent: string | null): Promise<boolean> {
  const link = await get<PayLinkRow>("SELECT * FROM pay_links WHERE session_id = ?", [sessionId]);
  if (!link) return false;
  const apt = await get<{ status: string; prepay_status: string }>(
    "SELECT status, prepay_status FROM appointments WHERE id = ?", [link.appointment_id]);
  const dueBefore = await amountDue(link.appointment_id);
  const amount = Number(link.amount);
  const tip = Number(link.tip);

  // The money was taken, whatever the booking looks like now. Saved once per checkout.
  const saved = await recordPayment({
    appointmentId: link.appointment_id, method: "card_online", amount, tip, note: "Paid by QR code.", stripeRef: sessionId,
  });
  // Throw, so Stripe gets an error and sends the event again later. The money must not be lost.
  if (!saved.ok) throw new Error(`A QR code payment was not saved: ${saved.error}`);
  await run("UPDATE pay_links SET status = 'paid', payment_intent = COALESCE(?, payment_intent) WHERE id = ?", [paymentIntent, link.id]);
  // Stripe may have told us about the charge first. It is this payment, not a second one.
  if (paymentIntent) await run("DELETE FROM stripe_payments WHERE payment_intent = ? AND status = 'unmatched'", [paymentIntent]);
  if (saved.duplicate) return true;

  const paid = money(cents(amount + tip));
  if (apt?.status === "cancelled") {
    await note(link.appointment_id, `${paid} was paid by QR code, but the booking is cancelled. Refund it in Stripe if it was a mistake.`);
    return true;
  }
  if (amount > dueBefore) {
    await note(link.appointment_id, `${paid} was paid by QR code. That is more than was still due. Refund the extra in Stripe.`);
  } else {
    await note(link.appointment_id, `${paid} was paid by QR code.`);
  }
  if (!apt) return true;
  await closePrepayPaidAtShop(link.appointment_id);
  // A booking still waiting for its pre-pay was just paid in the shop. Confirm it and stop the hold,
  // or the hold would run out and cancel a booking that has money on it.
  const waiting = apt.status === "pending" && apt.prepay_status === "due";
  const next = link.complete ? "completed" : waiting ? "confirmed" : apt.status;
  if (next !== apt.status) {
    await run("UPDATE appointments SET status = ?, updated_at = utc_now() WHERE id = ?", [next, link.appointment_id]);
    await settlePrepayOnStaffChange(link.appointment_id, apt.status, next);
  }
  return true;
}

/** Stripe says a checkout ended without payment. Returns false when it is not one of our QR codes. */
export async function payLinkEnded(sessionId: string): Promise<boolean> {
  const rows = await query<{ id: number }>(
    "UPDATE pay_links SET status = CASE WHEN status = 'open' THEN 'ended' ELSE status END WHERE session_id = ? RETURNING id", [sessionId]);
  return rows.length > 0;
}

// ── Payments taken outside Tolly ───────────────────────────────────

export interface StripeCharge {
  id: string; paymentIntent: string; amountCents: number; currency: string; created: number; last4: string;
  /** Set on charges that came from a Tolly checkout page. */
  fromTolly: boolean;
}

interface StripePaymentRow {
  id: number; payment_intent: string; charge_id: string; amount: number; card_last4: string;
  paid_at: string; paid_on: string; appointment_id: number | null; status: string;
}

/** Read the parts we use from a Stripe charge. Null when it is not a paid card charge we can use. */
export function readCharge(object: any): StripeCharge | null {
  if (!object || typeof object.id !== "string" || typeof object.payment_intent !== "string") return null;
  if (object.paid !== true || object.status !== "succeeded") return null;
  const amountCents = Number(object.amount);
  if (!Number.isInteger(amountCents) || amountCents <= 0) return null;
  const details = object.payment_method_details ?? {};
  const last4 = details.card_present?.last4 ?? details.card?.last4 ?? "";
  const created = Number(object.created);
  return {
    id: object.id,
    paymentIntent: object.payment_intent,
    amountCents,
    currency: String(object.currency ?? "").toLowerCase(),
    created: Number.isFinite(created) && created > 0 ? created : Math.floor(wallClock().getTime() / 1000),
    last4: /^\d{4}$/.test(String(last4)) ? String(last4) : "",
    fromTolly: object.metadata != null && typeof object.metadata === "object" && "appointment_id" in object.metadata,
  };
}

/** The calendar day of a moment, in the shop's time zone. Null when the time zone is not usable. */
function shopDate(at: Date, timezone: string): string | null {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    return null;
  }
}

/** Put a Stripe payment on a booking. What is above the amount still due becomes the tip. */
async function attach(row: StripePaymentRow, appointmentId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const due = await amountDue(appointmentId);
  const total = cents(Number(row.amount));
  const amount = Math.min(total, Math.max(0, due));
  const saved = await recordPayment({
    appointmentId, method: "card_in_person", amount, tip: cents(total - amount),
    note: row.card_last4 ? `Card ending ${row.card_last4}, from Stripe.` : "Card, from Stripe.",
    paidOn: row.paid_on, stripeRef: row.payment_intent,
  });
  if (!saved.ok) return saved;
  await run("UPDATE stripe_payments SET status = 'matched', appointment_id = ? WHERE id = ?", [appointmentId, row.id]);
  if (!saved.duplicate) await note(appointmentId, `${money(total)} taken by card in Stripe was added to this booking.`);
  await closePrepayPaidAtShop(appointmentId);
  return { ok: true };
}

/**
 * Stripe says a card was charged. Charges from Tolly's own pages are skipped: the checkout events cover them.
 * Returns what happened, for the logs and the tests.
 */
export async function chargeSucceeded(charge: StripeCharge): Promise<"skipped" | "already" | "matched" | "unmatched"> {
  if (charge.fromTolly || charge.currency !== stripeCurrency()) return "skipped";
  const known = await get<{ id: number }>(
    `SELECT id FROM pay_links WHERE payment_intent = ? UNION ALL SELECT id FROM appointments WHERE stripe_payment_intent = ? LIMIT 1`,
    [charge.paymentIntent, charge.paymentIntent]);
  if (known) return "skipped";

  // The day the card was charged, in shop time. Stripe can send the event late, or again the next day.
  const timezone = (await getSettings()).timezone;
  const today = shopDate(new Date(charge.created * 1000), timezone) ?? shopNow(timezone).date;
  const rows = await query<StripePaymentRow>(
    `INSERT INTO stripe_payments (payment_intent, charge_id, amount, card_last4, paid_at, paid_on)
     VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (payment_intent) DO NOTHING RETURNING *`,
    [charge.paymentIntent, charge.id, charge.amountCents / 100, charge.last4, new Date(charge.created * 1000).toISOString(), today]);
  const row = rows[0];
  if (!row) return "already";

  // Only when there is no doubt: one booking today, not cancelled, that still owes exactly this amount.
  const owing = await query<{ id: number }>(
    `SELECT a.id FROM appointments a
     WHERE a.scheduled_date = ? AND a.status <> 'cancelled'
       AND ROUND(CAST(a.total_price - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.appointment_id = a.id), 0) AS NUMERIC), 2) = ?
     LIMIT 2`,
    [today, cents(charge.amountCents / 100)]);
  if (owing.length !== 1) return "unmatched";
  const done = await attach(row, owing[0].id);
  if (!done.ok) {
    console.error("A Stripe payment was not added to its booking:", done.error);
    return "unmatched";
  }
  return "matched";
}

/** The Stripe payment behind a charge that was refunded: a QR code payment or one taken in the Stripe app. */
export async function refundTarget(paymentIntent: string): Promise<{ appointmentId: number; method: "card_online" | "card_in_person"; mark: string } | null> {
  const link = await get<{ appointment_id: number }>(
    "SELECT appointment_id FROM pay_links WHERE payment_intent = ? AND status = 'paid' ORDER BY id LIMIT 1", [paymentIntent]);
  if (link) return { appointmentId: link.appointment_id, method: "card_online", mark: PAY_LINK_REFUND_MARK };
  const taken = await get<{ appointment_id: number | null }>(
    "SELECT appointment_id FROM stripe_payments WHERE payment_intent = ? AND status = 'matched'", [paymentIntent]);
  if (taken?.appointment_id != null) return { appointmentId: taken.appointment_id, method: "card_in_person", mark: "sp:" };
  return null;
}

/**
 * A QR code payment or a Stripe app payment was refunded in Stripe.
 * `refundedCents` is the total refunded on the charge so far. Only the part we do not have yet is saved.
 */
export async function otherChargeRefunded(chargeId: string, paymentIntent: string, refundedCents: number): Promise<"recorded" | "already" | "unknown"> {
  const target = await refundTarget(paymentIntent);
  if (!target) return "unknown";
  const prefix = `${target.mark}${chargeId}:`;
  const before = await get<{ total: number }>(
    "SELECT COALESCE(SUM(amount + tip), 0) AS total FROM payments WHERE kind = 'refund' AND stripe_ref LIKE ?", [`${prefix}%`]);
  const missing = cents(refundedCents / 100 + Number(before?.total ?? 0));
  if (missing <= 0) return "already";
  // Give back the tip last: the services part first, up to what was paid for services.
  const paid = await get<{ amount: number }>(
    "SELECT COALESCE(SUM(amount), 0) AS amount FROM payments WHERE appointment_id = ?", [target.appointmentId]);
  const amount = Math.min(missing, Math.max(0, cents(Number(paid?.amount ?? 0))));
  const saved = await recordPayment({
    appointmentId: target.appointmentId, kind: "refund", method: target.method, amount, tip: cents(missing - amount),
    note: "Refunded in Stripe.", stripeRef: `${prefix}${Math.round(refundedCents)}`,
  });
  if (!saved.ok) {
    console.error("A Stripe refund was not saved as a payment:", saved.error);
    return "unknown";
  }
  if (saved.duplicate) return "already";
  await note(target.appointmentId, `${money(missing)} was refunded in Stripe.`);
  return "recorded";
}

// ── Routes ─────────────────────────────────────────────────────────

const ErrorSchema = z.object({ error: z.string() });
const IdParam = z.object({ id: z.string().regex(/^\d{1,9}$/) });
const Loose = z.record(z.string(), z.any());
const json = <T extends z.ZodTypeAny>(description: string, schema: T) => ({ description, content: { "application/json": { schema } } });

const payLinkRoute = createRoute({
  method: "post", path: "/api/appointments/{id}/pay-link", tags: ["Payments"], summary: "Make a payment page to show as a QR code",
  request: {
    params: IdParam,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            amount: z.number().min(0).max(MAX_PAYMENT).optional(),
            tip: z.number().min(0).max(MAX_PAYMENT).optional(),
            /** Also mark the visit as completed when the money arrives. */
            complete: z.boolean().optional(),
          }),
        },
      },
    },
  },
  responses: { 201: json("The page", Loose), 400: json("Refused", ErrorSchema), 404: json("Not found", ErrorSchema), 502: json("Stripe failed", ErrorSchema) },
});

const unmatchedRoute = createRoute({
  method: "get", path: "/api/stripe/payments/unmatched", tags: ["Payments"], summary: "Card payments from Stripe that are not on a booking yet",
  responses: { 200: json("Payments", Loose) },
});

const matchRoute = createRoute({
  method: "post", path: "/api/stripe/payments/{id}/match", tags: ["Payments"], summary: "Put a Stripe payment on a booking",
  request: { params: IdParam, body: { content: { "application/json": { schema: z.object({ appointment_id: z.number().int().positive() }) } } } },
  responses: { 200: json("Done", Loose), 400: json("Refused", ErrorSchema), 404: json("Not found", ErrorSchema) },
});

const ignoreRoute = createRoute({
  method: "post", path: "/api/stripe/payments/{id}/ignore", tags: ["Payments"], summary: "This Stripe payment is not for a booking",
  request: { params: IdParam },
  responses: { 200: json("Done", Loose), 404: json("Not found", ErrorSchema) },
});

const NO_PAYMENT = "We could not find that payment. It may already be on a booking.";

export function registerPayLinkRoutes(app: OpenAPIHono): void {
  // Runs inside the write queue (see index.ts).
  app.openapi(payLinkRoute, async (c) => {
    const id = Number(c.req.valid("param").id);
    const made = await createPayLink(id, c.req.valid("json"), publicBaseUrl(c.req.url));
    if (!made.ok) return c.json({ error: made.error }, made.status);
    const { ok: _ok, ...link } = made;
    return c.json(link, 201);
  });

  app.openapi(unmatchedRoute, async (c) => {
    const payments = await query<StripePaymentRow>(
      "SELECT id, amount, card_last4, paid_at, paid_on FROM stripe_payments WHERE status = 'unmatched' ORDER BY id DESC LIMIT 20");
    return c.json({ payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })) }, 200);
  });

  app.openapi(matchRoute, async (c) => {
    const id = Number(c.req.valid("param").id);
    const appointmentId = c.req.valid("json").appointment_id;
    const row = await get<StripePaymentRow>("SELECT * FROM stripe_payments WHERE id = ? AND status = 'unmatched'", [id]);
    if (!row) return c.json({ error: NO_PAYMENT }, 404);
    const apt = await get<{ status: string }>("SELECT status FROM appointments WHERE id = ?", [appointmentId]);
    if (!apt) return c.json({ error: "We could not find that booking." }, 404);
    if (apt.status === "cancelled") return c.json({ error: "This booking is cancelled." }, 400);
    if ((await amountDue(appointmentId)) <= 0) return c.json({ error: "This booking is already paid." }, 400);
    const done = await attach(row, appointmentId);
    if (!done.ok) return c.json({ error: done.error }, 400);
    return c.json({ ok: true }, 200);
  });

  app.openapi(ignoreRoute, async (c) => {
    const id = Number(c.req.valid("param").id);
    const rows = await query<{ id: number }>(
      "UPDATE stripe_payments SET status = 'ignored' WHERE id = ? AND status = 'unmatched' RETURNING id", [id]);
    if (rows.length === 0) return c.json({ error: NO_PAYMENT }, 404);
    return c.json({ ok: true }, 200);
  });
}
