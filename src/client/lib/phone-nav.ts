import type { View } from "../types";

/** The four tabs in the bar at the bottom of a phone. The order is the order on screen. */
export type TabKey = "agent" | "calendar" | "inbox" | "profile";

export const PHONE_TABS: { key: TabKey; path: string; label: string }[] = [
  { key: "agent", path: "/assistant", label: "Assistant" },
  { key: "calendar", path: "/calendar", label: "Calendar" },
  { key: "inbox", path: "/inbox", label: "Inbox" },
  { key: "profile", path: "/profile", label: "Profile" },
];

/** The space between two tabs in the bottom bar, and the space around them. */
export const TAB_GAP_REM = 0.25;
export const TAB_PAD_REM = 0.375;

/**
 * Where the pill behind the chosen tab sits. All tabs are the same width, so the pill is one tab wide
 * and moves a whole number of tabs (plus the gaps between them) from the left.
 */
export function tabPill(active: TabKey): { width: string; translate: string } {
  const count = PHONE_TABS.length;
  const slot = Math.max(0, PHONE_TABS.findIndex((tab) => tab.key === active));
  const taken = 2 * TAB_PAD_REM + (count - 1) * TAB_GAP_REM;
  return {
    width: `calc((100% - ${taken}rem) / ${count})`,
    // A percent here is a percent of the pill's own width.
    translate: `calc(${slot} * (100% + ${TAB_GAP_REM}rem))`,
  };
}

export interface ProfileItem { view: View; path: string; label: string }

/**
 * The rows on the Profile screen, in groups, like the Settings app on an iPhone.
 * Each row opens its own page. Settings is not here: it has its own button at the top of the screen.
 */
export const PROFILE_GROUPS: ProfileItem[][] = [
  [
    { view: "clients", path: "/clients", label: "Clients" },
    { view: "appointments", path: "/appointments", label: "Appointments" },
    { view: "dashboard", path: "/dashboard", label: "Today" },
  ],
  [
    { view: "services", path: "/services", label: "Services" },
    { view: "staff", path: "/staff", label: "Staff" },
    { view: "products", path: "/products", label: "Products" },
  ],
  [
    { view: "automations", path: "/automations", label: "Automations" },
    { view: "reports", path: "/reports", label: "Reports" },
  ],
];

/**
 * Where the "back" link at the top of a phone screen goes, or null when the screen has none.
 * Pages opened from the Profile screen go back to it. Tab screens and detail pages have no link here.
 */
export function backFor(screen: View, hasId: boolean): { path: string; label: string } | null {
  if (hasId || screen === "profile" || tabFor(screen) !== "profile") return null;
  return { path: "/profile", label: "Profile" };
}

/**
 * The screen to show. On a phone the app opens on the assistant.
 * On a wider screen it opens on the dashboard, as before.
 * `home` is true when the address is "/" with nothing after it.
 */
export function screenFor(view: View, home: boolean, isPhone: boolean): View {
  return isPhone && home && view === "dashboard" ? "assistant" : view;
}

/**
 * The grey words in the assistant's box. They change with the screen, so they hint at what it can do there.
 * The box shows them one after another. `name` is the assistant's name from Settings.
 */
export function tollyHints(screen: View, name: string): string[] {
  const who = name.trim() || "Tolly";
  switch (screen) {
    case "calendar": return ["Create a new appointment", "Move a booking to another day", "Block time for lunch", "Who is in tomorrow?"];
    case "appointments": return ["Move or cancel a booking", "Find a client's next visit", "Who has not paid yet?"];
    case "inbox": return [`Ask ${who} to text a client`, `Tell ${who} to answer a text`, "Who is waiting for an answer?"];
    case "clients": return [`Ask ${who} about a client`, "Who has not been in lately?", "Add a new client"];
    case "automations": return [`What can ${who} automate for you?`, "Remind clients the day before", "Text clients who stopped coming"];
    case "reports": return [`Ask ${who} for a report`, "How much did I make this week?", "Show my income for taxes"];
    case "assistant": return [`Message ${who}`, `Tell ${who} what to do next`, `What can ${who} automate for you?`];
    default: return [`Tell ${who} what to do next`, "Create a new appointment", `What can ${who} automate for you?`];
  }
}

/** The first hint for a screen. */
export function tollyHint(screen: View, name: string): string {
  return tollyHints(screen, name)[0];
}

/** How long one hint stays in the box. */
export const HINT_STAY_MS = 4000;

/**
 * The wait before each letter of a hint starts to move, in milliseconds.
 * Letters start one after another. A long hint uses a smaller step, so the whole wave takes 450 ms at most.
 */
export function letterDelays(text: string): number[] {
  const letters = Array.from(text);
  const step = Math.min(22, 450 / Math.max(letters.length, 1));
  return letters.map((_, i) => Math.round(i * step));
}

/** The tab to light up for a screen. Screens with no tab of their own belong to "Profile". */
export function tabFor(screen: View): TabKey {
  switch (screen) {
    case "assistant": return "agent";
    case "calendar": return "calendar";
    case "inbox": return "inbox";
    default: return "profile";
  }
}

/**
 * True when the page should go back to its top. A phone browser slides the page up to make room
 * for the keyboard and can leave it there, with the top of the app under the status bar.
 * We put it back only when nobody is typing, so the keyboard never fights us.
 */
export function shouldResetScroll(scrollY: number, focusedTag: string | null | undefined, editable = false): boolean {
  if (scrollY === 0) return false;
  if (editable) return false;
  return !["INPUT", "TEXTAREA", "SELECT"].includes((focusedTag ?? "").toUpperCase());
}

/** Splits chat text at **bold** marks, so the stars never show. Odd parts are the bold ones. */
export function boldParts(text: string): string[] {
  return text.split(/\*\*(\S(?:[^\n]*?\S)?)\*\*/g);
}

/**
 * Takes the other markdown marks out of chat text, so none of them show:
 * headings, bullets, quotes, code marks, links and *slanted* words.
 * Bold marks stay, for boldParts.
 */
export function tidyChatText(text: string): string {
  return text
    .replace(/^```[^\n]*$/gm, "")
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/gm, "$1")
    .replace(/^([ \t]*)[-*+][ \t]+(?=\S)/gm, "$1• ")
    .replace(/^[ \t]{0,3}>[ \t]?/gm, "")
    .replace(/^[ \t]{0,3}(?:-{3,}|\*{3,}|_{3,})[ \t]*$/gm, "")
    .replace(/!?\[([^\]\n]+)\]\((?:[^)\s]+)\)/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/(^|[^\w*])\*(?!\*)(\S(?:[^*\n]*?\S)?)\*(?![\w*])/gm, "$1$2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** One clean line for a chat list: no markdown marks at all, no line breaks. */
export function plainPreview(text: string): string {
  return tidyChatText(text ?? "")
    // Stars inside a sum, like 2**3, are not bold marks.
    .replace(/(^|[^\w*])\*\*(\S(?:[^\n]*?\S)??)\*\*(?![\w*])/g, "$1$2")
    // The server cuts a preview short, so a bold part may have no end.
    .replace(/(^|\s)\*\*(?=\S)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const MINUTE = 60_000;

/** Server times are UTC text, with or without a "T". Gives NaN when the text is not a time. */
function utcMs(utc: string | null): number {
  if (!utc) return Number.NaN;
  return new Date(utc.includes("T") ? utc : `${utc.replace(" ", "T")}Z`).getTime();
}

/**
 * True when a chat should show the time above this message:
 * the first message, or one that comes 15 minutes or more after the one before.
 */
export function startsNewMoment(previous: string | null | undefined, current: string | null): boolean {
  const now = utcMs(current);
  if (Number.isNaN(now)) return false;
  const before = utcMs(previous ?? null);
  if (Number.isNaN(before)) return true;
  return now - before >= 15 * MINUTE;
}

/**
 * What a touch on the chat turns into, once the finger has moved `dx` across and `dy` down.
 * "wait": too small to tell. "drag": a swipe that moves the chat. "no": a scroll, or a swipe the wrong way.
 * With the list of chats open, only a swipe to the left counts: it closes the list.
 * With it closed, a swipe either way turns the dial to another chat.
 */
export function swipeKind(dx: number, dy: number, open: boolean): "wait" | "drag" | "no" {
  if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return "wait";
  if (Math.abs(dx) <= Math.abs(dy) * 1.2) return "no";
  return open && dx > 0 ? "no" : "drag";
}

/**
 * The chats in dial order, by name: a new chat on the far left, then the main chat, then the side chats, newest first.
 * `current` is the open chat. A side chat the list does not know yet takes the place right after the main chat.
 */
export function dialOrder(sideIds: number[], current: string): string[] {
  const order = ["new", "main", ...sideIds.map(String)];
  if (!order.includes(current)) order.splice(2, 0, current);
  return order;
}

/** The chat one step along the dial: -1 is to the left, 1 to the right. Null at either end. */
export function dialStep(order: string[], current: string, dir: -1 | 1): string | null {
  const at = order.indexOf(current);
  return at < 0 ? null : order[at + dir] ?? null;
}

/** How far a flick must travel, in pixels. A tap that slips a little is quick too, and it must not change the chat. */
export const FLICK_MIN_PX = 30;

/**
 * Which way the dial turns when the finger lifts after moving `dx` on a screen `width` wide.
 * The finger pulls the next chat in: a swipe to the right brings the chat on the left (-1), a swipe to the left the one on the right (1).
 * A quick flick turns it. So does a drag past a third of the screen. Anything less leaves the chat where it is (0).
 * A flick must travel at least FLICK_MIN_PX: a tap that slips a little is quick too, and it must not change the chat.
 */
export function dialTurn(dx: number, width: number, speed: number): -1 | 0 | 1 {
  if (width <= 0) return 0;
  const far = Math.abs(dx) >= FLICK_MIN_PX;
  if ((far && speed > 0.4) || dx > width / 3) return -1;
  if ((far && speed < -0.4) || dx < -width / 3) return 1;
  return 0;
}

/**
 * Where the chat settles when the finger lifts: true leaves the list of chats open.
 * `at` is how far the chat has moved, `width` how far it can move, `speed` the finger's speed in pixels per millisecond (to the right is positive).
 * A quick flick wins. A slow drag goes to the nearer side.
 */
export function swipeEnd(at: number, width: number, speed: number): boolean {
  if (width <= 0) return false;
  if (speed > 0.4) return true;
  if (speed < -0.4) return false;
  return at > width / 2;
}
