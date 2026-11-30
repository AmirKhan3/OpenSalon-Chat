import type { ComponentType } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { useApp } from "../context";
import type { Appointment, BlockedSlot } from "../types";
import { ArrowDownTrayIcon, CalendarDaysIcon, CalendarIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, EllipsisHorizontalIcon, ExclamationTriangleIcon, NoSymbolIcon, PlusIcon, QueueListIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { CalendarThreeDayIcon, CalendarWeekIcon } from "./calendar-icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CreateAppointment } from "./create-appointment";
import { cn } from "@/lib/utils";
import { packLanes } from "@/lib/overlap";
import { monthGrid, parseDate, shiftDate, shiftMonth, today, weekOf } from "@/lib/dates";
import { calendarSlotMinutes, drawRange, edgeSide, formatCalendarTime, formatClock, formatRange, inkOn, moveRange, pointerMinutes, resizeRange } from "@/lib/calendar-slot";
import { conflictsFrom, describeConflict, type Conflict } from "@/lib/conflicts";
import { downloadDaySheet } from "@/lib/day-sheet";
import { agendaDays, CALENDAR_VIEWS, rangeLabel, SCHEDULE_DAYS, slideWay, swipeTurn, viewDays, viewStep, type CalendarViewKind } from "@/lib/calendar-views";
import { UNASSIGNED_COLOR } from "@/lib/palette";
import { barberChoice, soloBarber } from "@/lib/solo";
import { useConfirm } from "./confirm-sheet";

const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

type ViewIconKind = ComponentType<{ className?: string; "aria-hidden"?: "true" }>;
const VIEW_ICONS: Record<CalendarViewKind, ViewIconKind> = {
  schedule: QueueListIcon as ViewIconKind,
  day: CalendarIcon as ViewIconKind,
  "3day": CalendarThreeDayIcon,
  week: CalendarWeekIcon,
};

/** One column of the timeline: a staff member's day, the bookings with no staff, or a whole day. */
interface Column { key: string; date: string; staffId: number | null; name: string; color: string; appointments: Appointment[]; blocked: BlockedSlot[] }

/** A press-and-drag on the timeline: a new stretch, a moved item, or a pulled bottom edge. */
interface Drag {
  kind: "new" | "move" | "resize";
  touch: boolean;
  pointerId: number;
  x: number;
  y: number;
  /** False until the long press (touch) or the first few pixels (mouse). */
  active: boolean;
  timer: number | null;
  columnKey: string;
  /** The day the item was on when the drag began. */
  date: string;
  itemKey: string | null;
  appointment: Appointment | null;
  block: BlockedSlot | null;
  /** The item as it was, in minutes of the day. */
  start: number;
  end: number;
  /** Move: how far below the item's top the pointer took hold. New: where the pointer went down. */
  grab: number;
}

/** What the drag would do if the pointer let go now. */
interface Ghost {
  columnKey: string; start: number; end: number; itemKey: string | null;
  kind: Drag["kind"];
  /** A moved item is drawn as itself: its name, and its color when it is a booking. */
  label: string;
  color: string | null;
}

/**
 * Phones: the grid runs behind the assistant's box and the tab bar, down to the edge of the screen.
 * This much empty room at the end lets the last hour scroll up clear of them.
 */
const UNDER_BARS = "pb-[calc(env(safe-area-inset-bottom)+5.75rem+var(--tolly-bar,0rem)+var(--bleed,0rem))] md:pb-0";

// Empty room after the last hour, so the "+" button never covers it. The hour
// labels and the day columns share it, so they end at the same place.
const END_ROOM = "h-16 flex-shrink-0 md:h-3";

const LONG_PRESS_MS = 300;
/** Day view: a dragged item held at a side edge for this long turns to the next day. */
const FLIP_MS = 700;
/** Still held there: the wait before each day after the first. */
const FLIP_AGAIN_MS = 1100;
/** The hour labels on the left, in pixels. The left edge starts after them. */
const HOURS_WIDTH = 56;
/** Bookings that are over cannot be dragged. */
const FIXED_STATUSES = ["completed", "cancelled", "no_show"];

function minutesNow(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

const HOURS = Array.from({ length: 14 }, (_, i) => i + 7); // 7 AM to 8 PM

function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Lay a column's appointments and blocked slots out side by side.
 *
 * Blocked time is packed together with the bookings because it competes for the
 * same person: drawing a booking over the top of a lunch break hid the break.
 */
function layOutColumn(
  appointments: Appointment[],
  blocked: BlockedSlot[],
  dayStart: number,
) {
  return packLanes([
    ...blocked.map((b) => ({
      key: `b-${b.id}`, block: b, appointment: null as Appointment | null,
      start: timeToMinutes(b.start_time) - dayStart,
      end: timeToMinutes(b.end_time) - dayStart,
    })),
    ...appointments.map((a) => ({
      key: `a-${a.id}`, block: null as BlockedSlot | null, appointment: a,
      start: timeToMinutes(a.start_time) - dayStart,
      end: timeToMinutes(a.end_time) - dayStart,
    })),
  ]);
}

/** Where a laid-out span sits across the width of its column. */
function laneStyle(lane: number, lanes: number, gap = 4) {
  const width = 100 / lanes;
  return { left: `calc(${lane * width}% + ${gap}px)`, width: `calc(${width}% - ${gap * 2}px)` };
}

function formatHour(h: number): string {
  return formatClock(`${h}:00`);
}

/**
 * Slides a part of the calendar in from the side when its dates change.
 * The key says which dates show. A new group (another view) or a hold (a booking
 * being dragged across days) changes the dates with no slide.
 */
function useSlide(key: string, group: string, hold?: () => boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef({ key, group });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { key, group };
    const el = ref.current;
    if (!el) return;
    const way = was.group === group && !hold?.() ? slideWay(was.key, key) : "";
    el.removeAttribute("data-slide");
    if (way === "") return;
    // Reading the width makes the browser start the slide again from the first frame.
    void el.offsetWidth;
    el.setAttribute("data-slide", way);
  }, [key, group]);
  return ref;
}

export function CalendarView() {
  const {
    calendarAppointments, calendarBlocked, calendarDate, setCalendarDate,
    calendarView, setCalendarView,
    staffLookup, navigate, deleteBlockedSlot, addBlockedSlot, updateBlockedSlot, updateAppointment, deleteBlockRule, skipBlockRuleDate, moveBlockRuleDay, setError,
  } = useApp();
  const solo = soloBarber(staffLookup);
  const [showViews, setShowViews] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [draftBooking, setDraftBooking] = useState<{ staffId: number | null; date: string; startTime: string } | null>(null);
  const [showBlockForm, setShowBlockForm] = useState(false);
  const [pickedBlockStaff, setBlockStaff] = useState("");
  const blockStaff = barberChoice(staffLookup, pickedBlockStaff);
  const [blockStart, setBlockStart] = useState("12:00");
  const [blockEnd, setBlockEnd] = useState("13:00");
  const [blockReason, setBlockReason] = useState("");
  const [blockConflicts, setBlockConflicts] = useState<Conflict[] | null>(null);
  // Phones: the month to show in the open month picker, or null when it is closed.
  const [monthShown, setMonthShown] = useState<string | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [ask, sheet] = useConfirm();
  const unblock = (block: BlockedSlot) => {
    const what = `${block.reason || "Blocked"}, ${block.start_time} to ${block.end_time}.`;
    const ruleId = block.rule_id;
    if (!ruleId) {
      ask({ title: "Remove this blocked time?", text: `${what} Clients can book this time again.`, action: "Remove", run: () => deleteBlockedSlot(block.id) });
      return;
    }
    ask({
      title: "Remove this repeating block?",
      text: `${what} It repeats every week. Open only this day, or remove it from every week.`,
      action: "Open this day only", destructive: false, run: () => skipBlockRuleDate(ruleId, block.blocked_date),
      second: { action: "Remove from every week", run: () => deleteBlockRule(ruleId) },
    });
  };
  const [nowMinutes, setNowMinutes] = useState(minutesNow);
  const scroller = useRef<HTMLDivElement>(null);
  const swipeFrom = useRef<{ x: number; y: number; left: number; max: number } | null>(null);

  const dateObj = parseDate(calendarDate);
  const todayStr = today();

  const chooseDate = (date: string) => {
    setCalendarDate(date);
    setBlockConflicts(null);
  };
  const shiftDay = (delta: number) => chooseDate(shiftDate(calendarDate, delta));
  const days = viewDays(calendarView, calendarDate);
  const manyDays = calendarView === "3day" || calendarView === "week";
  const step = viewStep(calendarView);
  // The days slide in from the side they came from. A change of view does not slide.
  const bodySlide = useSlide(days[0] ?? calendarDate, calendarView, () => drag.current?.active === true);
  // Phones, 3 days and week: the strip in the header shows the same days as the columns under it.
  const stripIsHead = manyDays && monthShown === null;
  const stripDays = stripIsHead ? days : weekOf(calendarDate);
  const headSlide = useSlide(monthShown ?? stripDays[0] ?? calendarDate, monthShown !== null ? "month" : stripIsHead ? calendarView : "week");
  /** Touch handlers that turn a sideways swipe into a step forward (1) or back (-1). */
  const swipeOn = (turn: (way: 1 | -1) => void) => ({
    onTouchStart: (e: TouchEvent) => {
      const t = e.touches.length === 1 ? e.touches[0] : undefined;
      const box = e.currentTarget as HTMLElement;
      swipeFrom.current = t ? { x: t.clientX, y: t.clientY, left: box.scrollLeft, max: box.scrollWidth - box.clientWidth } : null;
    },
    // A second finger, or a booking being dragged, is not a swipe.
    onTouchMove: (e: TouchEvent) => { if (e.touches.length > 1 || drag.current?.active) swipeFrom.current = null; },
    onTouchCancel: () => { swipeFrom.current = null; },
    onTouchEnd: (e: TouchEvent) => {
      const from = swipeFrom.current;
      swipeFrom.current = null;
      const to = e.changedTouches[0];
      if (from === null || to === undefined || drag.current?.active) return;
      const way = swipeTurn(to.clientX - from.x, to.clientY - from.y, {
        startX: from.x, width: window.innerWidth, scrollLeft: from.left, scrollMax: from.max,
      });
      if (way !== 0) turn(way);
    },
  });
  const swipeDays = swipeOn((way) => shiftDay(way * step));
  const ViewIcon = VIEW_ICONS[calendarView];
  const chooseView = (view: CalendarViewKind) => {
    setCalendarView(view);
    setShowViews(false);
    setBlockConflicts(null);
  };
  const openDay = (date: string) => {
    chooseDate(date);
    setCalendarView("day");
  };
  // One barber: every booking is theirs, so every booking gets their color.
  const colorOf = (staffId: number | null | undefined) =>
    solo?.color ?? staffLookup.find((s) => s.id === staffId)?.color ?? UNASSIGNED_COLOR;

  const dayStart = HOURS[0] * 60;
  const dayEnd = (HOURS[HOURS.length - 1] + 1) * 60;
  const totalMinutes = dayEnd - dayStart;
  const hourHeight = 64;
  const totalHeight = (totalMinutes / 60) * hourHeight;

  const openBlankBooking = () => {
    setDraftBooking(null);
    setShowCreate(true);
  };

  const openSlotBooking = (staffId: number | null, date: string, column: HTMLDivElement, clientY: number) => {
    const rect = column.getBoundingClientRect();
    const minutes = calendarSlotMinutes(clientY - rect.top, rect.height, dayStart, dayEnd);
    setDraftBooking({ staffId, date, startTime: formatCalendarTime(minutes) });
    setShowCreate(true);
  };

  const closeBooking = () => {
    setShowCreate(false);
    setDraftBooking(null);
  };

  const handleAddBlock = async (allowConflict = false) => {
    if (!blockStaff) return;
    setBlockConflicts(null);
    try {
      await addBlockedSlot({
        staff_id: parseInt(blockStaff),
        blocked_date: calendarDate,
        start_time: blockStart,
        end_time: blockEnd,
        reason: blockReason,
        ...(allowConflict ? { allow_conflict: true } : {}),
      });
      setError(null);
      setShowBlockForm(false);
      setBlockReason("");
    } catch (err) {
      const clashes = conflictsFrom(err);
      if (clashes) setBlockConflicts(clashes);
      else setError((err as Error).message);
    }
  };

  const clearBlockConflicts = () => setBlockConflicts(null);

  const toggleBlockForm = () => {
    setShowBlockForm(!showBlockForm);
    setBlockConflicts(null);
    setShowMenu(false);
  };
  const saveDaySheet = () => {
    // The sheet is for the picked day, even when more days are on screen.
    downloadDaySheet(
      calendarDate,
      calendarAppointments.filter((a) => a.scheduled_date === calendarDate),
      calendarBlocked.filter((b) => b.blocked_date === calendarDate),
    );
    setShowMenu(false);
  };

  const isToday = calendarDate === todayStr;
  const nowInHours = nowMinutes >= dayStart && nowMinutes <= dayEnd;
  const topOf = (minutes: number) => ((minutes - dayStart) / totalMinutes) * totalHeight;

  // Keep the "now" line moving.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMinutes(minutesNow()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Open each day near the useful part: an hour before now today, 8 AM on other days.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const from = isToday && calendarView === "day" ? Math.max(minutesNow() - 60, dayStart) : 8 * 60;
    // A drag that turned the day keeps its place.
    if (drag.current?.active) return;
    box.scrollTop = calendarView === "schedule" ? 0 : Math.max(0, topOf(Math.min(from, dayEnd)));
  }, [calendarDate, calendarView]);

  const onDay = calendarAppointments.filter((a) => a.scheduled_date === calendarDate);
  const blockedOnDay = calendarBlocked.filter((b) => b.blocked_date === calendarDate);
  let columns: Column[];
  if (manyDays) {
    // Several days: one column for each day, with everyone's bookings in it.
    columns = days.map((date) => ({
      key: `d-${date}`, date, staffId: solo?.id ?? null, color: UNASSIGNED_COLOR,
      name: parseDate(date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }),
      appointments: calendarAppointments.filter((a) => a.scheduled_date === date),
      blocked: calendarBlocked.filter((b) => b.blocked_date === date),
    }));
  } else if (solo) {
    // One barber: the whole day is theirs, so bookings with no barber sit in the same column.
    columns = [{ key: `s-${solo.id}`, date: calendarDate, staffId: solo.id, name: solo.name, color: solo.color, appointments: onDay, blocked: blockedOnDay }];
  } else {
    columns = staffLookup.map((member) => ({
      key: `s-${member.id}`, date: calendarDate, staffId: member.id, name: member.name, color: member.color,
      appointments: onDay.filter((a) => a.staff_id === member.id),
      blocked: blockedOnDay.filter((b) => b.staff_id === member.id),
    }));
    const unassigned = onDay.filter((a) => !a.staff_id || !staffLookup.some((s) => s.id === a.staff_id));
    if (unassigned.length > 0 || columns.length === 0) {
      columns.push({ key: "none", date: calendarDate, staffId: null, name: "Unassigned", color: UNASSIGNED_COLOR, appointments: unassigned, blocked: [] });
    }
  }
  // One barber needs no name above the day. A lone "Unassigned" column still says so.
  const showNames = !manyDays && (columns.length > 1 || columns[0]?.staffId === null);
  const showHead = manyDays || showNames;
  const agenda = calendarView === "schedule" ? agendaDays(days, calendarAppointments, calendarBlocked) : [];


  // Press and drag on the timeline, like Google Calendar: hold empty time to draw a new
  // stretch, hold an item to move it, hold its bottom edge to make it longer or shorter.
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const drag = useRef<Drag | null>(null);
  const [ghost, setGhostState] = useState<Ghost | null>(null);
  const ghostRef = useRef<Ghost | null>(null);
  const setGhost = (next: Ghost | null) => { ghostRef.current = next; setGhostState(next); };
  const lastPointer = useRef({ x: 0, y: 0 });
  const scrollTimer = useRef<number | null>(null);
  const flipTimer = useRef<number | null>(null);
  /** The edge the finger waits at: -1 left, 1 right, 0 none. */
  const flipSide = useRef(0);
  /** Which side edge the dragged item is held at, to light up its arrow. */
  const [edgeAt, setEdgeAt] = useState<-1 | 0 | 1>(0);
  /** A drag ends with a click on the same spot. This says until when to ignore it. */
  const ignoreClickUntil = useRef(0);
  // The window listeners stay the same from press to release, and call the newest code.
  const live = useRef({ move: (_: PointerEvent) => {}, up: (_: PointerEvent) => {}, cancel: (_: PointerEvent) => {}, tick: () => {}, flip: (_: -1 | 1) => {} });
  const listeners = useRef({
    move: (e: PointerEvent) => live.current.move(e),
    up: (e: PointerEvent) => live.current.up(e),
    cancel: (e: PointerEvent) => live.current.cancel(e),
  }).current;

  const timelineOf = (key: string) =>
    [...(scroller.current?.querySelectorAll<HTMLElement>("[data-calendar-column]") ?? [])].find((el) => el.dataset.calendarColumn === key) ?? null;

  const clearDrag = () => {
    const d = drag.current;
    if (d?.timer != null) window.clearTimeout(d.timer);
    if (scrollTimer.current !== null) { window.clearInterval(scrollTimer.current); scrollTimer.current = null; }
    if (flipTimer.current !== null) { window.clearTimeout(flipTimer.current); flipTimer.current = null; }
    flipSide.current = 0;
    drag.current = null;
    window.removeEventListener("pointermove", listeners.move);
    window.removeEventListener("pointerup", listeners.up);
    window.removeEventListener("pointercancel", listeners.cancel);
  };
  const stopDrag = () => { clearDrag(); setGhost(null); setEdgeAt(0); };

  /** Day view: which side edge a moved item is held at. */
  const sideAt = (d: Drag, x: number): -1 | 0 | 1 => {
    const box = scroller.current;
    if (!box || d.kind !== "move" || calendarView !== "day") return 0;
    const rect = box.getBoundingClientRect();
    return edgeSide(x, rect.left + HOURS_WIDTH, rect.right);
  };
  /** Starts or stops the wait before the day turns. */
  const watchEdge = (d: Drag, x: number) => {
    const side = sideAt(d, x);
    setEdgeAt(side);
    // The wait starts again when the finger leaves the edge, or jumps to the other one.
    if (side !== flipSide.current && flipTimer.current !== null) { window.clearTimeout(flipTimer.current); flipTimer.current = null; }
    flipSide.current = side;
    if (side !== 0 && flipTimer.current === null) {
      flipTimer.current = window.setTimeout(() => live.current.flip(side), FLIP_MS);
    }
  };

  const ghostAt = (d: Drag, x: number, y: number): Ghost | null => {
    let key = d.columnKey;
    if (d.kind === "move") {
      // Several days: the item can go to another day. One day: to another barber.
      for (const el of scroller.current?.querySelectorAll<HTMLElement>("[data-calendar-column]") ?? []) {
        const box = el.getBoundingClientRect();
        const column = columnsRef.current.find((c) => c.key === el.dataset.calendarColumn);
        if (column && x >= box.left && x < box.right && (manyDays || column.staffId !== null)) key = column.key;
      }
    }
    const el = timelineOf(key);
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const at = pointerMinutes(y - box.top, box.height, dayStart, dayEnd);
    const range = d.kind === "new" ? drawRange(d.grab, at, dayStart, dayEnd)
      : d.kind === "move" ? moveRange(at - d.grab, d.end - d.start, dayStart, dayEnd)
      : resizeRange(d.start, at, dayEnd);
    return {
      columnKey: key, itemKey: d.itemKey, kind: d.kind, ...range,
      label: d.appointment ? d.appointment.client_name || "Booking" : d.block ? d.block.reason || "Blocked" : "",
      color: d.appointment ? colorOf(d.appointment.staff_id) : null,
    };
  };

  const activateDrag = () => {
    const d = drag.current;
    if (!d || d.active) return;
    d.active = true;
    d.timer = null;
    if (d.touch) { try { navigator.vibrate?.(10); } catch { /* Not every phone can buzz. */ } }
    setGhost(ghostAt(d, lastPointer.current.x, lastPointer.current.y));
    // A finger held still at an edge sends no move, so check the edge here too.
    watchEdge(d, lastPointer.current.x);
  };

  // Phones: the header floats over the grid as glass. The grid needs to know how tall it is.
  const headBox = useRef<HTMLDivElement>(null);
  const [headHeight, setHeadHeight] = useState(0);
  useEffect(() => {
    const el = headBox.current;
    if (!el) return;
    const measure = () => setHeadHeight(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  /** How far to scroll on each tick while the pointer is held near the top or bottom edge. */
  const edgeStep = (d: Drag): number => {
    const box = scroller.current;
    if (!box) return 0;
    const rect = box.getBoundingClientRect();
    const y = lastPointer.current.y;
    const bottom = Math.min(rect.bottom, window.innerHeight - (d.touch ? 96 : 0)) - 48;
    return y > bottom ? 10 : y < rect.top + 80 + (showBlockForm ? 0 : headHeight) ? -10 : 0;
  };

  const failed = (err: unknown) => setError(err instanceof Error ? err.message : "That did not work. Try again.");
  /** Saves a drag. When the time is taken, it asks before going ahead anyway. */
  const saveDrag = async (attempt: (allowConflict: boolean) => Promise<void>, anyway: string) => {
    try {
      await attempt(false);
      setError(null);
    } catch (err) {
      const clashes = conflictsFrom(err);
      if (!clashes) { failed(err); return; }
      const text = clashes.length ? `Already there: ${clashes.map(describeConflict).join(", ")}.` : "Something else is already there.";
      ask({ title: "That time is not free", text, action: anyway, destructive: false, run: () => attempt(true) });
    }
  };

  const commitDrag = (d: Drag, g: Ghost) => {
    const column = columnsRef.current.find((c) => c.key === g.columnKey);
    if (!column) return;
    const start = formatCalendarTime(g.start);
    const end = formatCalendarTime(g.end);
    const range = formatRange(start, end);
    const dayName = parseDate(column.date).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
    const over = (allow: boolean) => (allow ? { allow_conflict: true } : {});

    if (d.kind === "new") {
      const book = () => {
        setDraftBooking({ staffId: column.staffId, date: column.date, startTime: start });
        setShowCreate(true);
      };
      const staffId = column.staffId;
      // Blocked time belongs to one barber. With no barber on the column, only a booking fits.
      if (staffId === null) { book(); return; }
      ask({
        title: range, text: `${dayName}. Add a booking, or block this time so clients cannot book it.`,
        action: "New booking", destructive: false, run: book,
        second: {
          action: "Block this time", plain: true,
          run: () => { void saveDrag((allow) => addBlockedSlot({ staff_id: staffId, blocked_date: column.date, start_time: start, end_time: end, reason: "", ...over(allow) }), "Block anyway"); },
        },
      });
      return;
    }

    const otherColumn = g.columnKey !== d.columnKey;
    const moved = otherColumn || column.date !== d.date;
    if (!moved && g.start === d.start && g.end === d.end) return;
    // An item that is not on a slot line (10:07) and was only held, not moved, keeps its time.
    const held = moveRange(d.start, d.end - d.start, dayStart, dayEnd);
    if (!moved && d.kind === "move" && g.start === held.start && g.end === held.end) return;
    const toStaff = !manyDays && otherColumn && column.staffId !== null ? { staff_id: column.staffId } : {};

    if (d.appointment) {
      const apt = d.appointment;
      if (d.kind === "resize") {
        void saveDrag((allow) => updateAppointment(apt.id, { end_time: end, ...over(allow) }), "Change anyway");
        return;
      }
      ask({
        title: `Move ${apt.client_name || "this booking"}?`,
        text: `New time: ${dayName}, ${range}. The client may get a text about it.`,
        action: "Move", destructive: false,
        run: () => { void saveDrag((allow) => updateAppointment(apt.id, { scheduled_date: column.date, start_time: start, end_time: end, ...toStaff, ...over(allow) }), "Move anyway"); },
      });
      return;
    }

    const block = d.block;
    if (!block) return;
    const ruleId = block.rule_id;
    if (ruleId) {
      ask({
        title: "Change this repeating block?",
        text: `Only this day changes. It becomes ${dayName}, ${range}. The other weeks stay the same.`,
        action: "Change this day", destructive: false,
        run: () => { void saveDrag((allow) => moveBlockRuleDay(ruleId, { date: block.blocked_date, blocked_date: column.date, start_time: start, end_time: end, ...toStaff, ...over(allow) }), "Change anyway"); },
      });
      return;
    }
    void saveDrag(
      (allow) => updateBlockedSlot(block.id, { blocked_date: column.date, start_time: start, end_time: end, ...toStaff, ...over(allow) }),
      d.kind === "move" ? "Move anyway" : "Change anyway",
    );
  };

  live.current = {
    move: (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointerId) return;
      lastPointer.current = { x: e.clientX, y: e.clientY };
      if (!d.active) {
        const far = Math.hypot(e.clientX - d.x, e.clientY - d.y);
        // A finger that moves before the long press is scrolling. A mouse starts after a few pixels.
        if (d.touch) { if (far > 10) stopDrag(); return; }
        if (far < 5) return;
        activateDrag();
        return;
      }
      setGhost(ghostAt(d, e.clientX, e.clientY));
      watchEdge(d, e.clientX);
      if (edgeStep(d) !== 0 && scrollTimer.current === null) scrollTimer.current = window.setInterval(() => live.current.tick(), 16);
    },
    tick: () => {
      const d = drag.current;
      const box = scroller.current;
      const step = d?.active && box ? edgeStep(d) : 0;
      if (!d || !box || step === 0) {
        if (scrollTimer.current !== null) { window.clearInterval(scrollTimer.current); scrollTimer.current = null; }
        return;
      }
      const before = box.scrollTop;
      box.scrollTop = before + step;
      if (box.scrollTop !== before) setGhost(ghostAt(d, lastPointer.current.x, lastPointer.current.y));
    },
    flip: (side) => {
      flipTimer.current = null;
      const d = drag.current;
      if (!d?.active || sideAt(d, lastPointer.current.x) !== side) return;
      if (d.touch) { try { navigator.vibrate?.(10); } catch { /* Not every phone can buzz. */ } }
      shiftDay(side);
      // Still held there: the day after that comes next, a little slower.
      flipTimer.current = window.setTimeout(() => live.current.flip(side), FLIP_AGAIN_MS);
    },
    up: (e) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const g = ghostRef.current;
      stopDrag();
      if (!d.active || !g) return;
      ignoreClickUntil.current = Date.now() + 500;
      commitDrag(d, g);
    },
    cancel: (e) => {
      if (drag.current && e.pointerId === drag.current.pointerId) stopDrag();
    },
  };

  const beginDrag = (
    event: PointerEvent, column: Column,
    item?: { key: string; appointment: Appointment | null; block: BlockedSlot | null; start: number; end: number },
  ) => {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    // A phone can lose the end of a touch. A new touch then clears the old one, so nothing stays stuck.
    if (drag.current) { if (drag.current.pointerId === event.pointerId) return; stopDrag(); }
    const el = timelineOf(column.key);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const at = pointerMinutes(event.clientY - rect.top, rect.height, dayStart, dayEnd);
    let kind: Drag["kind"] = "new";
    if (item) {
      if (item.appointment && FIXED_STATUSES.includes(item.appointment.status)) return;
      if (item.start < dayStart || item.end > dayEnd || item.end <= item.start) return;
      // The bottom edge makes it longer or shorter. The rest of it moves it.
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
      kind = event.clientY > box.bottom - Math.min(18, box.height / 3) ? "resize" : "move";
    }
    const touch = event.pointerType !== "mouse";
    lastPointer.current = { x: event.clientX, y: event.clientY };
    drag.current = {
      kind, touch, pointerId: event.pointerId, x: event.clientX, y: event.clientY, active: false,
      timer: touch ? window.setTimeout(activateDrag, LONG_PRESS_MS) : null,
      columnKey: column.key, date: column.date, itemKey: item?.key ?? null, appointment: item?.appointment ?? null, block: item?.block ?? null,
      start: item?.start ?? at, end: item?.end ?? at, grab: item && kind === "move" ? at - item.start : at,
    };
    window.addEventListener("pointermove", listeners.move);
    window.addEventListener("pointerup", listeners.up);
    window.addEventListener("pointercancel", listeners.cancel);
  };

  // While something is being dragged, the page under the finger must not scroll.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const hold = (e: TouchEvent) => { if (drag.current?.active && e.cancelable) e.preventDefault(); };
    box.addEventListener("touchmove", hold, { passive: false });
    return () => box.removeEventListener("touchmove", hold);
  }, [calendarView]);
  useEffect(() => clearDrag, []);

  const longDate = dateObj.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" });
  const shownLabel = calendarView === "day" ? longDate : rangeLabel(days);
  const stepName = calendarView === "day" ? "day" : calendarView === "3day" ? "3 days" : "week";
  const monthOf = (date: string) => {
    const d = parseDate(date);
    const sameYear = d.getFullYear() === parseDate(todayStr).getFullYear();
    return d.toLocaleDateString("en-US", sameYear ? { month: "long" } : { month: "long", year: "numeric" });
  };

  const stripCols = { gridTemplateColumns: `repeat(${stripDays.length}, minmax(0, 1fr))` };

  const dayButton = (date: string, faded = false) => {
    const selected = date === calendarDate;
    const current = date === todayStr;
    return (
      <button
        key={date}
        type="button"
        aria-label={parseDate(date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        aria-current={selected ? "date" : undefined}
        onClick={() => { chooseDate(date); setMonthShown(null); }}
        className="flex h-11 items-center justify-center focus-visible:outline-none"
      >
        <span className={cn(
          "flex h-9 w-9 items-center justify-center rounded-full text-base tabular-nums transition-colors",
          selected && current && "bg-primary font-semibold text-primary-foreground",
          selected && !current && "bg-foreground font-semibold text-background",
          !selected && current && "font-semibold text-primary",
          !selected && !current && faded && "text-muted-foreground/70",
        )}>{parseDate(date).getDate()}</span>
      </button>
    );
  };

  // The list and the time grid start behind the header, so bookings blur as they scroll under it.
  // The header days sit over the columns, so the lines under the glass line up with them.
  const UNDER_HEAD = showBlockForm ? "" : "-mt-[var(--cal-head)] pt-[var(--cal-head)]";

  return (
    <div className="flex h-full min-w-0 flex-col md:gap-4 md:p-6" style={{ "--cal-head": `${headHeight}px` }}>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{shownLabel}</p>

      {/* Phones: the month, a jump to today, and a week to tap through. */}
      <div ref={headBox} className="glass-bar relative z-50 shrink-0 md:hidden">
        <div className="flex items-center gap-1 px-2 pt-2">
          <h1 className="min-w-0 flex-1">
            <button
              type="button"
              aria-expanded={monthShown !== null}
              aria-controls="calendar-month"
              onClick={() => setMonthShown(monthShown === null ? shiftMonth(calendarDate, 0) : null)}
              className="flex h-11 items-center gap-1 rounded-full px-3 text-xl font-semibold tracking-tight active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <CalendarDaysIcon className="h-5 w-5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{monthOf(monthShown ?? calendarDate)}</span>
              <ChevronDownIcon className={cn("h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform", monthShown !== null && "rotate-180")} aria-hidden="true" />
            </button>
          </h1>
          <button
            type="button"
            aria-label="Go to today"
            title="Today"
            onClick={() => { chooseDate(todayStr); setMonthShown(null); }}
            className="flex h-11 w-11 items-center justify-center rounded-full active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-md border-2 border-foreground text-[11px] font-semibold leading-none tabular-nums" aria-hidden="true">
              {parseDate(todayStr).getDate()}
            </span>
          </button>
          <div className="relative">
            <button
              type="button"
              aria-label={`Change view. Now showing ${CALENDAR_VIEWS.find((v) => v.key === calendarView)?.label ?? "Day"}`}
              title="Change view"
              aria-expanded={showViews}
              onClick={() => { setShowViews(!showViews); setShowMenu(false); }}
              className="flex h-11 w-11 items-center justify-center rounded-full active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ViewIcon className="h-5 w-5" aria-hidden="true" />
            </button>
            {showViews && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowViews(false)} aria-hidden="true" />
                <div role="menu" aria-label="Calendar view" className="absolute right-0 top-12 z-50 w-48 overflow-hidden rounded-2xl glass-thick py-1">
                  {CALENDAR_VIEWS.map((view) => {
                    const Icon = VIEW_ICONS[view.key];
                    const on = view.key === calendarView;
                    return (
                      <button key={view.key} type="button" role="menuitemradio" aria-checked={on} onClick={() => chooseView(view.key)} className="flex min-h-12 w-full items-center gap-3 px-4 text-left font-medium active:bg-muted">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        <span className="flex-1">{view.label}</span>
                        {on && <CheckIcon className="h-4 w-4 text-primary" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <div className="relative">
            <button
              type="button"
              aria-label="More actions"
              aria-expanded={showMenu}
              onClick={() => { setShowMenu(!showMenu); setShowViews(false); }}
              className="flex h-11 w-11 items-center justify-center rounded-full active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <EllipsisHorizontalIcon className="h-5 w-5" aria-hidden="true" />
            </button>
            {showMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} aria-hidden="true" />
                <div className="absolute right-0 top-12 z-50 w-48 overflow-hidden rounded-2xl glass-thick py-1">
                  <button type="button" onClick={toggleBlockForm} className="flex min-h-12 w-full items-center gap-3 px-4 text-left font-medium active:bg-muted">
                    <NoSymbolIcon className="h-4 w-4" aria-hidden="true" /> Block time
                  </button>
                  <button type="button" onClick={saveDaySheet} className="flex min-h-12 w-full items-center gap-3 px-4 text-left font-medium active:bg-muted">
                    <ArrowDownTrayIcon className="h-4 w-4" aria-hidden="true" /> Day sheet
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div id="calendar-month" className={cn("overflow-x-clip pb-1.5", stripIsHead ? "pl-14" : "px-2")}>
          {!stripIsHead && (
            <div className="grid grid-cols-7 text-center text-xs font-medium text-muted-foreground" aria-hidden="true">
              {DAY_LETTERS.map((letter, index) => <span key={index} className="py-1">{letter}</span>)}
            </div>
          )}
          <div ref={headSlide}>
            {monthShown === null ? (
              // One box for each day shown, so each day sits over its own column.
              <div {...swipeOn((way) => shiftDay(way * step))}>
                {stripIsHead && (
                  <div className="grid text-center text-xs font-medium text-muted-foreground" style={stripCols} aria-hidden="true">
                    {stripDays.map((date) => <span key={date} className={cn("py-1", date === todayStr && "text-primary")}>{DAY_LETTERS[parseDate(date).getDay()]}</span>)}
                  </div>
                )}
                <div className="grid" style={stripCols}>
                  {stripDays.map((date) => dayButton(date))}
                </div>
              </div>
            ) : (
              <div {...swipeOn((way) => setMonthShown(shiftMonth(monthShown, way)))}>
                {monthGrid(monthShown).map((week) => (
                  <div key={week[0]} className="grid grid-cols-7">
                    {week.map((date) => dayButton(date, date.slice(0, 7) !== monthShown.slice(0, 7)))}
                  </div>
                ))}
              </div>
            )}
          </div>
          {monthShown !== null && (
            <>
              <div className="flex items-center justify-between pt-1">
                <button type="button" aria-label="Previous month" onClick={() => setMonthShown(shiftMonth(monthShown, -1))} className="flex h-11 w-11 items-center justify-center rounded-full active:bg-muted">
                  <ChevronLeftIcon className="h-5 w-5" aria-hidden="true" />
                </button>
                <button type="button" aria-label="Next month" onClick={() => setMonthShown(shiftMonth(monthShown, 1))} className="flex h-11 w-11 items-center justify-center rounded-full active:bg-muted">
                  <ChevronRightIcon className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Wide screens: a toolbar. */}
      <div className="hidden shrink-0 flex-wrap items-center justify-between gap-3 md:flex">
        <div className="flex items-center gap-3">
          <h1 className="text-[1.65rem] font-medium leading-tight tracking-tight">Calendar</h1>
          <Button variant="outline" size="sm" className="h-11" onClick={() => chooseDate(todayStr)}>Today</Button>
          <div role="group" aria-label="Calendar view" className="glass flex h-11 items-center rounded-full p-1">
            {CALENDAR_VIEWS.map((view) => (
              <button
                key={view.key}
                type="button"
                aria-pressed={view.key === calendarView}
                onClick={() => chooseView(view.key)}
                className={cn(
                  "h-full rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  view.key === calendarView ? "bg-card text-foreground shadow-chip" : "text-muted-foreground hover:text-foreground",
                )}
              >{view.label}</button>
            ))}
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Previous ${stepName}`} onClick={() => shiftDay(-step)}>
            <ChevronLeftIcon className="h-4 w-4" />
          </Button>
          <span className="min-w-[200px] text-center text-sm font-semibold">{shownLabel}</span>
          <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Next ${stepName}`} onClick={() => shiftDay(step)}>
            <ChevronRightIcon className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="h-11" aria-expanded={showBlockForm} aria-controls="calendar-block-time" onClick={toggleBlockForm}>
            <NoSymbolIcon className="h-3.5 w-3.5" /> Block time
          </Button>
          <Button variant="outline" size="sm" className="h-11" onClick={saveDaySheet}>
            <ArrowDownTrayIcon className="h-3.5 w-3.5" /> Day sheet
          </Button>
          <Button size="sm" className="h-11" onClick={openBlankBooking}>
            <PlusIcon className="h-3.5 w-3.5" /> New booking
          </Button>
        </div>
      </div>

      {showBlockForm && (
        <Card id="calendar-block-time" className="mx-3 my-3 shrink-0 md:m-0">
          <CardContent className="grid grid-cols-2 items-end gap-3 p-4 sm:grid-cols-4 xl:flex xl:flex-wrap">
            {calendarView !== "day" && <p className="col-span-2 text-sm font-medium sm:col-span-4 xl:basis-full">Block time on {longDate}</p>}
            {!solo && (
              <div className="col-span-2 min-w-0 space-y-1 xl:w-48">
                <Label htmlFor="block-staff" className="text-xs">Staff</Label>
                <select id="block-staff" className="h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-base md:text-sm" value={blockStaff} onChange={(e) => { setBlockStaff((e.target as HTMLSelectElement).value); clearBlockConflicts(); }}>
                  <option value="">Select staff...</option>
                  {staffLookup.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            )}
            <div className="min-w-0 space-y-1 xl:w-28">
              <Label htmlFor="block-start" className="text-xs">Start</Label>
              <Input id="block-start" type="time" className="h-11 w-full min-w-0" value={blockStart} onChange={(e) => { setBlockStart((e.target as HTMLInputElement).value); clearBlockConflicts(); }} />
            </div>
            <div className="min-w-0 space-y-1 xl:w-28">
              <Label htmlFor="block-end" className="text-xs">End</Label>
              <Input id="block-end" type="time" className="h-11 w-full min-w-0" value={blockEnd} onChange={(e) => { setBlockEnd((e.target as HTMLInputElement).value); clearBlockConflicts(); }} />
            </div>
            <div className="col-span-2 min-w-0 space-y-1 xl:flex-1">
              <Label htmlFor="block-reason" className="text-xs">Reason</Label>
              <Input id="block-reason" className="h-11" placeholder="e.g. Lunch break" value={blockReason} onChange={(e) => setBlockReason((e.target as HTMLInputElement).value)} />
            </div>
            {blockConflicts && (
              <div role="alert" className="col-span-2 flex min-w-0 gap-2.5 rounded-md border border-warning-border bg-warning-soft p-3 text-sm sm:col-span-4 xl:basis-full">
                <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 flex-shrink-0 text-warning" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">{solo ? "You are not free then." : `${staffLookup.find((s) => String(s.id) === blockStaff)?.name ?? "That staff member"} is not free then.`}</p>
                  <ul className="text-muted-foreground">
                    {blockConflicts.map((conflict, index) => <li key={index}>{describeConflict(conflict)}</li>)}
                  </ul>
                  <p className="text-muted-foreground">{solo ? "Choose another time, or block it anyway." : "Choose another time or staff member, or block it anyway."}</p>
                </div>
              </div>
            )}
            {blockConflicts && <Button type="button" variant="outline" size="sm" className="col-span-2 h-11 sm:col-span-1" onClick={() => handleAddBlock(true)}>Block anyway</Button>}
            <Button size="sm" className="col-span-2 h-11 sm:col-span-1" onClick={() => handleAddBlock()}>Add block</Button>
          </CardContent>
        </Card>
      )}

      {showCreate && (
        <CreateAppointment
          onClose={closeBooking}
          defaultDate={draftBooking?.date ?? calendarDate}
          defaultStaffId={draftBooking?.staffId}
          defaultStartTime={draftBooking?.startTime}
        />
      )}

      {calendarView === "schedule" ? (
      <div ref={scroller} className={cn(UNDER_HEAD, "isolate min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden md:min-h-80 md:rounded-[1.25rem] md:border md:border-hairline md:bg-card md:shadow-soft")} role="region" aria-label="Schedule" tabIndex={0} {...swipeDays}>
        <div className="overflow-x-clip">
        <div ref={bodySlide}>
        {agenda.length === 0 ? (
          <p className="px-4 py-12 text-center text-muted-foreground">
            {isToday ? `No bookings in the next ${SCHEDULE_DAYS} days.` : `No bookings in these ${SCHEDULE_DAYS} days.`}
          </p>
        ) : (
          <ul className="pb-[calc(env(safe-area-inset-bottom)+6.5rem+var(--tolly-bar,0rem)+var(--bleed,0rem))] md:pb-3">
            {agenda.flatMap((day, index) => {
              const d = parseDate(day.date);
              const before = index > 0 ? agenda[index - 1].date.slice(0, 7) : null;
              const current = day.date === todayStr;
              const rows = [];
              if (before !== day.date.slice(0, 7)) {
                rows.push(<li key={`m-${day.date}`} className="px-4 pb-1 pt-4 text-sm font-semibold">{monthOf(day.date)}</li>);
              }
              rows.push(
                <li key={day.date} className="flex gap-2 px-2 py-2">
                  <button
                    type="button"
                    aria-label={`Open ${d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}`}
                    onClick={() => openDay(day.date)}
                    className="flex h-12 w-12 flex-shrink-0 flex-col items-center justify-center rounded-xl active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className={cn("text-xs font-medium", current ? "text-primary" : "text-muted-foreground")}>{d.toLocaleDateString("en-US", { weekday: "short" })}</span>
                    <span className={cn("flex h-7 w-7 items-center justify-center rounded-full text-base tabular-nums", current && "bg-primary font-semibold text-primary-foreground")}>{d.getDate()}</span>
                  </button>
                  <ul className="min-w-0 flex-1 space-y-1.5">
                    {day.items.map((item) => {
                      if (item.kind === "block") {
                        return (
                          <li key={`b-${item.block.id}`} className="flex min-h-12 items-center gap-2 rounded-lg bg-muted py-1.5 pl-3 pr-1 text-muted-foreground">
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="truncate text-sm font-medium">{item.block.reason || "Blocked"}</span>
                              <span className="text-xs">{formatRange(item.block.start_time, item.block.end_time)}</span>
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove blocked time: ${item.block.reason || "Blocked"}`}
                              className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full hover:bg-press active:bg-press"
                              onClick={() => unblock(item.block)}
                            >
                              <XMarkIcon className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </li>
                        );
                      }
                      const apt = item.booking;
                      const color = colorOf(apt.staff_id);
                      const services = apt.appointment_services?.map((s) => s.service_name).filter(Boolean).join(", ");
                      return (
                        <li key={`a-${apt.id}`}>
                          <button
                            type="button"
                            onClick={() => navigate(`/appointments/${apt.id}`)}
                            className="flex min-h-12 w-full flex-col justify-center rounded-lg px-3 py-1.5 text-left leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                            style={{ backgroundColor: color, color: inkOn(color) }}
                          >
                            <span className="truncate text-sm font-semibold">{apt.client_name}</span>
                            <span className="truncate text-xs opacity-90">{formatRange(apt.start_time, apt.end_time)}{services ? `, ${services}` : ""}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </li>,
              );
              return rows;
            })}
          </ul>
        )}
        </div>
        </div>
      </div>
      ) : (
      <div ref={scroller} className={cn(UNDER_HEAD, "isolate flex min-h-0 min-w-0 flex-1 overflow-auto md:min-h-80 md:rounded-[1.25rem] md:border md:border-hairline md:bg-card md:shadow-soft")} role="region" aria-label="Schedule" tabIndex={0} {...swipeDays}>
        {/* Hour labels. Each one sits on its line. */}
        <div className={cn("sticky left-0 z-40 h-max min-h-full w-14 flex-shrink-0 bg-card/95 backdrop-blur-sm md:bg-card md:backdrop-blur-none", UNDER_BARS)}>
          {showHead && <div className={cn("glass-row sticky top-0 z-10 md:bg-background", manyDays ? "h-14" : "h-9", stripIsHead && "hidden md:block")} />}
          <div className="h-3" />
          {/* As tall as the day columns, so its background ends where theirs does. */}
          <div style={{ height: totalHeight }}>
            {HOURS.map((h) => (
              <div key={h} className="pr-2 text-right text-xs leading-none text-muted-foreground" style={{ height: hourHeight }}>
                <span className="relative -top-1.5">{formatHour(h)}</span>
              </div>
            ))}
          </div>
          <div className={END_ROOM} />
        </div>

        {/* The outer box cuts off the days while they slide, so the page does not grow sideways. */}
        <div className="flex h-max min-h-full flex-1 overflow-x-clip">
        <div ref={bodySlide} className="flex min-h-full flex-1">
          {columns.map((column, index) => (
            <div key={column.key} className={cn("flex flex-1 flex-col border-l border-border/70", UNDER_BARS, manyDays ? "min-w-0 basis-0 md:min-w-[110px]" : "min-w-[9.5rem] md:min-w-[180px]")}>
              {manyDays && (
                <button
                  type="button"
                  aria-label={`Open ${column.name}`}
                  onClick={() => openDay(column.date)}
                  className={cn("glass-row sticky top-0 z-30 h-14 flex-shrink-0 flex-col items-center justify-center border-b border-border/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", stripIsHead ? "hidden md:flex" : "flex")}
                >
                  <span className={cn("text-xs font-medium", column.date === todayStr ? "text-primary" : "text-muted-foreground")}>{parseDate(column.date).toLocaleDateString("en-US", { weekday: "short" })}</span>
                  <span className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full text-sm tabular-nums",
                    column.date === todayStr && "bg-primary font-semibold text-primary-foreground",
                    column.date !== todayStr && column.date === calendarDate && "bg-foreground font-semibold text-background",
                  )}>{parseDate(column.date).getDate()}</span>
                </button>
              )}
              {showNames && (
                <div className="glass-row sticky top-0 z-30 flex h-9 flex-shrink-0 items-center justify-center gap-1.5 border-b border-border/60 px-2">
                  <span className="inline-block h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: column.color }} aria-hidden="true" />
                  <span className={cn("truncate text-sm font-medium", column.staffId === null && "text-muted-foreground")}>{column.name}</span>
                </div>
              )}
              <div className="h-3 flex-shrink-0" />
              <div
                data-calendar-column={column.key}
                className="relative shrink-0 cursor-crosshair select-none [-webkit-touch-callout:none]"
                style={{ height: totalHeight }}
                aria-label={`${column.name} schedule. Tap empty time to add a booking. Press and hold to draw a time. Drag a booking or a block to move it.`}
                onPointerDown={(event) => {
                  if (!(event.target as HTMLElement).closest("[data-calendar-item]")) beginDrag(event, column);
                }}
                onContextMenu={(event) => { if (drag.current) event.preventDefault(); }}
                onClickCapture={(event) => {
                  if (Date.now() < ignoreClickUntil.current) { event.stopPropagation(); event.preventDefault(); }
                }}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest("[data-calendar-item]")) return;
                  openSlotBooking(column.staffId, column.date, event.currentTarget, event.clientY);
                }}
              >
                {HOURS.map((h) => (
                  <div key={h} className="absolute left-0 right-0 border-t border-border/70" style={{ top: topOf(h * 60) }} />
                ))}
                <div className="absolute left-0 right-0 border-t border-border/70" style={{ top: totalHeight }} />

                {nowInHours && column.date === todayStr && (
                  <div className="pointer-events-none absolute left-0 right-0 z-30 h-0.5 -translate-y-1/2 bg-danger" style={{ top: topOf(nowMinutes) }} aria-hidden="true">
                    {(manyDays || index === 0) && <span className="absolute left-0 -top-[5px] h-3 w-3 rounded-full bg-danger" />}
                  </div>
                )}

                {ghost && ghost.columnKey === column.key && ghost.kind === "move" && (
                  <div
                    className={cn("pointer-events-none absolute left-1 right-1 z-40 overflow-hidden rounded-[6px] px-2 py-1 text-xs leading-tight shadow-lg ring-2 ring-primary", !ghost.color && "bg-muted text-muted-foreground")}
                    style={{
                      top: topOf(ghost.start), height: Math.max(topOf(ghost.end) - topOf(ghost.start), 26),
                      ...(ghost.color ? { backgroundColor: ghost.color, color: inkOn(ghost.color) } : {}),
                    }}
                    aria-hidden="true"
                  >
                    {topOf(ghost.end) - topOf(ghost.start) < 44 ? (
                      <div className="truncate"><span className="font-semibold">{ghost.label}</span> {formatRange(formatCalendarTime(ghost.start), formatCalendarTime(ghost.end))}</div>
                    ) : (
                      <>
                        <div className="truncate text-sm font-semibold">{ghost.label}</div>
                        <div className="truncate font-medium">{formatRange(formatCalendarTime(ghost.start), formatCalendarTime(ghost.end))}</div>
                      </>
                    )}
                  </div>
                )}
                {ghost && ghost.columnKey === column.key && ghost.kind !== "move" && (
                  <div
                    className="pointer-events-none absolute left-0.5 right-0.5 z-40 overflow-hidden rounded-[6px] border-2 border-primary bg-primary/15 px-1.5 py-0.5 text-xs font-semibold leading-4 whitespace-nowrap text-foreground"
                    style={{ top: topOf(ghost.start), height: Math.max(topOf(ghost.end) - topOf(ghost.start), 24) }}
                    aria-hidden="true"
                  >
                    {formatRange(formatCalendarTime(ghost.start), formatCalendarTime(ghost.end))}
                  </div>
                )}

                {layOutColumn(column.appointments, column.blocked, dayStart).map((item) => {
                  const top = (item.start / totalMinutes) * totalHeight;
                  const height = ((item.end - item.start) / totalMinutes) * totalHeight;
                  const lane = laneStyle(item.lane, item.lanes, manyDays ? 1 : 4);
                  const lifted = ghost?.itemKey === item.key;
                  const grip = (event: PointerEvent) => {
                    if ((event.target as HTMLElement).closest("[data-no-drag]")) return;
                    beginDrag(event, column, { key: item.key, appointment: item.appointment, block: item.block, start: item.start + dayStart, end: item.end + dayStart });
                  };
                  // A small bar on the bottom edge: pull it to change the length.
                  const edge = height >= 40 && (
                    <span className="absolute inset-x-0 bottom-0 flex h-2.5 cursor-ns-resize items-center justify-center" aria-hidden="true">
                      <span className="h-1 w-6 rounded-full bg-current opacity-40" />
                    </span>
                  );

                  if (item.block) {
                    const block = item.block;
                    return (
                      <div
                        key={item.key}
                        data-calendar-item
                        title={block.reason || "Blocked"}
                        onPointerDown={grip}
                        className={cn("absolute z-10 flex cursor-grab items-start justify-between gap-1 overflow-hidden rounded-[6px] bg-muted py-1 text-xs font-medium text-muted-foreground", manyDays ? "px-1" : "px-2", lifted && "opacity-40")}
                        style={{
                          ...lane, top: top + 1, height: Math.max(height - 2, 22),
                          backgroundImage: "repeating-linear-gradient(135deg, transparent 0 6px, var(--press) 6px 7px)",
                        }}
                      >
                        <span className="truncate">{block.reason || "Blocked"}</span>
                        {!manyDays && (
                        <button
                          type="button"
                          data-no-drag
                          aria-label={`Remove blocked time: ${block.reason || "Blocked"}`}
                          className="-mr-1 -mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full hover:bg-press active:bg-press"
                          onClick={(e) => { e.stopPropagation(); unblock(block); }}
                        >
                          <XMarkIcon className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        )}
                        {edge}
                      </div>
                    );
                  }

                  const apt = item.appointment!;
                  const services = apt.appointment_services?.map((s) => s.service_name).filter(Boolean).join(", ");
                  const range = formatRange(apt.start_time, apt.end_time);
                  const price = `$${apt.total_price.toFixed(2)}`;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      data-calendar-item
                      onPointerDown={grip}
                      className={cn("absolute z-20 overflow-hidden rounded-[6px] py-1 text-left leading-tight transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1", manyDays ? "px-1 md:px-2" : "px-2", FIXED_STATUSES.includes(apt.status) ? "cursor-pointer" : "cursor-grab", lifted && "opacity-40")}
                      style={{ ...lane, top: top + 1, height: Math.max(height - 2, 26), backgroundColor: colorOf(apt.staff_id), color: inkOn(colorOf(apt.staff_id)) }}
                      onClick={() => navigate(`/appointments/${apt.id}`)}
                      title={`${range} ${apt.client_name ?? ""}`}
                    >
                      {height < 44 ? (
                        <div className="truncate text-xs"><span className="font-semibold">{apt.client_name}</span> {range}</div>
                      ) : (
                        <>
                          <div className="truncate text-sm font-semibold">{apt.client_name}</div>
                          <div className="truncate text-xs opacity-90">{range}</div>
                          {services && height > 60 && <div className="truncate text-xs opacity-90">{services}</div>}
                          {height > 76 && <div className="text-xs font-medium opacity-90">{price}</div>}
                        </>
                      )}
                      {!FIXED_STATUSES.includes(apt.status) && edge}
                    </button>
                  );
                })}
              </div>
              <div className={END_ROOM} />
            </div>
          ))}
        </div>
        </div>
      </div>
      )}

      {/* Day view, while an item is moved: hold it at a side to turn the day. */}
      {ghost?.kind === "move" && calendarView === "day" && (() => {
        const rect = scroller.current?.getBoundingClientRect();
        if (!rect) return null;
        const top = (Math.max(rect.top, 0) + Math.min(rect.bottom, window.innerHeight)) / 2 - 28;
        const arrow = (side: -1 | 1) => (
          <span
            className={cn("pointer-events-none fixed z-50 flex h-14 w-9 items-center justify-center rounded-full print:hidden", edgeAt === side ? "bg-primary text-primary-foreground shadow-lg" : "glass-thick text-muted-foreground")}
            style={{ top, left: side === -1 ? rect.left + HOURS_WIDTH + 4 : rect.right - 40 }}
            aria-hidden="true"
          >
            {side === -1 ? <ChevronLeftIcon className="h-5 w-5" /> : <ChevronRightIcon className="h-5 w-5" />}
          </span>
        );
        return <>{arrow(-1)}{arrow(1)}</>;
      })()}

      {/* Phones: one square button to book. */}
      {!showCreate && (
        <button
          type="button"
          aria-label="New booking"
          title="New booking"
          onClick={openBlankBooking}
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+5.5rem+var(--tolly-bar,0rem))] right-4 z-20 flex h-14 w-14 items-center justify-center rounded-2xl glass-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:hidden print:hidden"
        >
          <PlusIcon className="h-6 w-6" aria-hidden="true" />
        </button>
      )}
      {sheet}
    </div>
  );
}
