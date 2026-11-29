import { useEffect, useRef, useState } from "preact/hooks";
import { ChevronRightIcon, ChevronUpIcon } from "@heroicons/react/24/outline";
import { useApp } from "../context";
import { cn } from "@/lib/utils";
import { formatClock } from "@/lib/calendar-slot";
import { upKey, upLabel, type NextUp } from "@/lib/next-up";
import { initials } from "@/lib/widgets";
import type { VisitMoney } from "../hooks/use-next-up";
import type { Appointment } from "../types";

const money = (n: number) => `$${n.toFixed(2)}`;
/** How long the full card stays open before it folds back to the small pill. */
const OPEN_MS = 5000;

/**
 * The visit happening now or coming up, floating in the middle of the header.
 * It comes in as a full card, then folds to a small pill that stays on screen.
 * The pill shows a dot and the client's initials. A tap on it opens the card again.
 */
export function VisitBubble({ up, sums, className }: {
  up: NextUp<Appointment>; sums: VisitMoney | null; className?: string;
}) {
  const { navigate } = useApp();
  const key = upKey(up);
  const [open, setOpen] = useState(true);
  // Counts the times the card was opened, so each one gets its own time to stay open.
  const [turn, setTurn] = useState(0);

  // A new visit, or one that just started, opens the card again.
  useEffect(() => { setOpen(true); setTurn((n) => n + 1); }, [key]);

  const pill = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      // Keep the place of a keyboard user: the folded part can no longer hold focus.
      if (more.current?.contains(document.activeElement)) pill.current?.focus();
      setOpen(false);
    }, OPEN_MS);
    return () => clearTimeout(timer);
  }, [open, turn]);

  const apt = up.appointment;
  const now = up.kind === "now";
  const label = upLabel(up.kind);
  const who = apt.client_name?.trim() || "Client";
  const what = apt.service_names
    || (apt.appointment_services ?? []).map((s) => s.service_name).filter(Boolean).join(", ");

  return (
    <div className={cn("pointer-events-none flex justify-center px-4", className)}>
      <section
        aria-label={`${label}: ${who}`} data-open={open ? "" : undefined}
        className="visit-bubble glass-thick pointer-events-auto overflow-hidden rounded-[1.375rem] text-foreground"
      >
        <button
          ref={pill} type="button" aria-expanded={open} aria-label={`${label}: ${who}`}
          className="flex h-11 w-full items-center justify-center gap-2 px-4 text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => { setOpen(!open); setTurn((n) => n + 1); }}
        >
          <span className={cn("h-2 w-2 shrink-0 rounded-full", now ? "bg-success" : "bg-primary")} aria-hidden="true" />
          {open ? (
            <>
              <span className="min-w-0 flex-1 truncate">{label}</span>
              <ChevronUpIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </>
          ) : (
            <span className="truncate">{initials(who)}</span>
          )}
        </button>

        <div ref={more} className="visit-bubble-more" {...(open ? {} : { inert: true })}>
          <div className="min-h-0 overflow-hidden">
            <div className="space-y-3 px-4 pb-4">
              <div>
                <p className="truncate text-2xl font-medium leading-tight tracking-tight">{who}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {formatClock(apt.start_time)} to {formatClock(apt.end_time)}{what ? `, ${what}` : ""}
                </p>
                {sums && apt.status !== "cancelled" && (sums.due > 0
                  ? <p className="mt-1 text-sm font-medium text-warning">{sums.paid > 0 ? `${money(sums.due)} still due` : `Not paid, ${money(sums.due)} due`}</p>
                  : <p className="mt-1 text-sm font-medium text-success">Paid</p>)}
              </div>
              <button
                type="button"
                className="flex h-11 w-full items-center justify-center gap-1 rounded-full bg-primary text-sm font-medium text-primary-foreground active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                onClick={() => navigate(`/appointments/${apt.id}`)}
              >
                {sums && sums.due > 0 ? "Open booking to take payment" : "Open booking"}
                <ChevronRightIcon className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
