import { useEffect, useState } from "preact/hooks";
import { PlusIcon, TrashIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { useApp } from "../context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Extra { id: number; kind: "service" | "product" | "other"; name: string; price: number }
interface ExtrasView { extras: Extra[]; total_price: number }
type Kind = Extra["kind"];

const money = (n: number) => `$${n.toFixed(2)}`;
const selectClass = "flex h-11 w-full rounded-xl border border-input bg-card px-3 text-base md:h-9 md:text-sm";
const KINDS: { value: Kind; label: string }[] = [
  { value: "service", label: "Service" },
  { value: "product", label: "Product" },
  { value: "other", label: "Other" },
];

/**
 * Things added to a visit at the chair: one more service, a product, or
 * anything else with a name and a price. Each one changes the price of the visit.
 */
export function VisitExtras({ appointmentId, canAdd, onChange }: {
  appointmentId: number; canAdd: boolean;
  /** The price of the visit changed. */
  onChange: () => void | Promise<void>;
}) {
  const { services, products, setError } = useApp();
  const [extras, setExtras] = useState<Extra[]>([]);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("service");
  const [refId, setRefId] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api<ExtrasView>("GET", `/api/appointments/${appointmentId}/extras`)
      .then((res) => { if (live) setExtras(res.extras); })
      .catch(() => undefined); // The payments still work without this list.
    return () => { live = false; };
  }, [appointmentId]);

  const choices = kind === "service" ? services.filter((s) => s.active) : kind === "product" ? products : [];

  const start = (next: Kind) => {
    setKind(next);
    setRefId("");
    setName("");
    setPrice("");
  };

  const pick = (id: string) => {
    setRefId(id);
    const found = choices.find((c) => String(c.id) === id);
    setPrice(found ? Number(found.price).toFixed(2) : "");
  };

  const add = async (e: Event) => {
    e.preventDefault();
    const amount = Number(price);
    if (kind !== "other" && !refId) { setError(kind === "service" ? "Pick a service." : "Pick a product."); return; }
    if (kind === "other" && !name.trim()) { setError("Give it a name."); return; }
    if (price === "" || !Number.isFinite(amount) || amount < 0) { setError("Enter a price."); return; }
    setBusy(true);
    try {
      const res = await api<ExtrasView>("POST", `/api/appointments/${appointmentId}/extras`,
        kind === "other" ? { kind, name: name.trim(), price: amount } : { kind, ref_id: Number(refId), price: amount });
      setExtras(res.extras);
      setOpen(false);
      await onChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (extra: Extra) => {
    setBusy(true);
    try {
      const res = await api<ExtrasView>("DELETE", `/api/appointments/${appointmentId}/extras/${extra.id}`);
      setExtras(res.extras);
      await onChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!canAdd && extras.length === 0) return null;

  return (
    <div className="space-y-3 border-t pt-4">
      <p className="text-sm font-medium">Added to this visit</p>
      {extras.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing added. Add a product, one more service or a fee here.</p>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {extras.map((x) => (
            <li key={x.id} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 truncate">{x.name}</span>
              <span className="font-medium">{money(x.price)}</span>
              <Button variant="ghost" size="sm" className="h-8 w-8 p-0" disabled={busy} aria-label={`Remove ${x.name}`} onClick={() => remove(x)}>
                <TrashIcon className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <Button type="button" variant="outline" className="h-11 w-full sm:w-auto md:h-9" onClick={() => { start("service"); setOpen(true); }}>
          <PlusIcon className="mr-2 h-5 w-5" aria-hidden="true" />
          Add to this visit
        </Button>
      )}

      <Dialog open={open} onOpenChange={(next) => { if (!next) setOpen(false); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add to this visit</DialogTitle>
            <DialogDescription>The price of the visit goes up by this amount.</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={add}>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="What to add">
              {KINDS.map((k) => (
                <button key={k.value} type="button" aria-pressed={kind === k.value}
                  className={`h-10 rounded-lg text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${kind === k.value ? "bg-card shadow-soft" : "text-muted-foreground"}`}
                  onClick={() => start(k.value)}>
                  {k.label}
                </button>
              ))}
            </div>

            {kind === "other" ? (
              <div className="space-y-1.5">
                <Label htmlFor="extra-name" className="text-xs text-muted-foreground">Name</Label>
                <Input id="extra-name" maxLength={120} placeholder="Late fee" value={name}
                  onInput={(e) => setName((e.target as HTMLInputElement).value)} />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="extra-pick" className="text-xs text-muted-foreground">{kind === "service" ? "Service" : "Product"}</Label>
                <select id="extra-pick" className={selectClass} value={refId} onChange={(e) => pick((e.target as HTMLSelectElement).value)}>
                  <option value="">{choices.length === 0 ? (kind === "service" ? "No services yet" : "No products yet") : "Pick one"}</option>
                  {choices.map((c) => <option key={c.id} value={String(c.id)}>{c.name} ({money(Number(c.price))})</option>)}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="extra-price" className="text-xs text-muted-foreground">Price</Label>
              <Input id="extra-price" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={price}
                onInput={(e) => setPrice((e.target as HTMLInputElement).value)} />
            </div>

            <div className="grid gap-2">
              <Button type="submit" size="lg" disabled={busy}>{busy ? "Adding..." : "Add"}</Button>
              <Button type="button" size="lg" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
