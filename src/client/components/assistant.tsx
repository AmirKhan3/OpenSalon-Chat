import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { ArrowUpIcon, Bars3BottomLeftIcon, ChatBubbleLeftRightIcon, PencilSquareIcon, PlusIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { cn } from "@/lib/utils";
import { boldParts, dialOrder, dialStep, dialTurn, plainPreview, startsNewMoment, swipeEnd, swipeKind, tidyChatText, tollyHints } from "@/lib/phone-nav";
import { chatLogin, recallChat, rememberChat, sameData } from "@/lib/chat-cache";
import type { Widget } from "../../server/widgets";
import { ChatWidgets } from "./chat-widgets";
import { chatTime, type ChatMessage } from "./inbox";
import { TollyInput } from "./tolly-input";

interface AssistantChat { id: number; title: string; agent_name: string; configured: boolean; thinking: boolean; messages: (ChatMessage & { widgets?: Widget[] })[] }
interface ChatRow { id: number; title: string; main: boolean; preview: string; last_message_at: string | null; thinking: boolean; unread: boolean }
interface ChatList { agent_name: string; configured: boolean; threads: ChatRow[] }

const IDEAS = [
  "Add a new service", "What do I have tomorrow?", "Who is my first client today?", "What times are open on Friday for a haircut?"];

const MAIN = "/api/assistant";
const PHONE = "(max-width: 767px)";

/**
 * The barber's private chats with the assistant. Clients never see them.
 * With no `id` this is the main chat: one chat that is always there.
 * With an `id` it is a side chat, and `new` is a side chat that is not started yet.
 * On a phone the chats sit on a dial: a swipe to the right brings a new chat, a swipe to the left the next chat in the list.
 * The list of chats lies under the chat, and the list button slides the chat aside to show it.
 * On a wide screen the list stands beside the chat. `onBook` opens the booking form.
 */
export function AssistantPage({ id, navigate, onBook }: { id?: string | null; navigate: (to: string) => void; onBook?: () => void }) {
  // The last list shows at once, so opening the drawer never waits for the server.
  const [list, setList] = useState<ChatList | null>(() => recallChat<ChatList>("list"));
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  const pane = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    const media = window.matchMedia(PHONE);
    const change = () => { setPhone(media.matches); if (!media.matches) setOpen(false); };
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);

  const read = async () => {
    try {
      const asked = chatLogin();
      const next = await api<ChatList>("GET", "/api/assistant/threads");
      rememberChat("list", next, asked);
      // The same list again: nothing to draw.
      if (alive.current) setList((old) => (sameData(old, next) ? old : next));
    } catch {
      // The list is tried again on the next turn. The open chat shows its own errors.
    }
  };

  const working = list?.threads.some((t) => t.thinking) ?? false;
  useEffect(() => {
    read();
    // Look often while the assistant works, rarely when it is idle.
    const timer = window.setInterval(read, working ? 1500 : 10000);
    return () => window.clearInterval(timer);
  }, [working]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape closes the list.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  const name = list?.agent_name ?? "Assistant";
  const rows = list?.threads ?? [];
  const main = rows.find((t) => t.main);
  const current = id ?? "main";
  const isMain = !id || (main !== undefined && String(main.id) === id);
  // A dot on the list button: an answer waits in a chat that is not the open one.
  const waiting = rows.some((t) => t.unread && (t.main ? !isMain : String(t.id) !== id));
  const shut = phone && !open;

  // ── The dial. The chats stand in a row: a new chat, the main chat, then the side chats. ──
  const at = isMain ? "main" : current;
  const order = dialOrder(rows.filter((t) => !t.main).map((t) => t.id), at);
  const pathFor = (key: string) => (key === "main" ? "/assistant" : `/assistant/${key}`);
  const slotFor = (key: string | undefined): DialSlot | null => {
    if (!key) return null;
    if (key === "new") return { key, label: "New chat", unread: false };
    if (key === "main") return { key, label: "Main chat", unread: Boolean(main?.unread) && !isMain };
    const row = rows.find((t) => String(t.id) === key);
    return { key, label: row?.title || "Chat", unread: Boolean(row?.unread) && key !== at };
  };
  const here = order.indexOf(at);
  const slots = [-2, -1, 0, 1, 2].map((step) => slotFor(order[here + step]));

  // The messages slide with the finger. The dial's names move one place for a full swipe.
  const sheet = () => pane.current?.querySelector<HTMLElement>("[data-slide]") ?? null;
  const strip = () => pane.current?.querySelector<HTMLElement>("[data-dial]") ?? null;
  const turning = useRef(false);
  const arriving = useRef<-1 | 0 | 1>(0);
  const dragDial = (dx: number) => {
    const box = sheet();
    const wide = pane.current?.offsetWidth ?? 0;
    if (!box || wide <= 0) return;
    // At the end of the dial the chat gives a little, then springs back.
    const move = dialStep(order, at, dx > 0 ? -1 : 1) ? dx : dx * 0.2;
    box.style.transition = "none";
    box.style.translate = `${move}px 0`;
    box.style.opacity = String(1 - Math.min(0.6, Math.abs(move) / wide));
    const names = strip();
    if (names) {
      names.style.transition = "none";
      names.style.translate = `${Math.max(-1, Math.min(1, move / wide)) * (names.offsetWidth / 5)}px 0`;
    }
  };
  const settleDial = () => {
    for (const box of [sheet(), strip()]) {
      if (!box) continue;
      box.style.transition = "translate 200ms ease-out, opacity 200ms ease-out";
      box.style.translate = "";
      box.style.opacity = "";
    }
  };
  /** Turn the dial one chat to the left (-1) or to the right (1). */
  const route = useRef(current);
  route.current = current;
  const turn = (dir: -1 | 1) => {
    const to = dialStep(order, at, dir);
    if (!to || turning.current) return;
    const box = sheet();
    const wide = pane.current?.offsetWidth ?? 0;
    if (!phone || !box || wide <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      settleDial();
      navigate(pathFor(to));
      return;
    }
    turning.current = true;
    box.style.transition = "translate 160ms ease-in, opacity 160ms ease-in";
    box.style.translate = `${-dir * wide}px 0`;
    box.style.opacity = "0";
    const names = strip();
    if (names) {
      names.style.transition = "translate 160ms ease-out";
      names.style.translate = `${-dir * (names.offsetWidth / 5)}px 0`;
    }
    const from = current;
    window.setTimeout(() => {
      turning.current = false;
      if (!alive.current) return;
      // The barber picked another chat in the meantime. Leave that choice alone.
      if (route.current !== from) { settleDial(); return; }
      arriving.current = dir;
      navigate(pathFor(to));
    }, 160);
  };
  // The next chat comes in from the side the finger pulled it from.
  useLayoutEffect(() => {
    const dir = arriving.current;
    arriving.current = 0;
    const box = sheet();
    if (!dir || !box) return;
    box.style.transition = "none";
    box.style.translate = `${dir * 0.3 * (pane.current?.offsetWidth ?? 0)}px 0`;
    box.style.opacity = "0";
    void box.offsetWidth;
    box.style.transition = "translate 220ms ease-out, opacity 220ms ease-out";
    box.style.translate = "";
    box.style.opacity = "";
  }, [current]);

  // ── The swipe. With the list open it closes the list. With it closed it turns the dial. ──
  const touch = useRef<{ x: number; y: number; at: number; kind: "wait" | "drag" | "no"; last: number; list: boolean } | null>(null);
  const width = () => drawer.current?.offsetWidth ?? 0;
  const onTouchStart = (e: TouchEvent) => {
    touch.current = null;
    if (!phone || turning.current || e.touches.length !== 1 || sidewaysBox(e.target)) return;
    const t = e.touches[0]!;
    touch.current = { x: t.clientX, y: t.clientY, at: Date.now(), kind: "wait", last: open ? width() : 0, list: open };
  };
  const onTouchMove = (e: TouchEvent) => {
    const start = touch.current;
    const box = pane.current;
    if (!start || !box || start.kind === "no") return;
    const t = e.touches[0]!;
    const dx = t.clientX - start.x;
    if (start.kind === "wait") {
      start.kind = swipeKind(dx, t.clientY - start.y, start.list);
      if (start.kind !== "drag") return;
    }
    if (!start.list) { dragDial(dx); return; }
    start.last = Math.max(0, Math.min(width(), width() + dx));
    box.style.transition = "none";
    box.style.translate = `${start.last}px 0`;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touch.current;
    const box = pane.current;
    touch.current = null;
    if (!start || !box || start.kind !== "drag") return;
    const dx = (e.changedTouches[0]?.clientX ?? start.x) - start.x;
    const speed = dx / Math.max(1, Date.now() - start.at);
    if (!start.list) {
      const dir = e.type === "touchcancel" ? 0 : dialTurn(dx, box.offsetWidth, speed);
      if (dir && dialStep(order, at, dir)) turn(dir);
      else settleDial();
      return;
    }
    // Hand the chat back to the stylesheet, which moves it the rest of the way.
    box.style.transition = "";
    box.style.translate = "";
    setOpen(swipeEnd(start.last, width(), speed));
  };

  const go = (to: string) => { setOpen(false); navigate(to); };

  return (
    <div className="relative flex h-full min-h-0 w-full overflow-hidden [--drawer:min(20rem,85%)] md:mx-auto md:max-w-5xl">
      <nav
        ref={drawer} aria-label="Chats" {...(shut ? { inert: true } : {})}
        className="absolute inset-y-0 left-0 flex w-[var(--drawer)] flex-col md:static md:w-72 md:flex-shrink-0 md:border-r md:border-hairline"
      >
        <div className="flex h-16 flex-shrink-0 items-start justify-between gap-3 pl-4 pr-3 pt-2 md:h-auto md:items-center md:pb-2 md:pt-6">
          <p className="flex min-h-11 min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-primary to-primary-strong text-base font-medium text-primary-foreground" aria-hidden="true">
              {name.trim().charAt(0).toUpperCase() || "A"}
            </span>
            <span className="block truncate text-[1.35rem] font-medium leading-tight tracking-tight">{name}</span>
          </p>
          <button
            type="button" onClick={() => go("/assistant/new")} aria-label="New chat" title="New chat"
            className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PencilSquareIcon className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
          <ChatLink
            title="Main chat" icon name={name} selected={isMain} onClick={() => go("/assistant")}
            row={main ? { ...main, unread: main.unread && !isMain } : undefined} empty="Always here"
          />
          <p className="px-3 pb-1 pt-4 text-xs text-muted-foreground">Other chats</p>
          {list && rows.every((t) => t.main) && (
            <p className="px-3 py-2 text-sm text-muted-foreground">No other chats yet. Start one for a separate topic.</p>
          )}
          <ul>
            {rows.filter((t) => !t.main).map((t) => (
              <li key={t.id}>
                <ChatLink
                  title={t.title} name={name} selected={String(t.id) === current} onClick={() => go(`/assistant/${t.id}`)}
                  row={{ ...t, unread: t.unread && String(t.id) !== current }}
                />
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <div
        ref={pane} data-open={open}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}
        className="absolute inset-0 touch-pan-y overflow-hidden bg-background transition-[translate,box-shadow,border-radius] duration-300 ease-out motion-reduce:transition-none max-md:data-[open=true]:translate-x-[var(--drawer)] max-md:data-[open=true]:rounded-l-[1.5rem] max-md:data-[open=true]:shadow-soft md:static md:min-w-0 md:flex-1"
      >
        <div className="h-full" {...(phone && open ? { inert: true } : {})}>
          <Chat
            key={current} target={current} name={name} waiting={waiting}
            onList={() => setOpen(true)} onBook={onBook} onChanged={read}
            onMain={() => navigate("/assistant")} onStarted={(thread) => navigate(`/assistant/${thread}`)}
            dial={<Dial slots={slots} onTurn={turn} />}
          />
        </div>
        {/* While the list shows, a tap on the chat brings the chat back. */}
        {open && <button type="button" aria-label="Close the list of chats" onClick={() => setOpen(false)} className="absolute inset-0 z-20 cursor-default md:hidden" />}
      </div>
    </div>
  );
}

/** True when the touch began in a box that scrolls sideways, or in a text box. Those keep their own swipes. */
function sidewaysBox(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return true;
    // The message list itself only scrolls up and down. A long link must not block the swipe.
    if (el.hasAttribute("data-slide")) return false;
    if (el.scrollWidth > el.clientWidth + 1) {
      const flow = getComputedStyle(el).overflowX;
      if (flow === "auto" || flow === "scroll") return true;
    }
  }
  return false;
}

interface DialSlot { key: string; label: string; unread: boolean }

/**
 * The dial above the message box: the open chat in the middle, with the chat on each side of it.
 * A tap on a side name goes to that chat. `slots` holds five names, two on each side, so a name is ready to slide in.
 */
function Dial({ slots, onTurn }: { slots: (DialSlot | null)[]; onTurn: (dir: -1 | 1) => void }) {
  return (
    <div role="group" aria-label="Switch chats" className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_18%,black_82%,transparent)] md:hidden">
      <div data-dial className="-ml-[33.3333%] flex w-[166.6667%]">
        {slots.map((slot, i) => {
          const face = slot && (
            <>
              {slot.key === "new" && <PlusIcon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />}
              <span className="truncate">{slot.label}</span>
              {slot.unread && <span className="h-2 w-2 flex-shrink-0 rounded-full bg-primary" aria-hidden="true" />}
              {slot.unread && <span className="sr-only">New answer</span>}
            </>
          );
          const shape = "flex min-h-11 w-1/5 min-w-0 items-center justify-center gap-1.5 px-2 text-sm";
          if (slot && (i === 1 || i === 3)) {
            return (
              <button
                key={i} type="button" onClick={() => onTurn(i === 1 ? -1 : 1)}
                className={cn(shape, "text-muted-foreground active:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}
              >
                {face}
              </button>
            );
          }
          return (
            <span key={i} aria-current={i === 2 ? "page" : undefined} aria-hidden={i === 2 ? undefined : true} className={cn(shape, i === 2 ? "font-medium" : "text-muted-foreground")}>
              {face}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** One line in the list of chats. */
function ChatLink({ title, name, selected, onClick, row, icon, empty }: {
  title: string; name: string; selected: boolean; onClick: () => void; row?: ChatRow; icon?: boolean; empty?: string;
}) {
  return (
    <button
      type="button" onClick={onClick} aria-current={selected ? "page" : undefined}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left active:bg-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:hover:bg-accent/50",
        selected && "bg-muted",
      )}
    >
      {icon && <ChatBubbleLeftRightIcon className="h-5 w-5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={cn("truncate text-base", row?.unread ? "font-semibold" : "font-medium")}>{title}</span>
          {row && <span className="shrink-0 text-xs text-muted-foreground">{chatTime(row.last_message_at)}</span>}
        </span>
        {row?.thinking ? (
          <span className="flex h-5 items-center" role="status">
            <span className="sr-only">{name} is working...</span>
            <span className="typing-dots flex items-center gap-1" aria-hidden="true"><i /><i /><i /></span>
          </span>
        ) : (
          <span className={cn("block truncate text-sm", row?.unread ? "text-foreground" : "text-muted-foreground")}>{(row ? plainPreview(row.preview) : empty) || " "}</span>
        )}
      </span>
      {row?.unread && (
        <span className="flex-shrink-0">
          <span className="block h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
          <span className="sr-only">New answer</span>
        </span>
      )}
    </button>
  );
}

/**
 * One chat with the assistant. Opening it marks it as read.
 * `target` is "main" for the main chat, "new" for a side chat with no message yet, or the number of a side chat.
 * `dial` shows above the message box: the names of this chat and the ones next to it.
 */
function Chat({ target, name: listName, waiting, onList, onBook, onChanged, onMain, onStarted, dial }: {
  target: string; name: string; waiting: boolean; onList: () => void; onBook?: () => void;
  onChanged: () => void; onMain: () => void; onStarted: (thread: number) => void; dial?: ComponentChildren;
}) {
  const fresh = target === "new";
  const path = target === "main" ? MAIN : `/api/assistant/threads/${encodeURIComponent(target)}`;
  // The last copy of this chat shows at once while a fresh one loads.
  const [chat, setChatNow] = useState<AssistantChat | null>(() => (fresh ? null : recallChat<AssistantChat>(path)));
  const setChat = (next: AssistantChat, asked: number) => {
    rememberChat(path, next, asked);
    // The same chat again: nothing to draw.
    setChatNow((old) => (sameData(old, next) ? old : next));
  };
  // While a message is on its way, the server does not know it yet. Do not let an older copy hide it.
  const posting = useRef(false);
  // Goes up when a message is sent and when it lands. A copy asked for before that is too old to show.
  const sent = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const thinking = chat?.thinking ?? false;
  useEffect(() => {
    if (fresh) return;
    let stop = false;
    const read = async () => {
      try {
        const at = sent.current;
        const asked = chatLogin();
        const next = await api<AssistantChat>("GET", path);
        if (!stop && !posting.current && at === sent.current) { setChat(next, asked); setError(null); }
      } catch (err) {
        if (!stop) setError(err instanceof Error ? err.message : "Could not load the chat.");
      }
    };
    read();
    // Look often while the assistant works, rarely when it is idle.
    const timer = window.setInterval(read, thinking ? 1500 : 10000);
    return () => { stop = true; window.clearInterval(timer); };
  }, [thinking, path, fresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = chat?.messages.length ?? 0;
  // Move only the message list to its end. Never scroll the page itself.
  useEffect(() => {
    const box = list.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [count, thinking]);

  const send = async (text: string) => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    const asked = chatLogin();
    if (fresh) {
      // The first message of a side chat makes the chat. Then the screen moves to it.
      try {
        const made = await api<AssistantChat>("POST", "/api/assistant/threads", { body });
        rememberChat(`/api/assistant/threads/${made.id}`, made, asked);
        onChanged();
        onStarted(made.id);
      } catch (err) {
        setSending(false);
        setError(err instanceof Error ? err.message : "Could not send. Try again.");
        throw err;
      }
      return;
    }
    posting.current = true;
    sent.current += 1;
    // Show the message right away. The server's copy takes its place when it answers.
    const mine = { id: -Date.now(), sender: "staff" as const, body, delivery_status: "sending", created_at: new Date().toISOString().replace("T", " ").slice(0, 19) };
    setChatNow((old) => (old ? { ...old, thinking: old.configured, messages: [...old.messages, mine] } : old));
    try {
      const next = await api<AssistantChat>("POST", target === "main" ? `${MAIN}/messages` : `${path}/messages`, { body });
      posting.current = false;
      sent.current += 1;
      setChat(next, asked);
      onChanged();
    } catch (err) {
      posting.current = false;
      setChatNow((old) => (old ? { ...old, thinking: false, messages: old.messages.filter((m) => m.id !== mine.id) } : old));
      setError(err instanceof Error ? err.message : "Could not send. Try again.");
      throw err;
    } finally {
      setSending(false);
    }
  };

  const name = chat?.agent_name ?? listName;
  const title = fresh ? "New chat" : chat?.title ?? (target === "main" ? "Main chat" : "");
  const messages = chat?.messages ?? [];
  // The time shows above a message only when the chat starts or picks up again after a gap.
  const spoken = messages.filter((m) => m.sender !== "system");
  const lost = !fresh && !chat && error !== null;
  const blank = fresh || (chat !== null && messages.length === 0);

  return (
    <div className="relative mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
      {/* Wide screens: a plain header. The list of chats stands beside the chat. */}
      <header className="hidden px-4 pb-2 pt-6 md:block">
        <h1 className="truncate text-[1.65rem] font-medium leading-tight tracking-tight">{title || name}</h1>
        <p className="text-sm text-muted-foreground">Your private chat with {name}. Clients never see it.</p>
      </header>

      {/* Phones: the name floats over the chat, and the chat scrolls under it. */}
      <div className="glass-head pointer-events-none absolute inset-x-0 top-0 z-10 flex h-16 items-start justify-between gap-3 px-4 pt-2 md:hidden">
        <div className="flex min-h-11 min-w-0 items-center gap-2">
          <button
            type="button" onClick={onList} aria-label={waiting ? "All chats. A new answer is waiting." : "All chats"} title="All chats"
            className="pointer-events-auto relative flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Bars3BottomLeftIcon className="h-5 w-5" aria-hidden="true" />
            {waiting && <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-background" aria-hidden="true" />}
          </button>
          <h1 className="min-w-0">
            <span className="block truncate text-lg font-medium leading-tight tracking-tight">{title || name}</span>
            <span className="block truncate text-xs font-normal leading-tight text-muted-foreground">{thinking ? `${name} is working...` : name}</span>
          </h1>
        </div>
        {onBook && (
          <button
            type="button"
            onClick={onBook}
            aria-label="New booking"
            title="New booking"
            className="pointer-events-auto flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PlusIcon className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div ref={list} data-slide className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-4 pb-3 pt-16 md:pb-4 md:pt-4" aria-live="polite">
        <p className="pb-2 text-center text-xs text-muted-foreground md:hidden">Only you see this chat. Clients never do.</p>

        {lost && (
          <button type="button" onClick={onMain} className="min-h-11 text-primary">Go to the main chat</button>
        )}

        {chat && !chat.configured && (
          <p className="rounded-[1.25rem] border border-hairline bg-card px-4 py-3 text-sm shadow-soft">
            {name} is off right now. Ask the person who set up your app to turn it on.
          </p>
        )}

        {blank && (
          <div className="pt-4">
            <p className="text-2xl font-medium tracking-tight">{fresh ? "A new chat" : "What do you need?"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {fresh ? "Use it for a separate topic. Your main chat stays as it is." : "Ask about your schedule or open times. Swipe left or right to switch chats."}
            </p>
            <ul className="mt-5 divide-y divide-border overflow-hidden rounded-[1.25rem] border border-hairline bg-card shadow-soft">
              {IDEAS.map((idea) => (
                <li key={idea}>
                  <button type="button" disabled={sending} onClick={() => { send(idea).catch(() => {}); }} className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left text-primary active:bg-muted disabled:opacity-50">
                    {idea}
                    <ArrowUpIcon className="h-4 w-4 flex-shrink-0 opacity-60" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {messages.map((m) => {
          if (m.sender === "system") {
            return <p key={m.id} className="py-1 text-center text-xs text-muted-foreground">{m.body}</p>;
          }
          const before = spoken[spoken.indexOf(m) - 1];
          const mine = m.sender === "staff";
          return (
            <div key={m.id}>
              {startsNewMoment(before?.created_at, m.created_at) && (
                <p className="pb-1 pt-3 text-center text-xs text-muted-foreground">{chatTime(m.created_at)}</p>
              )}
              <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <p className={cn(
                  "max-w-[85%] whitespace-pre-wrap break-words rounded-[1.35rem] px-4 py-2.5 text-base leading-snug",
                  mine ? "rounded-br-md bg-bubble" : "rounded-bl-md bg-muted",
                )}>{mine ? m.body : boldParts(tidyChatText(m.body)).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : part))}</p>
              </div>
              {!mine && <ChatWidgets widgets={m.widgets} />}
            </div>
          );
        })}
        {thinking && (
          <div className="flex justify-start" role="status">
            <span className="sr-only">{name} is working...</span>
            <span className="typing-dots flex h-10 items-center gap-1 rounded-[1.35rem] rounded-bl-md bg-muted px-4" aria-hidden="true"><i /><i /><i /></span>
          </div>
        )}
      </div>

      {error && <p role="alert" className="px-4 pb-2 text-sm text-destructive">{error}</p>}
      {dial}
      {!lost && <TollyInput id="assistant-message" name={name} hints={blank ? tollyHints("assistant", name) : undefined} onSend={send} className="mx-3 md:mb-4" />}
    </div>
  );
}
