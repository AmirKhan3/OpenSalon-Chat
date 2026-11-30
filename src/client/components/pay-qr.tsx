import { useEffect, useMemo, useState } from "preact/hooks";
import { CheckCircleIcon } from "@heroicons/react/24/solid";
import { encode } from "uqr";
import { api } from "../api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface PayLink { url: string; session_id: string; amount: number; tip: number; expires_at: string }
interface PaymentsReply { payments: { stripe_ref: string | null }[] }

const money = (n: number) => `$${n.toFixed(2)}`;
/** How often we ask the server if the money arrived. */
const CHECK_MS = 3000;

/** The QR code as one SVG path. Dark squares on white paper, also in dark mode, so every phone camera reads it. */
function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const code = encode(text, { ecc: "M", border: 2 });
    let d = "";
    code.data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x} ${y}h1v1h-1z`; }));
    return { size: code.size, path: d };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code to pay" shapeRendering="crispEdges"
      className="mx-auto h-auto w-full max-w-[17rem] rounded-xl" style={{ background: "var(--qr-paper)" }}>
      <path d={path} fill="var(--qr-ink)" />
    </svg>
  );
}

/**
 * The sheet the barber holds up. The client scans the code and pays on their own phone.
 * We ask the server every few seconds, and say so when the money is in.
 */
export function PayQrSheet({ appointmentId, link, onClose, onPaid }: {
  appointmentId: number; link: PayLink | null; onClose: () => void; onPaid: () => void;
}) {
  const [paid, setPaid] = useState(false);
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    setPaid(false);
    setEnded(false);
    if (!link) return;
    let live = true;
    const timer = setInterval(async () => {
      if (Date.now() > new Date(link.expires_at).getTime()) {
        clearInterval(timer);
        if (live) setEnded(true);
        return;
      }
      try {
        const res = await api<PaymentsReply>("GET", `/api/appointments/${appointmentId}/payments`);
        if (live && res.payments.some((p) => p.stripe_ref === link.session_id)) {
          clearInterval(timer);
          setPaid(true);
          onPaid();
        }
      } catch {
        // A check that fails is tried again on the next turn.
      }
    }, CHECK_MS);
    return () => { live = false; clearInterval(timer); };
  }, [link?.session_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = link ? link.amount + link.tip : 0;
  return (
    <Dialog open={link !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{paid ? "Paid" : `Scan to pay ${money(total)}`}</DialogTitle>
          <DialogDescription>
            {paid
              ? `${money(total)} was paid by card.`
              : ended
                ? "This code ran out of time. Close this and make a new one."
                : "Show this to your client. They scan it with their phone camera and pay by card."}
          </DialogDescription>
        </DialogHeader>
        {link && (paid ? (
          <div className="flex flex-col items-center gap-3 py-4" role="status">
            <CheckCircleIcon className="h-16 w-16 text-success" aria-hidden="true" />
            <Button type="button" className="h-12 w-full text-base" onClick={onClose}>Done</Button>
          </div>
        ) : (
          <div className={ended ? "opacity-30" : ""}>
            <QrCode text={link.url} />
            {!ended && (
              <p className="mt-3 text-center text-sm text-muted-foreground" role="status">
                {link.tip > 0 ? `${money(link.amount)} plus a ${money(link.tip)} tip. ` : ""}Waiting for the payment...
              </p>
            )}
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}

export interface StripePayment { id: number; amount: number; card_last4: string; paid_at: string }

/** "You took $45.00 at 2:14 PM (card ending 4242). Is it for this booking?" */
export function StripePaymentPrompt({ payment, busy, onAdd, onIgnore }: {
  payment: StripePayment; busy: boolean; onAdd: () => void; onIgnore: () => void;
}) {
  const at = new Date(payment.paid_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <div className="space-y-3 rounded-xl border border-hairline bg-muted p-3">
      <p className="text-sm">
        You took <strong>{money(payment.amount)}</strong> by card at {at}
        {payment.card_last4 ? ` (card ending ${payment.card_last4})` : ""}. Is it for this booking?
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" className="h-11" disabled={busy} onClick={onAdd}>Yes, add it</Button>
        <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onIgnore}>Not a booking</Button>
      </div>
    </div>
  );
}
