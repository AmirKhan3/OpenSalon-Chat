import { useEffect, useState } from "preact/hooks";
import { CheckCircleIcon } from "@heroicons/react/24/solid";
import { DevicePhoneMobileIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const money = (n: number) => `$${n.toFixed(2)}`;
/** How long the practice "reading the card" step takes. */
const READ_MS = 1400;

/**
 * Tap to pay, in practice mode. Real tap to pay needs the iPhone app, so this
 * sheet only shows how it will feel. It never charges a card, and it records
 * nothing on its own: the barber records a payment only for money really taken.
 */
export function TapToPaySheet({ open, total, clientName, onClose, onRecord }: {
  open: boolean; total: number; clientName?: string; onClose: () => void;
  /** Record the amount as a card payment. Only called when the barber asks for it. */
  onRecord: () => Promise<void>;
}) {
  const [step, setStep] = useState<"ready" | "reading" | "done">("ready");
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (open) { setStep("ready"); setSaving(false); } }, [open]);

  useEffect(() => {
    if (step !== "reading") return;
    const timer = setTimeout(() => setStep("done"), READ_MS);
    return () => clearTimeout(timer);
  }, [step]);

  const record = async () => {
    setSaving(true);
    try {
      await onRecord();
      onClose();
    } catch {
      // The reason is already on screen. The sheet stays open to try again.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Tap to pay</DialogTitle>
          <DialogDescription>Practice mode. No card is charged.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-center">
          <p className="text-4xl font-medium tabular-nums tracking-tight">{money(total)}</p>
          {clientName && <p className="text-sm text-muted-foreground">{clientName}</p>}

          <div className="mx-auto flex h-28 w-28 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true">
            {step === "done"
              ? <CheckCircleIcon className="h-14 w-14 text-success" />
              : <DevicePhoneMobileIcon className={`h-12 w-12 ${step === "reading" ? "animate-pulse" : ""}`} />}
          </div>

          <p className="min-h-10 text-sm" role="status">
            {step === "ready" && "Your client holds their card or phone near the top of this iPhone."}
            {step === "reading" && "Reading the card..."}
            {step === "done" && "Practice tap worked. No card was charged."}
          </p>
        </div>

        {step === "done" ? (
          <div className="grid gap-2">
            <p className="text-xs text-muted-foreground">
              Did you take this money another way, like the Stripe app? Then record it. Reports only count money you really took.
            </p>
            <Button size="lg" variant="outline" disabled={saving} onClick={record}>
              {saving ? "Saving..." : `Record ${money(total)} as paid`}
            </Button>
            <Button size="lg" onClick={onClose}>Done</Button>
          </div>
        ) : (
          <div className="grid gap-2">
            <Button size="lg" disabled={step === "reading"} onClick={() => setStep("reading")}>
              {step === "reading" ? "Reading..." : "Simulate a tap"}
            </Button>
            <Button size="lg" variant="ghost" onClick={onClose}>Cancel</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
