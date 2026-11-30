import { useEffect, useState } from "preact/hooks";
import { api, CHANGED_EVENT } from "../api";
import { today } from "@/lib/dates";
import { clockOf, nextUp, type NextUp } from "@/lib/next-up";
import type { Appointment } from "../types";

export interface VisitMoney { total_price: number; paid: number; due: number }

/** How often the list of today's bookings is loaded again. */
const LIST_MS = 60_000;
/** How often the clock is read again. */
const CLOCK_MS = 30_000;

/**
 * The visit in the chair now, or the next one today, and what is paid for it.
 * `up` is null when no visit is left today. `reload` loads it all again, after a payment.
 * Pass `false` where nothing shows it, so it loads nothing.
 */
export function useNextUp(on = true): { up: NextUp<Appointment> | null; clock: string; sums: VisitMoney | null; reload: () => void } {
  const [list, setList] = useState<Appointment[]>([]);
  const [clock, setClock] = useState(() => clockOf(new Date()));
  const [date, setDate] = useState(() => today());
  const [paid, setPaid] = useState<{ id: number; money: VisitMoney } | null>(null);
  const [tries, setTries] = useState(0);

  // Today's bookings. The calendar's own list can be on another week, so load them here.
  useEffect(() => {
    if (!on) return;
    let live = true;
    const load = () => {
      api<{ appointments: Appointment[] }>("GET", `/api/calendar?start=${date}&end=${date}`)
        .then((res) => { if (live) setList(res.appointments); })
        .catch(() => undefined); // The screen works without it.
    };
    load();
    const timer = setInterval(load, LIST_MS);
    return () => { live = false; clearInterval(timer); };
  }, [on, date, tries]);

  useEffect(() => {
    if (!on) return;
    setClock(clockOf(new Date()));
    setDate(today());
    const timer = setInterval(() => { setClock(clockOf(new Date())); setDate(today()); }, CLOCK_MS);
    return () => clearInterval(timer);
  }, [on]);

  // A payment or a moved booking anywhere in the app shows here at once.
  useEffect(() => {
    if (!on) return;
    const again = () => setTries((n) => n + 1);
    window.addEventListener(CHANGED_EVENT, again);
    return () => window.removeEventListener(CHANGED_EVENT, again);
  }, [on]);

  const up = on ? nextUp(list, date, clock) : null;
  const id = up?.appointment.id ?? 0;
  const price = up?.appointment.total_price ?? 0;

  // What is paid for this visit.
  useEffect(() => {
    if (!id) return;
    let live = true;
    api<VisitMoney>("GET", `/api/appointments/${id}/payments`)
      .then((res) => { if (live) setPaid({ id, money: res }); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [id, price, tries]);

  const sums = up && paid && paid.id === up.appointment.id ? paid.money : null;
  return { up, clock, sums, reload: () => setTries((n) => n + 1) };
}
