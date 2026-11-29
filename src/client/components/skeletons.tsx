import type { ComponentChildren } from "preact";
import { cn } from "@/lib/utils";
import { lineWidths, skeletonFor, type SkeletonKind } from "@/lib/skeleton";
import type { View } from "../types";

/** One grey shape. It stands where text, a picture or a button will be. */
export function Bone({ className, width, top, height }: { className?: string; width?: number; top?: number; height?: number }) {
  const pct = (n?: number) => (n === undefined ? undefined : `${n}%`);
  return <span aria-hidden="true" className={cn("bone", height === undefined && "h-3.5", className)} style={{ width: pct(width), top: pct(top), height: pct(height) }} />;
}

/** Holds a set of grey shapes. A screen reader hears "Loading" once, not every shape. */
export function Bones({ className, children }: { className?: string; children: ComponentChildren }) {
  return (
    <div role="status" aria-busy="true" className={cn("bones", className)}>
      <span className="sr-only">Loading</span>
      {children}
    </div>
  );
}

const card = "rounded-[1.25rem] border border-hairline bg-card shadow-soft";
const headClass = "page-head flex min-h-11 items-center text-[1.65rem] font-medium leading-tight tracking-tight";

/** A few lines of text. */
export function LinesSkeleton({ count = 3, offset = 0, className }: { count?: number; offset?: number; className?: string }) {
  return (
    <Bones className={cn("space-y-2.5", className)}>
      {lineWidths(count, offset).map((w, i) => <Bone key={i} width={w} />)}
    </Bones>
  );
}

function ChatRows({ count }: { count: number }) {
  const names = lineWidths(count, 5);
  const previews = lineWidths(count, 2);
  return (
    <>
      {names.map((w, i) => (
        <div key={i} className="flex items-start gap-3 border-b px-4 py-3">
          <Bone className="h-9 w-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2 py-0.5">
            <Bone width={w / 2} />
            <Bone className="h-3" width={previews[i]} />
          </div>
        </div>
      ))}
    </>
  );
}

/** The list of text chats. */
export function ChatRowsSkeleton({ count = 7 }: { count?: number }) {
  return <Bones><ChatRows count={count} /></Bones>;
}

const BUBBLES: { mine: boolean; width: number; tall?: boolean }[] = [
  { mine: false, width: 62 },
  { mine: true, width: 44 },
  { mine: false, width: 74, tall: true },
  { mine: true, width: 36 },
  { mine: false, width: 52 },
];

function Bubbles() {
  return (
    <div className="space-y-2.5">
      {BUBBLES.map((b, i) => (
        <div key={i} className={cn("flex", b.mine ? "justify-end" : "justify-start")}>
          <Bone className={cn("rounded-2xl", b.tall ? "h-16" : "h-10")} width={b.width} />
        </div>
      ))}
    </div>
  );
}

/** Chat bubbles, for one chat that is still loading. */
export function BubblesSkeleton({ className }: { className?: string }) {
  return <Bones className={className}><Bubbles /></Bones>;
}

function Rows({ count }: { count: number }) {
  const widths = lineWidths(count, 1);
  return (
    <ul className={cn(card, "divide-y divide-border overflow-hidden")}>
      {widths.map((w, i) => (
        <li key={i} className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2.5">
          <Bone className="h-8 w-8 shrink-0 rounded-[0.6rem]" />
          <div className="min-w-0 flex-1 space-y-2">
            <Bone width={w * 0.6} />
            <Bone className="h-3" width={w * 0.4} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function StatGrid({ count = 4, icons = false, className }: { count?: number; icons?: boolean; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cn(card, "flex items-center gap-3 p-4")}>
          {icons && <Bone className="h-10 w-10 shrink-0 rounded-full" />}
          <div className="min-w-0 flex-1 space-y-2">
            <Bone className="h-3" width={55} />
            <Bone className="h-5" width={70} />
          </div>
        </div>
      ))}
    </div>
  );
}

function CardBlock({ lines = 3, offset = 0 }: { lines?: number; offset?: number }) {
  return (
    <div className={cn(card, "space-y-3 p-5")}>
      <Bone className="h-4" width={38} />
      {lineWidths(lines, offset).map((w, i) => <Bone key={i} className="h-3" width={w} />)}
    </div>
  );
}

/** A report: the number tiles, then the tables. */
export function ReportSkeleton() {
  return (
    <Bones className="space-y-6">
      <StatGrid className="lg:grid-cols-4" />
      <CardBlock lines={5} />
      <CardBlock lines={4} offset={3} />
    </Bones>
  );
}

/** A stack of cards, like the list of automations. */
export function CardsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <Bones className="space-y-3">
      {Array.from({ length: count }, (_, i) => <CardBlock key={i} lines={2} offset={i * 2} />)}
    </Bones>
  );
}

function Fields({ count }: { count: number }) {
  return (
    <div className={cn(card, "space-y-4 p-5")}>
      <Bone className="h-4" width={34} />
      {lineWidths(count, 4).map((w, i) => (
        <div key={i} className="space-y-2">
          <Bone className="h-3" width={w / 3} />
          <Bone className="h-11 w-full rounded-xl md:h-9" />
        </div>
      ))}
    </div>
  );
}

/** A settings form: cards with labels and boxes. */
export function FormSkeleton() {
  return (
    <Bones className="max-w-2xl space-y-4 p-4 sm:p-6">
      <Bone className="mb-2 h-7" width={32} />
      <Fields count={3} />
      <Fields count={2} />
      <Fields count={2} />
    </Bones>
  );
}

const EVENTS = [
  { top: 6, height: 14, width: 78 },
  { top: 27, height: 10, width: 64 },
  { top: 44, height: 18, width: 82 },
  { top: 70, height: 12, width: 58 },
];

function CalendarBones() {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-4 pb-3 pt-2 md:px-6 md:pt-6">
        <Bone className="h-7 w-36" />
        <span className="flex-1" />
        <Bone className="h-10 w-10 rounded-full" />
        <Bone className="h-10 w-10 rounded-full" />
      </div>
      <div className="flex gap-2 px-4 pb-3 md:px-6">
        {Array.from({ length: 7 }, (_, i) => <Bone key={i} className="h-11 flex-1 rounded-xl" />)}
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden border-t">
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="flex h-[11.2%] items-start gap-3 border-b border-hairline px-4 pt-1.5 md:px-6">
            <Bone className="h-2.5 w-8" />
          </div>
        ))}
        {EVENTS.map((e, i) => (
          <Bone key={i} className="absolute left-16 rounded-md md:left-20" top={e.top} height={e.height} width={e.width * 0.85} />
        ))}
      </div>
    </div>
  );
}

const TITLES: Partial<Record<View, string>> = {
  dashboard: "Today",
  appointments: "Appointments",
  clients: "Clients",
  staff: "Barbers",
  services: "Services",
  products: "Products",
  automations: "Automations",
  reports: "Reports",
  profile: "Profile",
};

function Head({ title }: { title?: string }) {
  return title ? <h1 className={headClass}>{title}</h1> : <div className={headClass}><Bone className="h-7 w-40" /></div>;
}

function shape(kind: SkeletonKind, title?: string) {
  switch (kind) {
    case "chat":
      return <div className="flex h-full flex-col justify-end px-4 pb-24 pt-16 md:pb-6 md:pt-6"><Bubbles /></div>;
    case "chats":
      return (
        <div>
          <div className="flex min-h-11 items-center px-4 py-3"><Bone className="h-7 w-28" /></div>
          <ChatRows count={8} />
        </div>
      );
    case "calendar":
      return <CalendarBones />;
    case "list":
      return (
        <div className="space-y-4 p-4 md:p-6">
          <Head title={title} />
          <Bone className="h-11 w-full rounded-full" />
          <Rows count={7} />
        </div>
      );
    case "detail":
      return (
        <div className="space-y-6 p-4 md:p-6">
          <Head />
          <div className="grid gap-6 lg:grid-cols-3">
            <CardBlock lines={5} />
            <CardBlock lines={4} offset={2} />
          </div>
        </div>
      );
    case "cards":
      return (
        <div className="space-y-4 p-4 md:p-6">
          <Head title={title} />
          <div className="space-y-3">
            {[0, 1, 2].map((i) => <CardBlock key={i} lines={2} offset={i * 2} />)}
          </div>
        </div>
      );
    case "report":
      return (
        <div className="space-y-6 p-4 md:p-6">
          <Head title={title} />
          <Bone className="h-[3.25rem] w-56 rounded-full md:h-10" />
          <StatGrid className="lg:grid-cols-4" />
          <CardBlock lines={5} />
        </div>
      );
    case "form":
      return (
        <div className="max-w-2xl space-y-4 p-4 sm:p-6">
          <Bone className="mb-2 h-7" width={32} />
          <Fields count={3} />
          <Fields count={2} />
        </div>
      );
    case "menu":
      return (
        <div className="mx-auto max-w-xl space-y-4 p-4">
          <Head title={title} />
          <Rows count={3} />
          <Rows count={4} />
        </div>
      );
    default:
      return (
        <div className="space-y-6 p-4 md:p-6">
          <Head title={title} />
          <StatGrid count={5} icons className="max-sm:[&>*:last-child:nth-child(odd)]:col-span-2 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5" />
          <CardBlock lines={4} />
          <CardBlock lines={3} offset={3} />
        </div>
      );
  }
}

/** The whole page in grey, in the shape of the page that is on its way. The tab bar stays in place around it. */
export function PageSkeleton({ view, hasId = false }: { view: View; hasId?: boolean }) {
  const kind = skeletonFor(view, hasId);
  return <Bones className="h-full">{shape(kind, hasId ? undefined : TITLES[view])}</Bones>;
}

/** Shown before the app knows who is logged in: a page and a tab bar, both in grey. */
export function AppSkeleton() {
  return (
    <Bones className="fixed inset-0 flex flex-col pt-[max(env(safe-area-inset-top),0.5rem)]">
      <div className="min-h-0 flex-1 space-y-6 overflow-hidden p-4 md:p-6">
        <Bone className="h-8 w-32" />
        <StatGrid icons className="sm:grid-cols-3 lg:grid-cols-5" />
        <CardBlock lines={4} />
      </div>
      <div className="flex justify-center px-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] md:hidden">
        <Bone className="h-[3.75rem] w-full max-w-md rounded-full" />
      </div>
    </Bones>
  );
}
