import { useEffect, useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { ArrowRightStartOnRectangleIcon, ArrowTopRightOnSquareIcon, ChevronDownIcon, ComputerDesktopIcon, MoonIcon, SunIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { useApp } from "../context";
import type { BlockRule } from "../types";
import { useConfirm } from "./confirm-sheet";
import { barberChoice, soloBarber } from "@/lib/solo";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { FormSkeleton, LinesSkeleton } from "./skeletons";
import { nextChoice } from "@/lib/reply";
import { readTheme, saveTheme, THEME_CHOICES, type ThemeChoice } from "@/lib/theme";

interface DayHours { closed: boolean; open: string; close: string }
interface ShopSettings {
  shop_name: string;
  timezone: string;
  address: string;
  access_instructions: string;
  hours: DayHours[];
  slot_step: number;
  min_notice: number;
  booking_window_days: number;
  prepay_mode: "none" | "fixed" | "percent" | "full";
  prepay_amount: number;
  prepay_percent: number;
  refund_window_hours: number;
  hold_minutes: number;
  prepay_optional: boolean;
  agent_name: string;
  sign_messages: boolean;
  agent_instructions: string;
}
interface SmsInfo { provider: string; connected: boolean; from_number: string; webhook_url: string }
interface SettingsReply { settings: ShopSettings; stripe_connected: boolean; sms: SmsInfo }

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SLOT_STEPS = [10, 15, 20, 30, 45, 60];
const NOTICES: [number, string][] = [
  [0, "No notice"], [30, "30 minutes"], [60, "1 hour"], [120, "2 hours"], [240, "4 hours"],
  [720, "12 hours"], [1440, "1 day"], [2880, "2 days"],
];
/** How a pill answers a tap or the keyboard. */
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const PRESS = `transition-colors hover:bg-foreground/10 ${FOCUS}`;
/** A text or number box as a soft pill. Phones get 16px text, so iPhone does not zoom in on it. */
const BOX = `field-pill max-md:text-base! placeholder:font-normal placeholder:text-muted-foreground ${FOCUS}`;
/** One of the two times that share a pill. */
/* No clock icon: with it, a narrow phone cuts off AM and PM. */
const TIME = "h-11 min-w-0 flex-1 bg-transparent px-1.5 [&::-webkit-calendar-picker-indicator]:hidden text-center text-[0.9375rem] font-medium tabular-nums focus:outline-none max-md:text-base!";
/** A quiet button: a soft fill and no border. */
const QUIET = "border-transparent bg-muted shadow-none hover:bg-foreground/10";
const TITLE = "text-lg font-medium tracking-tight";
const ROWS = "mt-4 space-y-2.5 [--field-label:7.5rem]";
const HINT = "mt-1.5 text-xs text-muted-foreground md:pl-[calc(var(--field-label)+0.75rem)]";

/** One setting: its name on the left, its control in a soft pill on the right, and a short note under it. */
function Row({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div>
      <div className="field-row">
        <label htmlFor={htmlFor}>{label}</label>
        <div>{children}</div>
      </div>
      {hint && <p className={HINT}>{hint}</p>}
    </div>
  );
}

/** A list to choose from, as a pill with an arrow. */
function Pick({ id, value, onChange, children }: { id: string; value: string | number; onChange: (value: string) => void; children: ComponentChildren }) {
  return (
    <span className="relative block">
      <select id={id} className={cn("field-pill appearance-none pr-9 max-md:text-base!", PRESS)} value={value} onChange={(e) => onChange(e.currentTarget.value)}>
        {children}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </span>
  );
}

/** Two times in one pill: from, then to. */
function TimeRange({ from, to, fromLabel, toLabel, onFrom, onTo }: { from: string; to: string; fromLabel: string; toLabel: string; onFrom: (v: string) => void; onTo: (v: string) => void }) {
  return (
    <span className="field-pill gap-0 px-0 focus-within:ring-2 focus-within:ring-ring">
      <input type="time" className={TIME} aria-label={fromLabel} value={from} onInput={(e) => onFrom(e.currentTarget.value)} />
      <span className="h-4 w-px shrink-0 bg-foreground/15" aria-hidden="true" />
      <input type="time" className={TIME} aria-label={toLabel} value={to} onInput={(e) => onTo(e.currentTarget.value)} />
    </span>
  );
}

const val = (e: Event) => (e.currentTarget as HTMLInputElement).value;

function timeZones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf(key: string): string[] }).supportedValuesOf("timeZone");
  } catch {
    return ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles"];
  }
}

const THEME_ICONS = { system: ComputerDesktopIcon, light: SunIcon, dark: MoonIcon };

/** Light or dark colors for this device. It saves right away, apart from the shop settings. */
function Appearance() {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme);
  const pick = (next: ThemeChoice) => { setChoice(next); saveTheme(next); };
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <h2 className={TITLE}>Appearance</h2>
        <div
          role="radiogroup" aria-label="Colors" className="grid max-w-sm grid-cols-3 gap-1 rounded-2xl bg-muted p-1"
          onKeyDown={(e) => {
            const next = nextChoice(THEME_CHOICES.map((c) => c.value), choice, e.key);
            if (!next) return;
            e.preventDefault();
            pick(next);
            e.currentTarget.querySelector<HTMLButtonElement>(`[data-theme-choice="${next}"]`)?.focus();
          }}
        >
          {THEME_CHOICES.map(({ value, label }) => {
            const Icon = THEME_ICONS[value];
            const on = choice === value;
            return (
              <button
                key={value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} data-theme-choice={value} onClick={() => pick(value)}
                className={cn(
                  "flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "bg-card text-foreground shadow-soft" : "text-muted-foreground active:bg-press",
                )}
              >
                <Icon className="h-5 w-5" aria-hidden="true" /> {label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">Auto follows your phone. This choice is saved on this device only.</p>
      </CardContent>
    </Card>
  );
}

/** The "Log out" row at the bottom of the settings page on phones. Wide screens have it in the sidebar. */
function LogOutRow({ onLogout }: { onLogout: () => void }) {
  return (
    <button
      type="button"
      onClick={onLogout}
      className="flex min-h-[3.25rem] w-full items-center justify-center gap-2 rounded-[1.25rem] border border-hairline bg-card px-4 text-base font-medium text-destructive shadow-soft active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
    >
      <ArrowRightStartOnRectangleIcon className="h-[1.15rem] w-[1.15rem]" strokeWidth={1.75} aria-hidden="true" />
      Log out
    </button>
  );
}

/**
 * Shop settings: name, time zone, address, opening hours, and the online booking rules.
 * `onLogout` adds a "Log out" row on phones. It is missing when the app needs no login.
 */
export function SettingsPage({ onLogout }: { onLogout?: () => void }) {
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [stripeConnected, setStripeConnected] = useState(false);
  const [sms, setSms] = useState<SmsInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const zones = useMemo(timeZones, []);

  useEffect(() => {
    api<SettingsReply>("GET", "/api/settings")
      .then((r) => { setSettings(r.settings); setStripeConnected(r.stripe_connected); setSms(r.sms); })
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  if (loadError) {
    return (
      <div className="max-w-2xl space-y-4 p-4 sm:p-6">
        <p className="text-sm text-destructive">{loadError}</p>
        {onLogout && <LogOutRow onLogout={onLogout} />}
      </div>
    );
  }
  if (!settings) return <FormSkeleton />;

  const set = (patch: Partial<ShopSettings>) => { setSettings({ ...settings, ...patch }); setMessage(null); };
  const setDay = (index: number, patch: Partial<DayHours>) =>
    set({ hours: settings.hours.map((d, i) => (i === index ? { ...d, ...patch } : d)) });

  const problem = (): string | null => {
    if (!settings.shop_name.trim()) return "Enter the shop name.";
    if (!settings.timezone.trim()) return "Enter the time zone.";
    if (!settings.agent_name.trim()) return "Enter a name for the assistant.";
    for (let i = 0; i < 7; i++) {
      const d = settings.hours[i];
      if (!d.closed && (!d.open || !d.close || d.open >= d.close)) return `${DAYS[i]}: the closing time must be after the opening time.`;
    }
    if (!Number.isInteger(settings.booking_window_days) || settings.booking_window_days < 1 || settings.booking_window_days > 365) {
      return "Clients can book 1 to 365 days ahead.";
    }
    if (settings.prepay_mode === "fixed" && !(settings.prepay_amount >= 0.5 && settings.prepay_amount <= 10000)) {
      return "The pre-pay amount must be at least $0.50.";
    }
    if (settings.prepay_mode === "percent" && !(Number.isInteger(settings.prepay_percent) && settings.prepay_percent >= 1 && settings.prepay_percent <= 100)) {
      return "The pre-pay percent must be 1 to 100.";
    }
    if (!Number.isInteger(settings.refund_window_hours) || settings.refund_window_hours < 0 || settings.refund_window_hours > 720) {
      return "The refund window must be 0 to 720 hours.";
    }
    if (!Number.isInteger(settings.hold_minutes) || settings.hold_minutes < 30 || settings.hold_minutes > 1380) {
      return "The hold time must be at least 30 minutes.";
    }
    return null;
  };

  const save = async (e: Event) => {
    e.preventDefault();
    const bad = problem();
    if (bad) return setMessage({ ok: false, text: bad });
    setSaving(true);
    setMessage(null);
    try {
      const r = await api<SettingsReply>("PUT", "/api/settings", {
        ...settings, shop_name: settings.shop_name.trim(), timezone: settings.timezone.trim(), address: settings.address.trim(),
        access_instructions: settings.access_instructions.trim(),
        agent_name: settings.agent_name.trim(), agent_instructions: settings.agent_instructions.trim(),
      });
      setSettings(r.settings);
      setMessage({ ok: true, text: "Saved." });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Could not save." });
    } finally {
      setSaving(false);
    }
  };

  const noticeOptions = NOTICES.some(([m]) => m === settings.min_notice)
    ? NOTICES
    : [...NOTICES, [settings.min_notice, `${settings.min_notice} minutes`] as [number, string]];
  const stepOptions = SLOT_STEPS.includes(settings.slot_step) ? SLOT_STEPS : [...SLOT_STEPS, settings.slot_step].sort((a, b) => a - b);

  return (
    <form onSubmit={save} className="max-w-2xl space-y-4 p-4 sm:p-6">
      <div className="page-head glass-head flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[1.65rem] font-medium leading-tight tracking-tight">Settings</h1>
        <a href="/book" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm text-primary underline-offset-4 hover:underline">
          Open the booking page <ArrowTopRightOnSquareIcon className="h-3.5 w-3.5" />
        </a>
      </div>

      <Card>
        <CardContent className="p-5 md:p-6">
          <h2 className={TITLE}>Shop</h2>
          <div className={ROWS}>
            <Row label="Shop name" htmlFor="shop-name">
              <input id="shop-name" className={BOX} value={settings.shop_name} maxLength={100} onInput={(e) => set({ shop_name: val(e) })} />
            </Row>
            <Row label="Address" htmlFor="shop-address">
              <input id="shop-address" className={BOX} value={settings.address} maxLength={300} onInput={(e) => set({ address: val(e) })} />
            </Row>
            <Row label="How to get in" htmlFor="shop-access" hint="Parking, door code, which floor. Automatic texts can include it.">
              <input id="shop-access" className={BOX} value={settings.access_instructions} maxLength={500} placeholder="Park in the back. Ring the bell at the side door."
                onInput={(e) => set({ access_instructions: val(e) })} />
            </Row>
            <Row label="Time zone" htmlFor="shop-timezone" hint="All booking times use this time zone. Example: America/New_York.">
              <input id="shop-timezone" className={BOX} list="timezones" value={settings.timezone} onInput={(e) => set({ timezone: val(e) })} />
              <datalist id="timezones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
            </Row>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 md:p-6">
          <h2 className={TITLE}>Opening hours</h2>
          <div className="mt-4 space-y-2.5">
            {DAYS.map((day, i) => {
              const d = settings.hours[i];
              return (
                <div key={day} className="field-row [--field-label:4.75rem] md:[--field-label:7.5rem]">
                  <label className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary md:h-4 md:w-4" checked={!d.closed} onChange={(e) => setDay(i, { closed: !e.currentTarget.checked })} />
                    {/* Phones: the short name, so both times fit on the line. */}
                    <span className="md:hidden" aria-hidden="true">{DAY_SHORT[i]}</span>
                    <span className="max-md:sr-only">{day}</span>
                  </label>
                  {d.closed ? (
                    <span className="field-pill font-normal text-muted-foreground">Closed</span>
                  ) : (
                    <TimeRange
                      from={d.open} to={d.close} fromLabel={`${day} opens`} toLabel={`${day} closes`}
                      onFrom={(open) => setDay(i, { open })} onTo={(close) => setDay(i, { close })}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 md:p-6">
          <h2 className={TITLE}>Online booking</h2>
          <div className={ROWS}>
            <Row label="Times start every" htmlFor="slot-step">
              <Pick id="slot-step" value={settings.slot_step} onChange={(v) => set({ slot_step: Number(v) })}>
                {stepOptions.map((m) => <option key={m} value={m}>{m} minutes</option>)}
              </Pick>
            </Row>
            <Row label="Minimum notice" htmlFor="min-notice">
              <Pick id="min-notice" value={settings.min_notice} onChange={(v) => set({ min_notice: Number(v) })}>
                {noticeOptions.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
              </Pick>
            </Row>
            <Row label="Days ahead" htmlFor="booking-window" hint="Clients can book from the minimum notice up to this many days ahead.">
              <input
                id="booking-window" className={BOX} type="number" inputMode="numeric" min={1} max={365} value={settings.booking_window_days}
                onInput={(e) => set({ booking_window_days: Math.round(Number(val(e))) })}
              />
            </Row>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 md:p-6">
          <h2 className={TITLE}>Pre-pay</h2>
          {!stripeConnected && (
            <p className="mt-4 rounded-[0.875rem] bg-muted p-3.5 text-sm text-muted-foreground">
              Stripe is not connected, so clients do not pre-pay and bookings are confirmed at once.
              Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET on the server to turn this on.
            </p>
          )}
          <div className={ROWS}>
            <Row label="Clients pre-pay" htmlFor="prepay-mode">
              <Pick id="prepay-mode" value={settings.prepay_mode} onChange={(v) => set({ prepay_mode: v as ShopSettings["prepay_mode"] })}>
                <option value="none">Nothing</option>
                <option value="fixed">A fixed amount</option>
                <option value="percent">A percent of the price</option>
                <option value="full">The full price</option>
              </Pick>
            </Row>
            {settings.prepay_mode === "fixed" && (
              <Row label="Amount ($)" htmlFor="prepay-amount">
                <input id="prepay-amount" className={BOX} type="number" inputMode="decimal" min={0.5} max={10000} step={0.01} value={settings.prepay_amount}
                  onInput={(e) => set({ prepay_amount: Number(val(e)) })} />
              </Row>
            )}
            {settings.prepay_mode === "percent" && (
              <Row label="Percent (%)" htmlFor="prepay-percent">
                <input id="prepay-percent" className={BOX} type="number" inputMode="numeric" min={1} max={100} value={settings.prepay_percent}
                  onInput={(e) => set({ prepay_percent: Math.round(Number(val(e))) })} />
              </Row>
            )}
            {settings.prepay_mode !== "none" && (
              <>
                <Row
                  label="Who pre-pays" htmlFor="prepay-who"
                  hint={settings.prepay_optional
                    ? "A client can pre-pay or pay at the shop. The visit is booked either way."
                    : "A visit is not booked until the client pays."}
                >
                  <Pick id="prepay-who" value={settings.prepay_optional ? "choice" : "all"} onChange={(v) => set({ prepay_optional: v === "choice" })}>
                    <option value="all">Every client must pre-pay</option>
                    <option value="choice">Clients can choose</option>
                  </Pick>
                </Row>
                <Row label="Refund window (hours)" htmlFor="refund-window" hint="A client who cancels at least this long before the visit gets the pre-pay back.">
                  <input id="refund-window" className={BOX} type="number" inputMode="numeric" min={0} max={720} value={settings.refund_window_hours}
                    onInput={(e) => set({ refund_window_hours: Math.round(Number(val(e))) })} />
                </Row>
                <Row
                  label="Hold time (minutes)" htmlFor="hold-minutes"
                  hint={`${settings.prepay_optional ? "The pay link works this long. After that the client pays at the shop." : "We hold the time this long while the client pays."} At least 30 minutes.`}
                >
                  <input id="hold-minutes" className={BOX} type="number" inputMode="numeric" min={30} max={1380} value={settings.hold_minutes}
                    onInput={(e) => set({ hold_minutes: Math.round(Number(val(e))) })} />
                </Row>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 md:p-6">
          <h2 className={TITLE}>Assistant</h2>
          <div className={ROWS}>
            <Row label="Name" htmlFor="agent-name">
              <input id="agent-name" className={BOX} value={settings.agent_name} maxLength={30} onInput={(e) => set({ agent_name: val(e) })} />
            </Row>
            <label className="flex min-h-11 items-center gap-2.5 text-sm">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary md:h-4 md:w-4" checked={settings.sign_messages} onChange={(e) => set({ sign_messages: e.currentTarget.checked })} />
              <span>Sign the assistant's messages to clients, like "- {settings.agent_name.trim() || "Tolly"}"</span>
            </label>
            <div>
              <label htmlFor="agent-instructions" className="flex min-h-11 items-center text-sm font-medium">Extra instructions</label>
              <textarea
                id="agent-instructions" rows={4} maxLength={2000} value={settings.agent_instructions}
                onInput={(e) => set({ agent_instructions: e.currentTarget.value })}
                className={cn("block w-full rounded-[0.875rem] bg-muted px-3.5 py-3 text-[0.9375rem] leading-relaxed max-md:text-base", FOCUS)}
              />
              <p className="mt-1.5 text-xs text-muted-foreground">
                Things the assistant should know or do. Example: "Parking is behind the shop. We do not cut kids under 5."
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Breaks />

      <CalendarLinks />

      {sms && <Connections sms={sms} stripeConnected={stripeConnected} />}

      <div className="flex items-center gap-3">
        <Button type="submit" className="max-md:min-h-11" disabled={saving}>{saving ? "Saving..." : "Save settings"}</Button>
        {message && <p role="status" className={`text-sm ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>{message.text}</p>}
      </div>

      <Appearance />

      {onLogout && <LogOutRow onLogout={onLogout} />}
    </form>
  );
}

const PROVIDERS: Record<string, string> = { telnyx: "Telnyx", twilio: "Twilio" };

/** What is connected. Keys are set on the server, never here. */
function Connections({ sms, stripeConnected }: { sms: SmsInfo; stripeConnected: boolean }) {
  const [copied, setCopied] = useState(false);
  const provider = PROVIDERS[sms.provider] ?? "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sms.webhook_url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* the address is on the screen: the barber can select it */ }
  };
  return (
    <Card>
      <CardContent className="p-5 text-sm">
        <h2 className={TITLE}>Connections</h2>
        <h3 className="mt-4 font-medium">Texts (SMS)</h3>
        <div className="mt-2 space-y-2.5 [--field-label:7.5rem]">
          {sms.connected ? (
            <dl className="space-y-2.5">
              <div className="field-row"><dt>Provider</dt><dd className="field-pill">{provider || "Connected"}</dd></div>
              <div className="field-row"><dt>Shop number</dt><dd className="field-pill tabular-nums">{sms.from_number}</dd></div>
            </dl>
          ) : (
            <p className="text-muted-foreground">
              {provider
                ? `${provider} is not ready. Check the key and the shop number on the server.`
                : "Texts are off. Set TELNYX_API_KEY and TELNYX_FROM_NUMBER on the server to turn them on."}
            </p>
          )}
          <div>
            <label htmlFor="sms-webhook" className="flex min-h-11 items-center font-medium">Webhook address for incoming texts</label>
            <div className="flex gap-2">
              <input id="sms-webhook" className={cn(BOX, "min-w-0 font-normal")} readOnly value={sms.webhook_url} onFocus={(e) => e.currentTarget.select()} />
              <Button type="button" variant="outline" className={cn(QUIET, "max-md:min-h-11")} onClick={copy}>{copied ? "Copied" : "Copy"}</Button>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Paste this address at your text provider, as the webhook for incoming messages. It must be an https address that the internet can reach.
            </p>
          </div>
        </div>
        <Separator className="my-5" />
        <h3 className="font-medium">Payments (Stripe)</h3>
        <p className="mt-1 text-muted-foreground">
          {stripeConnected ? "Connected." : "Not connected. Set STRIPE_SECRET_KEY on the server to take pre-pay."}
        </p>
      </CardContent>
    </Card>
  );
}

/** "Weekdays", "Every day", or the day names. */
function daysText(days: number[]): string {
  const key = [...days].sort((a, b) => a - b).join(",");
  if (key === "0,1,2,3,4,5,6") return "Every day";
  if (key === "1,2,3,4,5") return "Weekdays";
  if (key === "0,6") return "Weekends";
  return days.map((d) => DAY_SHORT[d]).join(", ");
}

/** Time that is closed every week, such as lunch. Clients cannot book it. */
function Breaks() {
  const { staffLookup, addBlockRule, deleteBlockRule } = useApp();
  const [rules, setRules] = useState<BlockRule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [picked, setPicked] = useState("");
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [start, setStart] = useState("12:00");
  const [end, setEnd] = useState("13:00");
  const [reason, setReason] = useState("Lunch");
  const [ask, sheet] = useConfirm();
  const staffId = barberChoice(staffLookup, picked);
  const solo = soloBarber(staffLookup);

  const load = () => api<{ rules: BlockRule[] }>("GET", "/api/block-rules")
    .then((d) => setRules(d.rules))
    .catch((e: Error) => setError(e.message));
  useEffect(() => { load(); }, []);

  const toggle = (day: number) => setDays((all) => (all.includes(day) ? all.filter((d) => d !== day) : [...all, day]));

  const save = async () => {
    setError(null);
    setNotice(null);
    if (!staffId) return setError("Choose a barber.");
    if (days.length === 0) return setError("Pick at least one day.");
    if (!start || !end || start >= end) return setError("The end time must be after the start time.");
    setSaving(true);
    try {
      const made = await addBlockRule({ staff_id: Number(staffId), weekdays: days, start_time: start, end_time: end, reason: reason.trim() });
      const n = made.bookings.length;
      if (n > 0) setNotice(`Saved. ${n} ${n === 1 ? "booking is" : "bookings are"} already in this time. ${n === 1 ? "It stays" : "They stay"} booked.`);
      setAdding(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const remove = (rule: BlockRule) => ask({
    title: "Remove this break?",
    text: `${rule.reason || "Blocked"}, ${daysText(rule.weekdays)}, ${rule.start_time} to ${rule.end_time}. Clients can book this time again.`,
    action: "Remove",
    run: async () => { await deleteBlockRule(rule.id); await load(); },
  });

  return (
    <Card>
      <CardContent className="space-y-3 p-5 text-sm">
        <h2 className={TITLE}>Breaks</h2>
        <p className="text-muted-foreground">Time that is closed every week, like lunch. Clients cannot book it.</p>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {!rules && !error && <LinesSkeleton count={2} />}
        {rules && rules.length === 0 && !adding && <p className="text-muted-foreground">No breaks yet.</p>}
        {rules?.map((rule) => (
          <div key={rule.id} className="flex items-center gap-2 rounded-[0.875rem] bg-muted py-2 pl-3.5 pr-1.5">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{rule.reason || "Blocked"}</p>
              <p className="text-muted-foreground">
                {daysText(rule.weekdays)}, {rule.start_time} to {rule.end_time}{!solo && rule.staff_name ? `, ${rule.staff_name}` : ""}{rule.end_date ? `, until ${rule.end_date}` : ""}
              </p>
            </div>
            <Button type="button" variant="ghost" className="shrink-0 max-md:min-h-11" onClick={() => remove(rule)}>Remove</Button>
          </div>
        ))}
        {adding ? (
          <div className="space-y-2.5 pt-1 [--field-label:4.75rem]">
            {!solo && (
              <Row label="Barber" htmlFor="break-barber">
                <Pick id="break-barber" value={picked} onChange={setPicked}>
                  <option value="">Choose a barber</option>
                  {staffLookup.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                </Pick>
              </Row>
            )}
            <Row label="Name" htmlFor="break-reason">
              <input id="break-reason" className={BOX} value={reason} maxLength={200} onInput={(e) => setReason(val(e))} />
            </Row>
            <div className="field-row items-start">
              <span className="pt-3">Days</span>
              <div className="flex flex-wrap gap-1.5">
                {DAY_SHORT.map((name, i) => (
                  <button
                    key={name} type="button" aria-pressed={days.includes(i)} aria-label={DAYS[i]}
                    className={cn("h-11 min-w-11 rounded-full px-3 text-sm font-medium transition-colors", FOCUS, days.includes(i) ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-foreground/10")}
                    onClick={() => toggle(i)}
                  >{name}</button>
                ))}
              </div>
            </div>
            <div className="field-row">
              <span>Time</span>
              <TimeRange from={start} to={end} fromLabel="Break starts" toLabel="Break ends" onFrom={setStart} onTo={setEnd} />
            </div>
            <div className="flex gap-2 pt-1">
              <Button type="button" className="max-md:min-h-11" disabled={saving} onClick={save}>{saving ? "Saving..." : "Save break"}</Button>
              <Button type="button" variant="outline" className={cn(QUIET, "max-md:min-h-11")} onClick={() => { setAdding(false); setError(null); }}>Cancel</Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="outline" className={cn(QUIET, "max-md:min-h-11")} onClick={() => { setAdding(true); setNotice(null); }}>Add a break</Button>
        )}
        {sheet}
      </CardContent>
    </Card>
  );
}

interface CalendarLink { staff_id: number; name: string; feed_url: string; webcal_url: string }

/** Each barber's bookings as a calendar feed, for the phone's own calendar app. */
function CalendarLinks() {
  const [links, setLinks] = useState<CalendarLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    api<{ links: CalendarLink[] }>("GET", "/api/calendar-links")
      .then((d) => setLinks(d.links))
      .catch((e: Error) => setError(e.message));
  }, []);

  const copy = async (link: CalendarLink) => {
    try {
      await navigator.clipboard.writeText(link.feed_url);
      setCopied(link.staff_id);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // No clipboard: show the link, so the barber can select it.
      setShown(link.staff_id);
    }
  };

  const renew = async (link: CalendarLink) => {
    setError(null);
    try {
      const made = await api<{ link: CalendarLink }>("POST", `/api/calendar-links/${link.staff_id}/reset`);
      setLinks((all) => (all ?? []).map((l) => (l.staff_id === link.staff_id ? made.link : l)));
      setAsking(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4 p-5 text-sm">
        <h2 className={TITLE}>Calendar on your phone</h2>
        <p className="text-muted-foreground">
          See your bookings in your own calendar app. The calendar updates by itself. This can take a few hours.
          Anyone with a link can see that barber's bookings, so keep it private.
        </p>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {!links && !error && <LinesSkeleton count={2} offset={3} />}
        {links && links.length === 0 && <p className="text-muted-foreground">Add a barber first.</p>}
        {links?.map((link) => (
          <div key={link.staff_id} className="space-y-2">
            <p className="font-medium">{link.name}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className={cn(QUIET, "max-md:min-h-11")} onClick={() => { window.location.href = link.webcal_url; }}>Add to iPhone / Mac Calendar</Button>
              <Button type="button" variant="outline" className={cn(QUIET, "max-md:min-h-11")} onClick={() => copy(link)}>{copied === link.staff_id ? "Copied" : "Copy link for Google"}</Button>
              {asking !== link.staff_id && <Button type="button" variant="ghost" className="max-md:min-h-11" onClick={() => setAsking(link.staff_id)}>New link</Button>}
            </div>
            {shown === link.staff_id && (
              <input className={cn(BOX, "font-normal")} readOnly aria-label={`Calendar link for ${link.name}`} value={link.feed_url} onFocus={(e) => e.currentTarget.select()} />
            )}
            {asking === link.staff_id && (
              <div className="space-y-2.5 rounded-[0.875rem] bg-destructive/10 p-3.5">
                <p>Make a new link for {link.name}? The old link stops working. Calendars that use it will stop updating.</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="destructive" className="max-md:min-h-11" onClick={() => renew(link)}>Yes, make a new link</Button>
                  <Button type="button" variant="outline" className={cn(QUIET, "max-md:min-h-11")} onClick={() => setAsking(null)}>Keep the old link</Button>
                </div>
              </div>
            )}
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Google Calendar: copy the link. On a computer, open Google Calendar, then Other calendars, then From URL, and paste it.
        </p>
      </CardContent>
    </Card>
  );
}
