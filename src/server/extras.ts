import { createRoute, z, type OpenAPIHono } from "@hono/zod-openapi";
import { get, query, run } from "./db.js";
import { MAX_PAYMENT, cents } from "./payments.js";
import { money } from "./prepay.js";

/**
 * Things added to a visit at the chair: one more service, a product, or
 * anything else with a name and a price. Each one raises the price of the visit.
 *
 * The routes are under /api/appointments, so they run inside the write queue
 * (see index.ts) and must not take the lock again.
 */

export interface ExtraRow {
  id: number; appointment_id: number; kind: "service" | "product" | "other";
  ref_id: number | null; name: string; price: number; took_stock: number; created_at: string;
}

const NOT_FOUND = "We could not find that booking.";

type Result<T> = ({ ok: true } & T) | { ok: false; status: 400 | 404; error: string };

export async function extrasFor(appointmentId: number): Promise<ExtraRow[]> {
  const rows = await query<ExtraRow>("SELECT * FROM appointment_extras WHERE appointment_id = ? ORDER BY id", [appointmentId]);
  return rows.map((row) => ({ ...row, price: Number(row.price) }));
}

async function view(appointmentId: number) {
  const row = await get<{ total_price: number }>("SELECT total_price FROM appointments WHERE id = ?", [appointmentId]);
  return { extras: await extrasFor(appointmentId), total_price: cents(Number(row?.total_price ?? 0)) };
}

export async function addExtra(
  appointmentId: number,
  input: { kind: "service" | "product" | "other"; ref_id?: number; name?: string; price?: number },
): Promise<Result<{ extra: ExtraRow }>> {
  const booking = await get<{ status: string; total_price: number }>("SELECT status, total_price FROM appointments WHERE id = ?", [appointmentId]);
  if (!booking) return { ok: false, status: 404, error: NOT_FOUND };
  if (booking.status === "cancelled") return { ok: false, status: 400, error: "This booking is cancelled. Nothing was added." };

  let name = (input.name ?? "").trim().slice(0, 120);
  let price = input.price;
  let tookStock = 0;
  let refId: number | null = null;

  if (input.kind === "other") {
    if (!name) return { ok: false, status: 400, error: "Give it a name." };
    if (price === undefined) return { ok: false, status: 400, error: "Enter a price." };
  } else {
    const table = input.kind === "service" ? "services" : "products";
    const found = input.ref_id
      ? await get<{ id: number; name: string; price: number; stock?: number; active?: number | boolean }>(`SELECT * FROM ${table} WHERE id = ?`, [input.ref_id])
      : undefined;
    if (!found) return { ok: false, status: 404, error: input.kind === "service" ? "We could not find that service." : "We could not find that product." };
    refId = found.id;
    name = found.name;
    // The price can be changed at the chair. Without one, the list price counts.
    if (price === undefined) price = Number(found.price);
    if (input.kind === "service" && Number(found.active ?? 1) === 0) {
      return { ok: false, status: 400, error: "That service is turned off. Nothing was added." };
    }
    if (input.kind === "product" && Number(found.stock ?? 0) > 0) tookStock = 1;
  }

  price = cents(price);
  if (!Number.isFinite(price) || price < 0) return { ok: false, status: 400, error: "The price cannot be below zero." };
  const total = cents(Number(booking.total_price) + price);
  if (total > MAX_PAYMENT) return { ok: false, status: 400, error: `The price of a visit cannot be above ${money(MAX_PAYMENT)}.` };

  // Take one from the shelf only now, when nothing can refuse the item any more.
  if (tookStock && refId) await run("UPDATE products SET stock = stock - 1, updated_at = utc_now() WHERE id = ? AND stock > 0", [refId]);
  const rows = await query<ExtraRow>(
    "INSERT INTO appointment_extras (appointment_id, kind, ref_id, name, price, took_stock) VALUES (?, ?, ?, ?, ?, ?) RETURNING *",
    [appointmentId, input.kind, refId, name, price, tookStock],
  );
  await run("UPDATE appointments SET total_price = ?, updated_at = utc_now() WHERE id = ?", [total, appointmentId]);
  return { ok: true, extra: { ...rows[0], price: Number(rows[0].price) } };
}

export async function removeExtra(appointmentId: number, extraId: number): Promise<Result<object>> {
  const extra = await get<ExtraRow>("SELECT * FROM appointment_extras WHERE id = ? AND appointment_id = ?", [extraId, appointmentId]);
  if (!extra) return { ok: false, status: 404, error: "We could not find that item." };
  const booking = await get<{ total_price: number; paid: number }>(
    `SELECT a.total_price, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.appointment_id = a.id), 0) AS paid
     FROM appointments a WHERE a.id = ?`, [appointmentId]);
  if (!booking) return { ok: false, status: 404, error: NOT_FOUND };

  const total = Math.max(0, cents(Number(booking.total_price) - Number(extra.price)));
  const paid = cents(Number(booking.paid));
  if (total < paid) {
    return { ok: false, status: 400, error: `${money(paid)} is already paid for this visit. Refund the payment first, then remove ${extra.name}.` };
  }

  await run("DELETE FROM appointment_extras WHERE id = ?", [extraId]);
  await run("UPDATE appointments SET total_price = ?, updated_at = utc_now() WHERE id = ?", [total, appointmentId]);
  if (extra.kind === "product" && extra.ref_id && Number(extra.took_stock) === 1) {
    await run("UPDATE products SET stock = stock + 1, updated_at = utc_now() WHERE id = ?", [extra.ref_id]);
  }
  return { ok: true };
}

// ── Routes ─────────────────────────────────────────────────────────

const ErrorSchema = z.object({ error: z.string() });
const IdParam = z.object({ id: z.string().regex(/^\d{1,9}$/) });
const Loose = z.record(z.string(), z.any());
const json = <T extends z.ZodTypeAny>(description: string, schema: T) => ({ description, content: { "application/json": { schema } } });

const listRoute = createRoute({
  method: "get", path: "/api/appointments/{id}/extras", tags: ["Payments"], summary: "What was added to a visit",
  request: { params: IdParam },
  responses: { 200: json("Extras", Loose), 404: json("Not found", ErrorSchema) },
});

const addRoute = createRoute({
  method: "post", path: "/api/appointments/{id}/extras", tags: ["Payments"], summary: "Add a service, a product or something else to a visit",
  request: {
    params: IdParam,
    body: {
      content: {
        "application/json": {
          schema: z.object({
            kind: z.enum(["service", "product", "other"]),
            ref_id: z.number().int().positive().optional(),
            name: z.string().max(120).optional(),
            price: z.number().min(0).max(MAX_PAYMENT).optional(),
          }),
        },
      },
    },
  },
  responses: { 201: json("Added", Loose), 400: json("Refused", ErrorSchema), 404: json("Not found", ErrorSchema) },
});

const removeRoute = createRoute({
  method: "delete", path: "/api/appointments/{id}/extras/{extraId}", tags: ["Payments"], summary: "Take an added item off a visit",
  request: { params: IdParam.extend({ extraId: z.string().regex(/^\d{1,9}$/) }) },
  responses: { 200: json("Removed", Loose), 400: json("Refused", ErrorSchema), 404: json("Not found", ErrorSchema) },
});

export function registerExtraRoutes(app: OpenAPIHono): void {
  app.openapi(listRoute, async (c) => {
    const id = Number(c.req.valid("param").id);
    if (!(await get("SELECT id FROM appointments WHERE id = ?", [id]))) return c.json({ error: NOT_FOUND }, 404);
    return c.json(await view(id), 200);
  });

  app.openapi(addRoute, async (c) => {
    const id = Number(c.req.valid("param").id);
    const added = await addExtra(id, c.req.valid("json"));
    if (!added.ok) return c.json({ error: added.error }, added.status);
    return c.json(await view(id), 201);
  });

  app.openapi(removeRoute, async (c) => {
    const { id, extraId } = c.req.valid("param");
    const removed = await removeExtra(Number(id), Number(extraId));
    if (!removed.ok) return c.json({ error: removed.error }, removed.status);
    return c.json(await view(Number(id)), 200);
  });
}
