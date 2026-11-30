import { useEffect, useRef, useState } from "preact/hooks";
import { ChevronRightIcon, ChevronUpIcon } from "@heroicons/react/24/outline";
import { useApp } from "../context";
import { cn } from "@/lib/utils";
import { formatClock } from "@/lib/calendar-slot";
import { inWords, minutesPast, minutesUntil, nowWords, pillWait, progressOf, shortWait, upKey, upLabel, type NextUp } from "@/lib/next-up";
import { initials } from "@/lib/widgets";
import type { VisitMoney } from "../hooks/use-next-up";
import type { Appointment } from "../types";

const money = (n: number) => `$${n.toFixed(2)}`;
/** How long the full card stays open before it folds back to the small pill. */
const OPEN_MS = 5000;

/**
 * The visit happening now or coming up, floating in the middle of the header.
 * It comes in as a full card, then folds to a small pill that stays on screen.
 * The pill shows the client's initials and a count: the minutes until a visit starts,
 * the minutes left in one happening now, or the minutes it has run over.
 * A thin line under the count shows how far along the visit is. A tap opens the card again.
 */
export function VisitBubble({ up, clock, sums, className }: {
  up: NextUp<Appointment>; clock: string; sums: VisitMoney | null; className?: string;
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
  // Coming up: time to the start. Happening now: time to the end.
  const left = minutesUntil(clock, now ? apt.end_time : apt.start_time);
  // A visit happening now can run past its end time.
  const over = now ? minutesPast(clock, apt.end_time) : 0;
  const late = over > 0;
  const wait = shortWait(late ? over : left);
  const short = initials(who);
  const detail = now ? nowWords(left, over) : inWords(left);
  const spoken = detail ? `${label}, ${detail}: ${who}` : `${label}: ${who}`;
  // The folded pill is as wide as its few letters need.
  const tiny = late ? `+${pillWait(over)}` : pillWait(left);
  const folded = `${(1.9 + 0.68 * (tiny.length + short.length - (late ? 0.5 : 0))).toFixed(2)}rem`;
  const tone = !now ? "text-primary" : late ? "text-warning" : "text-success";
  const fill = late ? "bg-warning" : "bg-success";
  const done = late ? 100 : Math.round(progressOf(clock, apt.start_time, apt.end_time) * 100);

  return (
    <div className={cn("pointer-events-none flex justify-center px-4", className)}>
      <section
        aria-label={spoken} data-open={open ? "" : undefined} style={{ "--fold": folded }}
        className="visit-bubble glass-thick pointer-events-auto overflow-hidden rounded-[1.375rem] text-foreground"
      >
        <button
          ref={pill} type="button" aria-expanded={open} aria-label={spoken}
          className={cn("relative flex h-11 w-full items-center justify-center text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", open ? "gap-2 px-4" : late ? "gap-1 px-2.5" : "gap-1.5 px-3", now && !open && "pb-1")}
          onClick={() => { setOpen(!open); setTurn((n) => n + 1); }}
        >
          {open
            ? <span className={cn("h-2 w-2 shrink-0 rounded-full", now ? fill : "bg-primary")} aria-hidden="true" />
            : <span className={cn("shrink-0 whitespace-nowrap tabular-nums", tone)}>{tiny}</span>}
          {open ? (
            <>
              <span className="min-w-0 flex-1 truncate">{label}</span>
              <ChevronUpIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </>
          ) : (
            <span className="truncate">{short}</span>
          )}
          {now && !open && (
            <span className="absolute inset-x-3.5 bottom-1.5 h-0.5 overflow-hidden rounded-full bg-foreground/15" aria-hidden="true">
              <span className={cn("block h-full rounded-full", fill)} style={{ width: `${done}%` }} />
            </span>
          )}
        </button>

        <div ref={more} className="visit-bubble-more" {...(open ? {} : { inert: true })}>
          <div className="min-h-0 overflow-hidden">
            <div className="space-y-3 px-4 pb-4">
              <div className="flex items-end gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-2xl font-medium leading-tight tracking-tight">{who}</p>
                  <p className="truncate text-sm text-muted-foreground">{what || "Visit"}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm text-muted-foreground">{!now ? "Starts in" : late ? "Over by" : "Ends in"}</p>
                  <p className={cn("text-2xl font-medium leading-tight tracking-tight tabular-nums", tone)}>{wait}</p>
                </div>
              </div>
              <div>
                {now && (
                  <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <div className={cn("h-full rounded-full", fill)} style={{ width: `${done}%` }} />
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">{formatClock(apt.start_time)} to {formatClock(apt.end_time)}</span>
                  {sums && apt.status !== "cancelled" && (sums.due > 0
                    ? <span className="font-medium text-warning">{sums.paid > 0 ? `${money(sums.due)} still due` : `Not paid, ${money(sums.due)} due`}</span>
                    : <span className="font-medium text-success">Paid</span>)}
                </div>
              </div>
              <button
                type="button"
                className="relative flex h-11 w-full items-center justify-center gap-1 rounded-full bg-primary text-sm font-medium text-primary-foreground active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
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
