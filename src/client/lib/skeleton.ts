import type { View } from "../types";

/** The shapes a screen can take while its data loads. Each one looks like the page that is about to show. */
export type SkeletonKind = "today" | "calendar" | "chat" | "chats" | "list" | "cards" | "report" | "form" | "menu" | "detail";

/** Which grey shape to draw for a screen. `hasId` is true when one item is open, like one chat or one client. */
export function skeletonFor(view: View, hasId = false): SkeletonKind {
  switch (view) {
    case "assistant": return "chat";
    case "inbox": return hasId ? "chat" : "chats";
    case "calendar": return "calendar";
    case "appointments":
    case "clients": return hasId ? "detail" : "list";
    case "staff":
    case "services":
    case "products": return "list";
    case "automations": return "cards";
    case "reports": return "report";
    case "settings": return "form";
    case "profile": return "menu";
    default: return "today";
  }
}

const WIDTHS = [72, 54, 88, 63, 80, 46, 92, 58];

/**
 * Widths for a run of grey lines, as percents. They differ so the lines look like text, not a table of bars.
 * The same call always gives the same widths, so the screen does not jump when it draws again.
 */
export function lineWidths(count: number, offset = 0): number[] {
  const n = Math.max(0, Math.floor(count));
  const start = Math.abs(Math.floor(offset));
  return Array.from({ length: n }, (_, i) => WIDTHS[(start + i) % WIDTHS.length]!);
}

/** The key the app keeps a report under, so the last copy shows at once when the page opens again. */
export function reportKey(tab: "income" | "bookings", start: string, end: string): string {
  return `report:${tab}:${start}:${end}`;
}
