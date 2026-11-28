import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import {
  BanknotesIcon, BoltIcon, BuildingStorefrontIcon, CalendarDaysIcon, ChartBarIcon, ChatBubbleLeftRightIcon, CheckIcon,
  ChevronDownIcon, ChevronUpIcon, ClockIcon, CubeIcon, ExclamationTriangleIcon, ListBulletIcon, PaperAirplaneIcon, PhoneIcon, ScissorsIcon, UserGroupIcon,
} from "@heroicons/react/24/outline";
import type { Amount, BlockedRow, BookingRow, ClientCard, Line, Widget } from "../../server/widgets";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CARD_SMALL_PX, cardIsLong } from "@/lib/chat-cache";
import {
  barWidth, biggest, clock, countOf, dayLabel, dayStrip, groupByDay, initials, minutesOf, monthLabel, rangeLabel, shortWhen, timeRange,
} from "@/lib/widgets";
import { StatusBadge } from "./status-badge";

type Icon = typeof CalendarDaysIcon;
type Of<K extends Widget["kind"]> = Extract<Widget, { kind: K }>;

/**
 * The frame every card shares: an icon, a title, a short line under it, then the content.
 * A long card starts small, so it does not fill the chat. "Show all" opens it.
 */
function Card({ icon: IconOf, title, sub, children }: { icon: Icon; title: string; sub?: string; children?: ComponentChildren }) {
  const frame = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  // Measure the content, and again when it changes size (a turned phone, a tab inside the card).
  useLayoutEffect(() => {
    const el = content.current;
    if (!el) return;
    const measure = () => setLong(cardIsLong(el.offsetHeight));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const small = long && !open;
  const toggle = () => {
    setOpen(!open);
    // A closed card must not leave the reader lost far down the chat.
    if (open) requestAnimationFrame(() => frame.current?.scrollIntoView({ block: "nearest" }));
  };

  return (
    <section ref={frame} className="overflow-hidden rounded-[1.25rem] border border-hairline bg-card shadow-soft">
      <header className="flex items-center gap-3 px-4 pb-2.5 pt-3.5">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-wash text-primary" aria-hidden="true">
          <IconOf className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-base font-medium leading-tight">{title}</h3>
          {sub && <p className="truncate text-sm leading-tight text-muted-foreground">{sub}</p>}
        </div>
      </header>
      <div className="relative overflow-hidden" style={small ? { maxHeight: `${CARD_SMALL_PX}px` } : undefined}>
        <div ref={content}>{children}</div>
        {small && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-card to-transparent" aria-hidden="true" />}
      </div>
      {long && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="flex min-h-11 w-full items-center justify-center gap-1.5 border-t border-border px-4 text-sm font-medium text-primary active:bg-wash"
        >
          {open ? "Show less" : "Show all"}
          {open ? <ChevronUpIcon className="h-4 w-4" aria-hidden="true" /> : <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />}
        </button>
      )}
    </section>
  );
}

const Rows = ({ children }: { children: ComponentChildren }) => <ul className="divide-y divide-border border-t border-border">{children}</ul>;
const Note = ({ children }: { children: ComponentChildren }) => <p className="border-t border-border px-4 py-2.5 text-sm text-muted-foreground">{children}</p>;
const joined = (...parts: string[]) => parts.filter(Boolean).join(", ");

/** One booking: time on the left, who and what in the middle, status on the right. */
function BookingItem({ b }: { b: BookingRow }) {
  const { start, end } = timeRange(b.time);
  return (
    <li className="flex min-h-[3.25rem] items-start gap-3 px-4 py-2.5">
      <div className="w-[4.5rem] flex-shrink-0 tabular-nums">
        <p className="text-sm font-medium leading-tight">{start}</p>
        {end && <p className="text-xs leading-tight text-muted-foreground">{end}</p>}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium leading-tight">{b.client || "No name"}</p>
        <p className="truncate text-sm leading-tight text-muted-foreground">{joined(b.services, b.barber && `with ${b.barber}`)}</p>
      </div>
      <div className="flex flex-shrink-0 flex-col items-end gap-1">
        {b.status && <StatusBadge status={b.status} />}
        {b.price && <span className="text-xs tabular-nums text-muted-foreground">{b.price}</span>}
      </div>
    </li>
  );
}

function BlockedItem({ b }: { b: BlockedRow }) {
  return (
    <li className="flex min-h-[3.25rem] items-start gap-3 bg-muted px-4 py-2.5 text-muted-foreground">
      <div className="w-[4.5rem] flex-shrink-0 tabular-nums">
        <p className="text-sm font-medium leading-tight">{clock(b.start)}</p>
        {b.end && <p className="text-xs leading-tight">{clock(b.end)}</p>}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium leading-tight">{b.reason || "Blocked"}</p>
        <p className="truncate text-sm leading-tight">{joined("Blocked time", b.barber)}</p>
      </div>
    </li>
  );
}

/** One day: bookings and blocked time on one timeline. */
function DayCard({ w }: { w: Of<"day"> }) {
  const items = [
    ...w.bookings.map((b) => ({ at: minutesOf(b.time), booking: b, blocked: null as BlockedRow | null })),
    ...w.blocked.map((b) => ({ at: minutesOf(b.start), booking: null as BookingRow | null, blocked: b })),
  ].sort((a, b) => a.at - b.at);
  return (
    <Card icon={CalendarDaysIcon} title={dayLabel(w.date) || w.day || "Day"} sub={countOf(w.bookings.length, "booking")}>
      {items.length === 0
        ? <Note>Nothing booked.</Note>
        : <Rows>{items.map((it, i) => (it.booking ? <BookingItem key={i} b={it.booking} /> : it.blocked && <BlockedItem key={i} b={it.blocked} />))}</Rows>}
    </Card>
  );
}

/** A list of bookings. A short span gets a row of days on top. Tap a day to see only that day. */
function BookingsCard({ w }: { w: Of<"bookings"> }) {
  const [picked, setPicked] = useState<string | null>(null);
  const strip = dayStrip(w.bookings);
  const groups = groupByDay(w.bookings).filter((g) => !picked || g.date === picked);
  const one = w.bookings.length === 1;
  return (
    <Card icon={one ? ClockIcon : CalendarDaysIcon} title={one ? "Appointment" : strip.length ? "Week" : "Appointments"} sub={countOf(w.bookings.length, "booking")}>
      {strip.length > 0 && (
        <div className="flex gap-1 border-t border-border px-2 py-2" role="group" aria-label="Days">
          {strip.map((d) => {
            const on = picked === d.date;
            return (
              <button
                key={d.date} type="button" disabled={d.count === 0} aria-pressed={on}
                aria-label={`${dayLabel(d.date)}, ${countOf(d.count, "booking")}`}
                onClick={() => setPicked(on ? null : d.date)}
                className={cn(
                  "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center rounded-xl text-xs leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                  on ? "bg-primary text-primary-foreground" : "active:bg-press",
                )}
              >
                <span>{d.letter}</span>
                <span className="text-base font-medium tabular-nums">{d.number}</span>
                <span className={cn("tabular-nums", on ? "" : "text-muted-foreground")}>{d.count || "–"}</span>
              </button>
            );
          })}
        </div>
      )}
      {groups.map((g) => (
        <div key={g.date}>
          {(groups.length > 1 || !one) && g.date && <p className="border-t border-border bg-wash px-4 py-1.5 text-sm font-medium">{dayLabel(g.date)}</p>}
          {one && g.date && <p className="border-t border-border px-4 py-1.5 text-sm text-muted-foreground">{dayLabel(g.date)}</p>}
          <Rows>{[...g.rows].sort((a, b) => minutesOf(a.time) - minutesOf(b.time)).map((b, i) => <BookingItem key={b.reference || i} b={b} />)}</Rows>
        </div>
      ))}
      {w.note && <Note>{w.note}</Note>}
    </Card>
  );
}

/** A client profile. */
function ClientProfile({ c }: { c: ClientCard }) {
  return (
    <section className="overflow-hidden rounded-[1.25rem] border border-hairline bg-card shadow-soft">
      <header className="flex items-center gap-3 px-4 py-3.5">
        <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-primary to-primary-strong text-base font-medium text-primary-foreground" aria-hidden="true">{initials(c.name)}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-medium leading-tight">{c.name || "No name"}</h3>
          <p className="truncate text-sm text-muted-foreground">{c.last_visit ? `Last visit ${dayLabel(c.last_visit)}` : "No visits yet"}</p>
        </div>
        {c.phone && (
          <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} aria-label={`Call ${c.name}`} className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-wash text-primary active:bg-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <PhoneIcon className="h-5 w-5" aria-hidden="true" />
          </a>
        )}
      </header>
      {c.phone && <p className="border-t border-border px-4 py-2.5 text-sm tabular-nums">{c.phone}</p>}
      {c.notes && (
        <div className="border-t border-warning-border bg-warning-soft px-4 py-2.5 text-sm text-warning-foreground">
          <p className="font-medium">Staff note</p>
          <p className="whitespace-pre-wrap break-words">{c.notes}</p>
        </div>
      )}
      {c.coming.length > 0 && (
        <>
          <p className="border-t border-border bg-wash px-4 py-1.5 text-sm font-medium">Coming up</p>
          <Rows>
            {c.coming.map((b, i) => (
              <li key={b.reference || i} className="flex min-h-[3.25rem] items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0 truncate">{dayLabel(b.date)} <span className="text-muted-foreground">at {timeRange(b.time).start}</span></span>
                {b.status && <StatusBadge status={b.status} />}
              </li>
            ))}
          </Rows>
        </>
      )}
    </section>
  );
}

function ClientsCard({ w }: { w: Of<"clients"> }) {
  if (w.clients.length <= 2) return <>{w.clients.map((c, i) => <ClientProfile key={c.id || i} c={c} />)}</>;
  return (
    <Card icon={UserGroupIcon} title="Clients" sub={countOf(w.clients.length, "client")}>
      <Rows>
        {w.clients.map((c, i) => (
          <li key={c.id || i} className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2.5">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-wash text-sm font-medium text-primary" aria-hidden="true">{initials(c.name)}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium leading-tight">{c.name || "No name"}</p>
              <p className="truncate text-sm leading-tight text-muted-foreground">{joined(c.phone, c.last_visit && `last visit ${dayLabel(c.last_visit)}`)}</p>
            </div>
            {c.coming.length > 0 && <Badge variant="secondary">{countOf(c.coming.length, "booking")}</Badge>}
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function OpenTimesCard({ w }: { w: Of<"open_times"> }) {
  return (
    <Card icon={ClockIcon} title="Open times" sub={joined(dayLabel(w.date) || w.day, w.minutes > 0 ? `${w.minutes} min` : "")}>
      {w.times.length === 0
        ? <Note>{w.note || "No open times."}</Note>
        : (
          <>
            <ul className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
              {w.times.map((t) => <li key={t} className="rounded-full border border-hairline bg-wash px-3 py-1.5 text-sm font-medium tabular-nums">{clock(t)}</li>)}
            </ul>
            {w.note && <Note>{w.note}</Note>}
          </>
        )}
    </Card>
  );
}

const OnOff = ({ on }: { on: boolean }) => <Badge variant={on ? "secondary" : "outline"}>{on ? "On" : "Off"}</Badge>;

function ServicesCard({ w }: { w: Of<"services"> }) {
  return (
    <Card icon={ScissorsIcon} title="Services" sub={countOf(w.services.length, "service")}>
      <Rows>
        {w.services.map((s, i) => (
          <li key={i} className={cn("flex min-h-[3.25rem] items-center gap-3 px-4 py-2.5", !s.on && "text-muted-foreground")}>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium leading-tight">{s.name}</p>
              <p className="truncate text-sm leading-tight text-muted-foreground">{joined(s.minutes > 0 ? `${s.minutes} min` : "", s.category)}</p>
            </div>
            {!s.on && <OnOff on={false} />}
            <span className="flex-shrink-0 font-medium tabular-nums">{s.price}</span>
          </li>
        ))}
      </Rows>
    </Card>
  );
}

/** A staff color comes from the shop's own settings. Only a plain hex color is used. */
const hex = (color: string) => (/^#[0-9a-fA-F]{3,8}$/.test(color) ? color : undefined);

function StaffCard({ w }: { w: Of<"staff"> }) {
  return (
    <Card icon={UserGroupIcon} title="Barbers" sub={countOf(w.staff.length, "barber")}>
      <Rows>
        {w.staff.map((s, i) => (
          <li key={i} className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2.5">
            <span className="h-3 w-3 flex-shrink-0 rounded-full bg-primary" style={hex(s.color) ? { backgroundColor: hex(s.color) } : undefined} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium leading-tight">{s.name}</p>
              <p className="truncate text-sm leading-tight text-muted-foreground">{joined(s.title, s.phone)}</p>
            </div>
            {!s.on && <OnOff on={false} />}
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function ProductsCard({ w }: { w: Of<"products"> }) {
  return (
    <Card icon={CubeIcon} title="Products" sub={countOf(w.products.length, "product")}>
      <Rows>
        {w.products.map((p, i) => (
          <li key={i} className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium leading-tight">{p.name}</p>
              <p className="truncate text-sm leading-tight text-muted-foreground">{joined(p.brand, `${p.stock} in stock`)}</p>
            </div>
            {p.low && <span className="flex-shrink-0 rounded-full border border-warning-border bg-warning-soft px-2.5 py-0.5 text-xs font-medium text-warning-foreground">Low</span>}
            <span className="flex-shrink-0 font-medium tabular-nums">{p.price}</span>
          </li>
        ))}
      </Rows>
    </Card>
  );
}

/** Bars that compare amounts. The longest bar is the biggest amount. */
function Bars({ title, rows, label = (s: string) => s }: { title: string; rows: Amount[]; label?: (s: string) => string }) {
  if (rows.length === 0) return null;
  const max = biggest(rows);
  return (
    <div className="border-t border-border px-4 py-3">
      <p className="pb-2 text-sm font-medium">{title}</p>
      <ul className="space-y-2">
        {rows.map((r, i) => (
          <li key={i}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{label(r.label)}</span>
              <span className="flex-shrink-0 tabular-nums text-muted-foreground">{r.text}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-press" aria-hidden="true">
              <div className="h-full rounded-full bg-primary" style={{ width: `${barWidth(r.value, max)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Tiles({ items }: { items: Line[] }) {
  if (items.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 gap-px border-t border-border bg-border">
      {items.map((s, i) => (
        <div key={i} className={cn("bg-card px-4 py-2.5", items.length % 2 === 1 && i === items.length - 1 && "col-span-2")}>
          <dt className="text-xs text-muted-foreground">{s.label}</dt>
          <dd className="text-lg font-medium leading-tight tabular-nums">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function IncomeCard({ w }: { w: Of<"income"> }) {
  const [main, ...rest] = w.totals;
  return (
    <Card icon={BanknotesIcon} title="Income" sub={rangeLabel(w.start, w.end)}>
      {main && (
        <div className="border-t border-border px-4 py-3">
          <p className="text-sm text-muted-foreground">Money taken</p>
          <p className="text-3xl font-medium leading-tight tracking-tight tabular-nums">{main.text}</p>
        </div>
      )}
      <Tiles items={rest.map((t) => ({ label: t.label, value: t.text }))} />
      {w.by_month.length > 1 && <Bars title="By month" rows={w.by_month} label={monthLabel} />}
      <Bars title="By how they paid" rows={w.by_method} />
      {w.by_barber.length > 1 && <Bars title="By barber" rows={w.by_barber} />}
      {w.note && <Note>{w.note}</Note>}
    </Card>
  );
}

function ReportCard({ w }: { w: Of<"report"> }) {
  return (
    <Card icon={ChartBarIcon} title="Report" sub={rangeLabel(w.start, w.end)}>
      <Tiles items={w.stats} />
      <Bars title="By barber" rows={w.by_barber} />
      <Bars title="Top services" rows={w.top_services} />
    </Card>
  );
}

function AutomationsCard({ w }: { w: Of<"automations"> }) {
  return (
    <Card icon={BoltIcon} title="Automations" sub={countOf(w.automations.length, "automation")}>
      <Rows>
        {w.automations.map((a, i) => (
          <li key={i} className="flex min-h-[3.25rem] items-start gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium leading-tight">{a.name}</p>
              {a.summary && <p className="text-sm leading-snug text-muted-foreground">{a.summary}</p>}
              <p className="text-xs text-muted-foreground">{a.last_run ? `Last run ${shortWhen(a.last_run)}` : "Has not run yet"}</p>
            </div>
            <OnOff on={a.on} />
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function RunsCard({ w }: { w: Of<"runs"> }) {
  return (
    <Card icon={ListBulletIcon} title={w.name || "Automation runs"} sub={countOf(w.runs.length, "run")}>
      <Rows>
        {w.runs.map((r, i) => (
          <li key={i} className="flex min-h-[3.25rem] items-start gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium leading-tight">{r.client || shortWhen(r.at)}</p>
              {r.detail && <p className="break-words text-sm leading-snug text-muted-foreground">{r.detail}</p>}
              {r.client && r.at && <p className="text-xs text-muted-foreground">{shortWhen(r.at)}</p>}
            </div>
            {r.status && <Badge variant={/fail|error/i.test(r.status) ? "destructive" : "secondary"}>{r.status.replace(/_/g, " ")}</Badge>}
          </li>
        ))}
      </Rows>
    </Card>
  );
}

function LineList({ items }: { items: Line[] }) {
  if (items.length === 0) return null;
  return (
    <dl className="divide-y divide-border border-t border-border">
      {items.map((l, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
          <dt className="flex-shrink-0 text-sm text-muted-foreground">{l.label}</dt>
          <dd className="min-w-0 break-words text-right">{l.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ShopCard({ w }: { w: Of<"shop"> }) {
  return (
    <Card icon={BuildingStorefrontIcon} title={w.name || "Shop"} sub="Shop settings">
      <LineList items={w.lines} />
      {w.hours.length > 0 && (
        <>
          <p className="border-t border-border bg-wash px-4 py-1.5 text-sm font-medium">Hours</p>
          <dl className="divide-y divide-border border-t border-border">
            {w.hours.map((h, i) => (
              <div key={i} className="flex items-baseline justify-between gap-4 px-4 py-2">
                <dt>{h.name}</dt>
                <dd className={cn("tabular-nums", h.closed && "text-muted-foreground")}>{h.closed ? "Closed" : `${clock(h.open)} to ${clock(h.close)}`}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </Card>
  );
}

function ChatsCard({ w }: { w: Of<"chats"> }) {
  return (
    <Card icon={ChatBubbleLeftRightIcon} title="Chats" sub={countOf(w.chats.length, "chat")}>
      <Rows>
        {w.chats.map((c, i) => (
          <li key={i} className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2.5">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-wash text-sm font-medium text-primary" aria-hidden="true">{initials(c.name)}</span>
            <div className="min-w-0 flex-1">
              <p className={cn("truncate leading-tight", c.unread > 0 ? "font-semibold" : "font-medium")}>{c.name || "No name"}</p>
              <p className="truncate text-sm leading-tight text-muted-foreground">{c.last_message || "No messages yet"}</p>
            </div>
            {c.unread > 0 && <Badge aria-label={`${c.unread} unread`}>{c.unread}</Badge>}
          </li>
        ))}
      </Rows>
    </Card>
  );
}

/** A text the assistant wrote but did not send yet. */
function TextPreviewCard({ w }: { w: Of<"text_preview"> }) {
  return (
    <Card icon={PaperAirplaneIcon} title="Text to send" sub={w.to ? `To ${w.to}` : "Not sent yet"}>
      <div className="flex justify-end border-t border-border px-4 py-3">
        <p className="max-w-[90%] whitespace-pre-wrap break-words rounded-[1.35rem] rounded-br-md bg-bubble px-4 py-2.5 leading-snug">{w.text}</p>
      </div>
    </Card>
  );
}

/** A receipt for something the assistant did. */
function DoneCard({ w }: { w: Of<"done"> }) {
  return (
    <section className="overflow-hidden rounded-[1.25rem] border border-hairline bg-card shadow-soft">
      <header className="flex items-center gap-3 px-4 py-3.5">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-success-soft text-success-foreground" aria-hidden="true"><CheckIcon className="h-5 w-5" /></span>
        <h3 className="min-w-0 truncate text-base font-medium">{w.title || "Done"}</h3>
      </header>
      <LineList items={w.lines} />
      {w.warning && (
        <p className="flex items-start gap-2 border-t border-warning-border bg-warning-soft px-4 py-2.5 text-sm text-warning-foreground">
          <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />{w.warning}
        </p>
      )}
      {w.note && <Note>{w.note}</Note>}
    </section>
  );
}

function One({ w }: { w: Widget }) {
  switch (w.kind) {
    case "day": return <DayCard w={w} />;
    case "bookings": return <BookingsCard w={w} />;
    case "clients": return <ClientsCard w={w} />;
    case "open_times": return <OpenTimesCard w={w} />;
    case "services": return <ServicesCard w={w} />;
    case "staff": return <StaffCard w={w} />;
    case "products": return <ProductsCard w={w} />;
    case "income": return <IncomeCard w={w} />;
    case "report": return <ReportCard w={w} />;
    case "automations": return <AutomationsCard w={w} />;
    case "runs": return <RunsCard w={w} />;
    case "shop": return <ShopCard w={w} />;
    case "chats": return <ChatsCard w={w} />;
    case "text_preview": return <TextPreviewCard w={w} />;
    case "done": return <DoneCard w={w} />;
    default: return null; // A kind this version does not know. Show nothing.
  }
}

/** The cards under one of the assistant's answers. */
export function ChatWidgets({ widgets }: { widgets?: Widget[] }) {
  if (!widgets || widgets.length === 0) return null;
  return <div className="mt-1.5 space-y-2">{widgets.map((w, i) => <One key={i} w={w} />)}</div>;
}
