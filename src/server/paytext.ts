import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import { sign } from "./agent.js";
import { addMessage } from "./chatstore.js";
import { get } from "./db.js";
import { createPayLink } from "./paylinks.js";
import { MAX_PAYMENT } from "./payments.js";
import { money } from "./prepay.js";
import { publicBaseUrl } from "./public.js";
import { getSettings } from "./settings.js";
import { isOptedOut, smsThreadForPhone } from "./sms.js";
import { getSmsProvider, toE164 } from "./smsprovider.js";

/**
 * Text a pay link to the client of a booking.
 *
 * The link is the same Stripe page the QR code opens. The text goes out from
 * the shop's number, in the client's own chat, signed like every other text.
 *
 * The route is under /api/appointments, so it runs inside the write queue
 * (see index.ts) and must not take the lock again.
 */

export type PayTextResult =
  | { ok: true; sent_to: string; url: string; session_id: string; amount: number; tip: number; expires_at: string }
  | { ok: false; status: 400 | 404 | 502; error: string };

export async function textPayLink(
  appointmentId: number,
  input: { amount?: number; tip?: number; complete?: boolean },
  baseUrl: string,
): Promise<PayTextResult> {
  const booking = await get<{ name: string | null; phone: string | null }>(
    "SELECT c.name AS name, c.phone AS phone FROM appointments a LEFT JOIN clients c ON c.id = a.client_id WHERE a.id = ?",
    [appointmentId],
  );
  if (!booking) return { ok: false, status: 404, error: "We could not find that booking." };
  const name = booking.name || "This client";

  // Check that a text can go out before a pay page is made.
  const phone = toE164(booking.phone ?? "");
  if (!phone) return { ok: false, status: 400, error: `${name} has no mobile number we can text.` };
  if (!getSmsProvider()) return { ok: false, status: 400, error: "Texts are not set up for this shop. Nothing was sent." };
  if (await isOptedOut(phone)) return { ok: false, status: 400, error: `${name} opted out of texts. Nothing was sent.` };
  const thread = await smsThreadForPhone(phone);
  if (!thread) return { ok: false, status: 400, error: `${name} has no mobile number we can text.` };

  const made = await createPayLink(appointmentId, input, baseUrl);
  if (!made.ok) return made;

  const text = `Here is your link to pay ${money(made.amount + made.tip)}: ${made.url}`;
  const sent = await addMessage(thread.id, "agent", sign(text, await getSettings()));
  if (sent.delivery_status !== "sent") {
    const why = (sent.delivery_status ?? "failed").replace(/^failed: /, "");
    return { ok: false, status: 502, error: `The text to ${name} was not sent (${why}).` };
  }
  return { ok: true, sent_to: name, url: made.url, session_id: made.session_id, amount: made.amount, tip: made.tip, expires_at: made.expires_at };
}

const ErrorSchema = z.object({ error: z.string() });
const json = <T extends z.ZodTypeAny>(description: string, schema: T) => ({ description, content: { "application/json": { schema } } });

const payTextRoute = createRoute({
  method: "post", path: "/api/appointments/{id}/pay-link/text", tags: ["Payments"], summary: "Text a pay link to the client",
  request: {
    params: z.object({ id: z.string().regex(/^\d{1,9}$/) }),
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
  responses: {
    201: json("Sent", z.record(z.string(), z.any())), 400: json("Refused", ErrorSchema),
    404: json("Not found", ErrorSchema), 502: json("Stripe or the text failed", ErrorSchema),
  },
});

export function registerPayTextRoutes(app: OpenAPIHono): void {
  app.openapi(payTextRoute, async (c) => {
    const id = Number(c.req.valid("param").id);
    const sent = await textPayLink(id, c.req.valid("json"), publicBaseUrl(c.req.url));
    if (!sent.ok) return c.json({ error: sent.error }, sent.status);
    const { ok: _ok, ...result } = sent;
    return c.json(result, 201);
  });
}
