import { useState } from "preact/hooks";
import { ChatBubbleLeftEllipsisIcon, DevicePhoneMobileIcon, QrCodeIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { useApp } from "../context";
import { Button } from "@/components/ui/button";
import { isIos } from "@/lib/next-up";
import { PayQrSheet, type PayLink } from "./pay-qr";
import { TapToPaySheet } from "./tap-to-pay";

export interface PayAmounts { amount: number; tip: number; complete: boolean }

const onIos = () => typeof navigator !== "undefined" && isIos(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);

/**
 * The ways a client can pay on the spot: a QR code, a pay link by text,
 * and tap to pay on an iPhone (practice mode for now).
 */
export function PayButtons({ appointmentId, clientName, amounts, onPaid }: {
  appointmentId: number; clientName?: string;
  /** The amount and tip to ask for. Returns null when the form is not right, after saying why. */
  amounts: () => PayAmounts | null;
  /** Money arrived, or a payment was recorded. */
  onPaid: () => void | Promise<void>;
}) {
  const { setError } = useApp();
  const [link, setLink] = useState<PayLink | null>(null);
  const [busy, setBusy] = useState<"" | "qr" | "text">("");
  const [sentTo, setSentTo] = useState("");
  const [tap, setTap] = useState<PayAmounts | null>(null);
  const [tapOpen, setTapOpen] = useState(false);

  const showQr = async () => {
    const ask = amounts();
    if (!ask) return;
    setBusy("qr");
    try {
      setLink(await api<PayLink>("POST", `/api/appointments/${appointmentId}/pay-link`, ask));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const textLink = async () => {
    const ask = amounts();
    if (!ask) return;
    setBusy("text");
    setSentTo("");
    try {
      const res = await api<{ sent_to: string }>("POST", `/api/appointments/${appointmentId}/pay-link/text`, ask);
      setSentTo(res.sent_to);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const openTap = () => {
    const ask = amounts();
    if (!ask) return;
    setTap(ask);
    setTapOpen(true);
  };

  const recordTap = async () => {
    if (!tap) return;
    try {
      await api("POST", `/api/appointments/${appointmentId}/payments`, { ...tap, method: "card_in_person" });
      await onPaid();
    } catch (err) {
      setError((err as Error).message);
      throw err;
    }
  };

  return (
    <>
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
        {onIos() && (
          <Button type="button" className="h-11 md:h-9" onClick={openTap}>
            <DevicePhoneMobileIcon className="mr-2 h-5 w-5" aria-hidden="true" />
            Tap to pay
          </Button>
        )}
        <Button type="button" variant="outline" className="h-11 md:h-9" disabled={busy !== ""} onClick={showQr}>
          <QrCodeIcon className="mr-2 h-5 w-5" aria-hidden="true" />
          {busy === "qr" ? "Making the code..." : "Show QR code to pay"}
        </Button>
        <Button type="button" variant="outline" className="h-11 md:h-9" disabled={busy !== ""} onClick={textLink}>
          <ChatBubbleLeftEllipsisIcon className="mr-2 h-5 w-5" aria-hidden="true" />
          {busy === "text" ? "Sending..." : "Text a pay link"}
        </Button>
      </div>
      <p className="text-sm text-success" role="status">{sentTo ? `Pay link sent to ${sentTo}.` : ""}</p>
      <PayQrSheet appointmentId={appointmentId} link={link} onClose={() => setLink(null)} onPaid={() => { void onPaid(); }} />
      <TapToPaySheet open={tapOpen} total={tap ? tap.amount + tap.tip : 0} clientName={clientName}
        onClose={() => setTapOpen(false)} onRecord={recordTap} />
    </>
  );
}
