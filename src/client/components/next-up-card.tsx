import { useEffect, useState } from "preact/hooks";
import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { useApp } from "../context";
import { Card, CardContent } from "@/components/ui/card";
import { today } from "@/lib/dates";
import { formatClock } from "@/lib/calendar-slot";
import { clockOf, inWords, minutesUntil, nextUp } from "@/lib/next-up";
import type { Appointment } from "../types";
import { PayButtons } from "./pay-buttons";
import { StatusBadge } from "./status-badge";

interface Money { total_price: number; paid: number; due: number }

const money = (n: number) => `$${n.toFixed(2)}`;
/** How often the list of today's bookings is loaded again. */
const LIST_MS = 60_000;
/** How often the clock is read again. */
const CLOCK_MS = 30_000;

/**
 * The top of Home: the visit in the chair now, or the next one today.
 * It shows nothing when no visit is left today.
 */
export function NextUpCard() {
  const { navigate } = useApp();
  const [list, setList] = useState<Appointment[]>([]);
  const [clock, setClock] = useState(() => clockOf(new Date()));
  const [date, setDate] = useState(() => today());
  const [paid, setPaid] = useState<{ id: number; money: Money } | null>(null);
  const [tries, setTries] = useState(0);

  // Today's bookings. The calendar's own list can be on another week, so load them here.
  useEffect(() => {
    let live = true;
    const load = () => {
      api<{ appointments: Appointment[] }>("GET", `/api/calendar?start=${date}&end=${date}`)
        .then((res) => { if (live) setList(res.appointments); })
        .catch(() => undefined); // Home works without this card.
    };
    load();
    const timer = setInterval(load, LIST_MS);
    return () => { live = false; clearInterval(timer); };
  }, [date, tries]);

  useEffect(() => {
    const timer = setInterval(() => { setClock(clockOf(new Date())); setDate(today()); }, CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  const up = nextUp(list, date, clock);
  const id = up?.appointment.id ?? 0;
  const price = up?.appointment.total_price ?? 0;

  // What is paid for this visit.
  useEffect(() => {
    if (!id) return;
    let live = true;
    api<Money>("GET", `/api/appointments/${id}/payments`)
      .then((res) => { if (live) setPaid({ id, money: res }); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [id, price, tries]);

  if (!up) return null;
  const apt = up.appointment;
  const now = up.kind === "now";
  const sums = paid && paid.id === apt.id ? paid.money : null;
  const due = sums ? sums.due : 0;
  const canPay = sums !== null && due > 0 && apt.status !== "cancelled";
  const what = apt.service_names
    || (apt.appointment_services ?? []).map((s) => s.service_name).filter(Boolean).join(", ");

  return (
    <Card className={now ? "border-primary/40" : ""}>
      <CardContent className="space-y-3 p-4">
        <button
          type="button"
          className="flex w-full items-center gap-3 text-left active:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Open the booking of ${apt.client_name ?? "this client"}`}
          onClick={() => navigate(`/appointments/${apt.id}`)}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              {now && <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />}
              {now ? "Happening now" : `Coming up ${inWords(minutesUntil(clock, apt.start_time))}`}
            </p>
            <p className="truncate text-2xl font-medium leading-tight tracking-tight">{apt.client_name ?? "Client"}</p>
            <p className="truncate text-sm text-muted-foreground">
              {formatClock(apt.start_time)} to {formatClock(apt.end_time)}{what ? `, ${what}` : ""}
            </p>
          </div>
          <ChevronRightIcon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <StatusBadge status={apt.status} />
          {sums && (due > 0
            ? <span className="font-medium text-warning">{sums.paid > 0 ? `${money(due)} still due` : `Not paid, ${money(due)} due`}</span>
            : <span className="font-medium text-success">Paid</span>)}
        </div>

        {canPay && (
          <PayButtons
            appointmentId={apt.id}
            clientName={apt.client_name}
            amounts={() => ({ amount: due, tip: 0, complete: false })}
            onPaid={() => setTries((n) => n + 1)}
          />
        )}
      </CardContent>
    </Card>
  );
}
