import { useEffect, useState } from "preact/hooks";
import { TrashIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { useApp } from "../context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmSheet } from "./confirm-sheet";
import { LinesSkeleton } from "./skeletons";
import { tipFor } from "@/lib/next-up";
import { PayButtons, type PayAmounts } from "./pay-buttons";
import { StripePaymentPrompt, type StripePayment } from "./pay-qr";
import { VisitExtras } from "./visit-extras";

interface Payment {
  id: number; kind: "payment" | "refund"; method: string; method_name: string;
  amount: number; tip: number; note: string; paid_on: string; stripe_ref: string | null;
}
interface PaymentView { payments: Payment[]; total_price: number; paid: number; tips: number; due: number }

const METHODS = [
  { value: "card_in_person", label: "Card / tap to pay" },
  { value: "cash", label: "Cash" },
  { value: "other", label: "Other" },
];

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`;
/** Tip buttons, in percent of the price. Zero clears the tip. */
const TIPS = [15, 20, 25, 0];
const selectClass = "flex h-11 w-full rounded-xl border border-input bg-card px-3 text-base md:h-9 md:text-sm";

/** What was paid for one visit, what is still due, and a form to record a payment. */
export function AppointmentPayments({ appointmentId, status, totalPrice }: { appointmentId: number; status: string; totalPrice: number }) {
  const { selectAppointment, setError } = useApp();
  const [view, setView] = useState<PaymentView | null>(null);
  const [amount, setAmount] = useState("");
  const [tip, setTip] = useState("");
  const [method, setMethod] = useState("card_in_person");
  const [complete, setComplete] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<Payment | null>(null);
  // Kept apart from `removing`, so the question stays the same while the sheet slides away.
  const [asking, setAsking] = useState(false);
  // Card payments taken in the Stripe app that are not on a booking yet.
  const [taken, setTaken] = useState<StripePayment[]>([]);
  const [matching, setMatching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);

  const show = (next: PaymentView) => {
    setView(next);
    // The amount starts at what is still due.
    setAmount(next.due > 0 ? next.due.toFixed(2) : "");
    setTip("");
  };

  // The price can change when the booking changes, so load again then.
  useEffect(() => {
    let live = true;
    setFailed(false);
    api<PaymentView>("GET", `/api/appointments/${appointmentId}/payments`)
      .then((res) => { if (live) show(res); })
      .catch((err) => {
        setError((err as Error).message);
        if (live) setFailed(true);
      });
    return () => { live = false; };
  }, [appointmentId, totalPrice, tries]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    api<{ payments: StripePayment[] }>("GET", "/api/stripe/payments/unmatched")
      .then((res) => { if (live) setTaken(res.payments); })
      .catch(() => undefined); // The panel works without this list.
    return () => { live = false; };
  }, [appointmentId]);

  const canComplete = status !== "completed" && status !== "cancelled";

  const reload = async () => {
    show(await api<PaymentView>("GET", `/api/appointments/${appointmentId}/payments`));
  };

  /** The amount and tip in the form, for a QR code, a pay link or tap to pay. */
  const amounts = (): PayAmounts | null => {
    const paid = Number(amount || 0);
    const extra = Number(tip || 0);
    if (!Number.isFinite(paid) || !Number.isFinite(extra) || paid < 0 || extra < 0 || paid + extra <= 0) {
      setError("Enter an amount above zero.");
      return null;
    }
    return { amount: paid, tip: extra, complete: complete && canComplete };
  };

  /** Something was added to the visit or taken off it, so the price changed. */
  const priceChanged = async () => {
    try {
      await reload();
      await selectAppointment(appointmentId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  /** The money is in. Show it, and the new status if the visit was completed. */
  const qrPaid = async () => {
    try {
      await reload();
      if (complete && canComplete) await selectAppointment(appointmentId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const answer = async (payment: StripePayment, add: boolean) => {
    setMatching(true);
    try {
      if (add) await api("POST", `/api/stripe/payments/${payment.id}/match`, { appointment_id: appointmentId });
      else await api("POST", `/api/stripe/payments/${payment.id}/ignore`);
      setTaken((list) => list.filter((p) => p.id !== payment.id));
      if (add) await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setMatching(false);
    }
  };

  const record = async (e: Event) => {
    e.preventDefault();
    const paid = Number(amount || 0);
    const extra = Number(tip || 0);
    if (!Number.isFinite(paid) || !Number.isFinite(extra) || paid < 0 || extra < 0 || paid + extra <= 0) {
      setError("Enter an amount above zero.");
      return;
    }
    setSaving(true);
    try {
      const res = await api<PaymentView & { completed: boolean }>("POST", `/api/appointments/${appointmentId}/payments`, {
        amount: paid, tip: extra, method, complete: complete && canComplete,
      });
      show(res);
      if (res.completed) await selectAppointment(appointmentId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (payment: Payment) => {
    setAsking(false);
    try {
      show(await api<PaymentView>("DELETE", `/api/appointments/${appointmentId}/payments/${payment.id}`));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Payments</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {!view ? (
          failed ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">The payments did not load.</p>
              <Button variant="outline" size="sm" onClick={() => setTries((n) => n + 1)}>Try again</Button>
            </div>
          ) : <LinesSkeleton count={3} offset={2} />
        ) : (
          <>
            {view.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <ul className="divide-y rounded-md border text-sm">
                {view.payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {p.kind === "refund" ? "Refund" : "Payment"} · {p.method_name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {p.paid_on}{p.tip !== 0 ? ` · tip ${money(p.tip)}` : ""}{p.note ? ` · ${p.note}` : ""}
                      </p>
                    </div>
                    <span className={p.amount + p.tip < 0 ? "font-medium text-destructive" : "font-medium"}>{money(p.amount + p.tip)}</span>
                    {!p.stripe_ref && (
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label="Remove this payment" onClick={() => { setRemoving(p); setAsking(true); }}>
                        <TrashIcon className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span>Price: <strong>{money(view.total_price)}</strong></span>
              <span>Paid: <strong>{money(view.paid)}</strong></span>
              {view.tips !== 0 && <span>Tips: <strong>{money(view.tips)}</strong></span>}
              <span>Still due: <strong className={view.due > 0 ? "text-destructive" : ""}>{money(view.due)}</strong></span>
            </div>

            {status !== "cancelled" && view.due > 0 && taken.slice(0, 2).map((p) => (
              <StripePaymentPrompt key={p.id} payment={p} busy={matching} onAdd={() => answer(p, true)} onIgnore={() => answer(p, false)} />
            ))}

            <VisitExtras key={appointmentId} appointmentId={appointmentId} canAdd={status !== "cancelled"} onChange={priceChanged} />

            <form className="space-y-3 border-t pt-4" onSubmit={record}>
              <p className="text-sm font-medium">Record payment</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pay-amount" className="text-xs text-muted-foreground">Amount</Label>
                  <Input id="pay-amount" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00"
                    value={amount} onInput={(e) => setAmount((e.target as HTMLInputElement).value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-tip" className="text-xs text-muted-foreground">Tip</Label>
                  <Input id="pay-tip" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00"
                    value={tip} onInput={(e) => setTip((e.target as HTMLInputElement).value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-method" className="text-xs text-muted-foreground">Paid with</Label>
                  <select id="pay-method" className={selectClass} value={method} onChange={(e) => setMethod((e.target as HTMLSelectElement).value)}>
                    {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Tip">
                <span className="text-xs text-muted-foreground">Tip</span>
                {TIPS.map((pct) => {
                  const value = pct === 0 ? "" : tipFor(view.total_price, pct);
                  return (
                    <button key={pct} type="button" aria-pressed={tip === value && (pct !== 0 || tip === "")}
                      disabled={pct !== 0 && value === ""}
                      className={`h-10 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:h-8 ${tip === value ? "border-primary bg-primary/10 text-primary" : "border-input bg-card"}`}
                      onClick={() => setTip(value)}>
                      {pct === 0 ? "No tip" : `${pct}%`}
                    </button>
                  );
                })}
              </div>
              {canComplete && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-5 w-5 accent-primary md:h-4 md:w-4" checked={complete} onChange={(e) => setComplete((e.target as HTMLInputElement).checked)} />
                  Mark the visit as completed
                </label>
              )}
              <p className="text-xs text-muted-foreground">
                Took cash, or the card in the Stripe app? Record it here.
              </p>
              <Button type="submit" className="h-11 w-full sm:w-auto md:h-9" disabled={saving}>{saving ? "Saving..." : "Record payment"}</Button>
            </form>

            {status !== "cancelled" && (
              <div className="space-y-3 border-t pt-4">
                <p className="text-sm font-medium">Your client pays now</p>
                <p className="text-xs text-muted-foreground">Uses the amount and tip above.</p>
                <PayButtons appointmentId={appointmentId} amounts={amounts} onPaid={qrPaid} />
              </div>
            )}
          </>
        )}
      </CardContent>
      <ConfirmSheet
        open={asking}
        title={removing ? `Remove this ${removing.kind} of ${money(Math.abs(removing.amount + removing.tip))}?` : "Remove this payment?"}
        action="Remove"
        onConfirm={() => { if (removing) remove(removing); }}
        onCancel={() => setAsking(false)}
      />
    </Card>
  );
}
