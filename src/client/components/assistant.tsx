import { useEffect, useRef, useState } from "preact/hooks";
import { ArrowUpIcon, Bars3BottomLeftIcon, HomeIcon, PlusIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { cn } from "@/lib/utils";
import { boldParts, chatHeading, plainPreview, startsNewMoment, swipeEnd, swipeKind, tidyChatText, tollyHints } from "@/lib/phone-nav";
import { chatLogin, recallChat, rememberChat, sameData } from "@/lib/chat-cache";
import type { Widget } from "../../server/widgets";
import { ChatWidgets } from "./chat-widgets";
import { chatTime, type ChatMessage } from "./inbox";
import { TollyInput } from "./tolly-input";
import { BubblesSkeleton } from "./skeletons";

interface AssistantChat { id: number; title: string; agent_name: string; configured: boolean; thinking: boolean; messages: (ChatMessage & { widgets?: Widget[] })[] }
interface ChatRow { id: number; title: string; main: boolean; preview: string; last_message_at: string | null; thinking: boolean; unread: boolean }
interface ChatList { agent_name: string; configured: boolean; threads: ChatRow[] }

const IDEAS = [
  "Add a new service", "What do I have tomorrow?", "Who is my first client today?", "What times are open on Friday for a haircut?"];

const MAIN = "/api/assistant";
const PHONE = "(max-width: 767px)";

/**
 * The barber's private chats with the assistant. Clients never see them.
 * With no `id` this is the main chat: one chat that is always there. It opens from the card on Home.
 * With an `id` it is a side chat, and `new` is a side chat that is not started yet.
 * On a phone the plus button at the top right starts a new chat.
 * The list of chats lies under the chat. The list button, or a swipe from left to right, slides the chat aside to show it.
 * A tap on the chat, or a swipe back, closes the list.
 * On a wide screen the list stands beside the chat.
 */
export function AssistantPage({ id, navigate }: { id?: string | null; navigate: (to: string) => void }) {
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


  // ── The swipe. From left to right it opens the list of chats. Back again it closes the list. ──
  const touch = useRef<{ x: number; y: number; at: number; kind: "wait" | "drag" | "no"; last: number; list: boolean } | null>(null);
  const width = () => drawer.current?.offsetWidth ?? 0;
  const onTouchStart = (e: TouchEvent) => {
    touch.current = null;
    if (!phone || e.touches.length !== 1 || sidewaysBox(e.target)) return;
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
    // The chat follows the finger, between shut and fully open.
    start.last = Math.max(0, Math.min(width(), (start.list ? width() : 0) + dx));
    box.style.transition = "none";
    box.style.translate = `${start.last}px 0`;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touch.current;
    const box = pane.current;
    touch.current = null;
    if (!start || !box || start.kind !== "drag") return;
    // Hand the chat back to the stylesheet, which moves it the rest of the way.
    box.style.transition = "";
    box.style.translate = "";
    // A swipe the phone took away leaves the list as it was.
    if (e.type === "touchcancel") return;
    const dx = (e.changedTouches[0]?.clientX ?? start.x) - start.x;
    setOpen(swipeEnd(start.last, width(), dx / Math.max(1, Date.now() - start.at)));
  };

  const go = (to: string) => { setOpen(false); navigate(to); };

  return (
    <div className="relative flex h-full min-h-0 w-full overflow-hidden [--drawer:min(20rem,85%)] md:mx-auto md:max-w-5xl">
      <nav
        ref={drawer} aria-label="Chats" {...(shut ? { inert: true } : {})}
        className="absolute inset-y-0 left-0 flex w-[var(--drawer)] flex-col pb-[calc(env(safe-area-inset-bottom)+5.25rem+var(--bleed,0rem))] pt-[var(--page-top,0px)] md:static md:pb-0 md:pt-0 md:w-72 md:flex-shrink-0 md:border-r md:border-hairline"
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
            <PlusIcon className="h-5 w-5" aria-hidden="true" />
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
        className="absolute inset-0 touch-pan-y overflow-hidden bg-background transition-[translate,box-shadow,border-radius] duration-300 ease-drawer motion-reduce:transition-none max-md:data-[open=true]:translate-x-[var(--drawer)] max-md:data-[open=true]:rounded-l-[1.5rem] max-md:data-[open=true]:shadow-soft md:static md:min-w-0 md:flex-1"
      >
        <div className="h-full" {...(phone && open ? { inert: true } : {})}>
          <Chat
            key={current} target={current} home={isMain} name={name} waiting={waiting}
            onList={() => setOpen(true)} onNew={() => navigate("/assistant/new")} onChanged={read}
            onMain={() => navigate("/assistant")} onStarted={(thread) => navigate(`/assistant/${thread}`)}
          />
        </div>
        {/* While the list shows, a tap on the chat brings the chat back. */}
        {open && <button type="button" aria-label="Close the list of chats" onClick={() => setOpen(false)} className="absolute inset-0 z-20 cursor-default md:hidden" />}
      </div>
    </div>
  );
}

/** True when the touch began in a box that scrolls sideways, in a text box, or anywhere in the message box. Those keep their own swipes. */
function sidewaysBox(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLFormElement) return true;
    // The message list itself only scrolls up and down. A long link must not block the swipe.
    if (el.hasAttribute("data-slide")) return false;
    if (el.scrollWidth > el.clientWidth + 1) {
      const flow = getComputedStyle(el).overflowX;
      if (flow === "auto" || flow === "scroll") return true;
    }
  }
  return false;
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
      {icon && <HomeIcon className="h-5 w-5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />}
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
 * `home` is true for the main chat, however it was opened. Its title is the assistant's name.
 */
function Chat({ target, home, name: listName, waiting, onList, onNew, onChanged, onMain, onStarted }: {
  target: string; home: boolean; name: string; waiting: boolean; onList: () => void; onNew: () => void;
  onChanged: () => void; onMain: () => void; onStarted: (thread: number) => void;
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
  const title = chatHeading(target, home, chat?.title, name);
  const messages = chat?.messages ?? [];
  // The time shows above a message only when the chat starts or picks up again after a gap.
  const spoken = messages.filter((m) => m.sender !== "system");
  const lost = !fresh && !chat && error !== null;
  const blank = fresh || (chat !== null && messages.length === 0);

  return (
    <div className="relative mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
      {/* Wide screens: a plain header. The list of chats stands beside the chat. */}
      <header className="hidden px-4 pb-2 pt-6 md:block">
        <h1 className="truncate text-[1.65rem] font-medium leading-tight tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">Your private chat with {name}. Clients never see it.</p>
      </header>

      {/* Phones: the chat blurs more and more as it scrolls up under the name. */}
      <div className="blur-top z-[5] md:hidden" aria-hidden="true"><i /><i /><i /><i /></div>
      {/* Phones: the name floats over the chat, and the chat scrolls under it. */}
      <div className="glass-head pointer-events-none absolute inset-x-0 top-[var(--page-top,0px)] z-10 flex h-16 items-start justify-between gap-3 px-4 pt-2 md:hidden">
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2">
          <button
            type="button" onClick={onList} aria-label={waiting ? "All chats. A new answer is waiting." : "All chats"} title="All chats"
            className="pointer-events-auto relative flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Bars3BottomLeftIcon className="h-5 w-5" aria-hidden="true" />
            {waiting && <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-background" aria-hidden="true" />}
          </button>
          <h1 className="flex min-w-0 items-center gap-2 text-[1.65rem] font-medium leading-tight tracking-tight">
            <span className={cn("truncate", home && !fresh && "font-logo")}>{title}</span>
          </h1>
        </div>
        {!fresh && (
          <button
            type="button" onClick={onNew} aria-label="New chat" title="New chat"
            className="pointer-events-auto flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PlusIcon className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div ref={list} data-slide className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+10rem+var(--bleed,0rem))] pt-[calc(var(--page-top,0px)+5rem)] md:pb-4 md:pt-4" aria-live="polite">
        <p className="pb-2 text-center text-xs text-muted-foreground md:hidden">Only you see this chat. Clients never do.</p>

        {!fresh && !chat && error === null && <BubblesSkeleton className="pt-2" />}

        {lost && (
          <button type="button" onClick={onMain} className="min-h-11 text-primary">Go to the main chat</button>
        )}

        {chat && !chat.configured && (
          <p className="rounded-[1.25rem] border border-hairline bg-card px-4 py-3 text-sm">
            {name} is off right now. Ask the person who set up your app to turn it on.
          </p>
        )}

        {blank && (
          <div className="pt-4">
            <p className="text-2xl font-medium tracking-tight">{fresh ? "A new chat" : "What do you need?"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {fresh ? "Use it for a separate topic. Your main chat stays as it is." : "Ask about your schedule or open times."}
            </p>
            <ul className="mt-5 divide-y divide-border overflow-hidden rounded-[1.25rem] border border-hairline bg-card">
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

      {/* Phones: the text box floats above the tab bar, and the chat scrolls under both. */}
      <div className="absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5.25rem+var(--bleed,0rem))] z-10 md:static">
        {error && <p role="alert" className="mx-3 mb-2 rounded-xl border border-hairline bg-card px-3 py-2 text-sm text-destructive md:mx-0 md:rounded-none md:border-0 md:bg-transparent md:px-4 md:py-0">{error}</p>}
        {!lost && <TollyInput id="assistant-message" name={name} hints={blank ? tollyHints("assistant", name) : undefined} onSend={send} className="mx-3 md:mb-4" />}
      </div>
    </div>
  );
}
