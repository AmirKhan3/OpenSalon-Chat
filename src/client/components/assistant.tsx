import { useEffect, useRef, useState } from "preact/hooks";
import { ArrowUpIcon, ChatBubbleLeftRightIcon, ChevronLeftIcon, PlusIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { cn } from "@/lib/utils";
import { boldParts, plainPreview, startsNewMoment, tidyChatText, tollyHints } from "@/lib/phone-nav";
import { chatLogin, recallChat, rememberChat, sameData } from "@/lib/chat-cache";
import type { Widget } from "../../server/widgets";
import { ChatWidgets } from "./chat-widgets";
import { chatTime, type ChatMessage } from "./inbox";
import { TollyInput } from "./tolly-input";

interface AssistantChat { id: number; title: string; agent_name: string; configured: boolean; thinking: boolean; messages: (ChatMessage & { widgets?: Widget[] })[] }
interface ChatRow { id: number; title: string; preview: string; last_message_at: string | null; thinking: boolean; unread: boolean }
interface ChatList { agent_name: string; configured: boolean; threads: ChatRow[] }

const IDEAS = [
  "Add a new service","What do I have tomorrow?", "Who is my first client today?", "What times are open on Friday for a haircut?"];

/**
 * The barber's private chats with the assistant. Clients never see them.
 * With no `id` this is the list of chats: a message written here starts a new chat and stays on the list.
 * With an `id` it is that chat. `onBook` opens the booking form.
 */
export function AssistantPage({ id, navigate, onBook }: { id?: string | null; navigate: (to: string) => void; onBook?: () => void }) {
  if (id) return <ThreadChat key={id} id={id} onBack={() => navigate("/assistant")} onBook={onBook} />;
  return <ThreadList onOpen={(thread) => navigate(`/assistant/${thread}`)} onBook={onBook} />;
}

function ThreadList({ onOpen, onBook }: { onOpen: (id: number) => void; onBook?: () => void }) {
  // The last list shows at once, so going back never waits for the server.
  const [list, setList] = useState<ChatList | null>(() => recallChat<ChatList>("list"));
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const read = async () => {
    try {
      const asked = chatLogin();
      const next = await api<ChatList>("GET", "/api/assistant/threads");
      rememberChat("list", next, asked);
      // The same list again: nothing to draw.
      if (alive.current) { setList((old) => (sameData(old, next) ? old : next)); setError(null); }
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : "Could not load your chats.");
    }
  };

  const working = list?.threads.some((t) => t.thinking) ?? false;
  useEffect(() => {
    read();
    // Look often while the assistant works, rarely when it is idle.
    const timer = window.setInterval(read, working ? 1500 : 10000);
    return () => window.clearInterval(timer);
  }, [working]); // eslint-disable-line react-hooks/exhaustive-deps

  // A message written on the list starts a new chat. The list stays open and the new chat shows on top.
  const send = async (text: string) => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      await api("POST", "/api/assistant/threads", { body });
      await read();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send. Try again.");
      throw err;
    } finally {
      if (alive.current) setSending(false);
    }
  };

  const name = list?.agent_name ?? "Assistant";
  const threads = list?.threads ?? [];

  return (
    <div className="relative mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
      <header className="hidden px-4 pb-2 pt-6 md:block">
        <h1 className="flex items-center gap-2 text-[1.65rem] font-medium leading-tight tracking-tight"><ChatBubbleLeftRightIcon className="h-6 w-6" aria-hidden="true" /> {name}</h1>
        <p className="text-sm text-muted-foreground">Your private assistant. Clients never see these chats.</p>
      </header>

      <div className="glass-head pointer-events-none absolute inset-x-0 top-0 z-10 flex h-16 items-start justify-between gap-3 px-4 pt-2 md:hidden">
        <h1 className="flex min-h-11 min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-primary to-primary-strong text-base font-medium text-primary-foreground" aria-hidden="true">
            {name.trim().charAt(0).toUpperCase() || "A"}
          </span>
          <span className="block truncate text-[1.35rem] font-medium leading-tight tracking-tight">{name}</span>
        </h1>
        {onBook && (
          <button
            type="button" onClick={onBook} aria-label="New booking" title="New booking"
            className="pointer-events-auto flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PlusIcon className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3 pt-16 md:pb-4 md:pt-4">
        {list && !list.configured && (
          <p className="mb-3 rounded-[1.25rem] border border-hairline bg-card px-4 py-3 text-sm shadow-soft">
            {name} is off right now. Ask the person who set up your app to turn it on.
          </p>
        )}

        {list && threads.length === 0 && (
          <div className="pt-4">
            <p className="text-2xl font-medium tracking-tight">What do you need?</p>
            <p className="mt-1 text-sm text-muted-foreground">Ask about your schedule or open times. Each question starts its own chat.</p>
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

        {threads.length > 0 && (
          <ul aria-label="Chats" className="divide-y divide-border overflow-hidden rounded-[1.25rem] border border-hairline bg-card shadow-soft">
            {threads.map((t) => (
              <li key={t.id}>
                <button
                  type="button" onClick={() => onOpen(t.id)}
                  className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:hover:bg-accent/50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-base", t.unread ? "font-semibold" : "font-medium")}>{t.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{chatTime(t.last_message_at)}</span>
                    </span>
                    {t.thinking ? (
                      <span className="flex h-5 items-center" role="status">
                        <span className="sr-only">{name} is working...</span>
                        <span className="typing-dots flex items-center gap-1" aria-hidden="true"><i /><i /><i /></span>
                      </span>
                    ) : (
                      <span className={cn("block truncate text-sm", t.unread ? "text-foreground" : "text-muted-foreground")}>{plainPreview(t.preview) || " "}</span>
                    )}
                  </span>
                  {t.unread && (
                    <span className="flex-shrink-0">
                      <span className="block h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
                      <span className="sr-only">New answer</span>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && <p role="alert" className="px-4 pb-2 text-sm text-destructive">{error}</p>}
      <TollyInput id="assistant-message" name={name} hints={tollyHints("assistant", name)} onSend={send} className="mx-3 md:mb-4" />
    </div>
  );
}

/** One chat with the assistant. Opening it marks it as read. */
function ThreadChat({ id, onBack, onBook }: { id: string; onBack: () => void; onBook?: () => void }) {
  const path = `/api/assistant/threads/${encodeURIComponent(id)}`;
  // The last copy of this chat shows at once while a fresh one loads.
  const [chat, setChatNow] = useState<AssistantChat | null>(() => recallChat<AssistantChat>(path));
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
  }, [thinking, path]);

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
    posting.current = true;
    sent.current += 1;
    const asked = chatLogin();
    // Show the message right away. The server's copy takes its place when it answers.
    const mine = { id: -Date.now(), sender: "staff" as const, body, delivery_status: "sending", created_at: new Date().toISOString().replace("T", " ").slice(0, 19) };
    setChatNow((old) => (old ? { ...old, thinking: old.configured, messages: [...old.messages, mine] } : old));
    try {
      const next = await api<AssistantChat>("POST", `${path}/messages`, { body });
      posting.current = false;
      sent.current += 1;
      setChat(next, asked);
    } catch (err) {
      posting.current = false;
      setChatNow((old) => (old ? { ...old, thinking: false, messages: old.messages.filter((m) => m.id !== mine.id) } : old));
      setError(err instanceof Error ? err.message : "Could not send. Try again.");
      throw err;
    } finally {
      setSending(false);
    }
  };

  const name = chat?.agent_name ?? "Assistant";
  const title = chat?.title ?? "";
  const messages = chat?.messages ?? [];
  // The time shows above a message only when the chat starts or picks up again after a gap.
  const spoken = messages.filter((m) => m.sender !== "system");

  return (
    <div className="relative mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
      {/* Wide screens: a plain header. */}
      <header className="hidden px-4 pb-2 pt-6 md:block">
        <button type="button" onClick={onBack} className="-ml-1 mb-1 flex min-h-9 items-center gap-1 rounded-md pr-2 text-sm text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronLeftIcon className="h-4 w-4" aria-hidden="true" /> All chats
        </button>
        <h1 className="truncate text-[1.65rem] font-medium leading-tight tracking-tight">{title || name}</h1>
        <p className="text-sm text-muted-foreground">Your private chat with {name}. Clients never see it.</p>
      </header>

      {/* Phones: the name floats over the chat, and the chat scrolls under it. */}
      <div className="glass-head pointer-events-none absolute inset-x-0 top-0 z-10 flex h-16 items-start justify-between gap-3 px-4 pt-2 md:hidden">
        <div className="flex min-h-11 min-w-0 items-center gap-2">
          <button
            type="button" onClick={onBack} aria-label="All chats" title="All chats"
            className="pointer-events-auto flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeftIcon className="h-5 w-5" aria-hidden="true" />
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

      <div ref={list} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-4 pb-3 pt-16 md:pb-4 md:pt-4" aria-live="polite">
        <p className="pb-2 text-center text-xs text-muted-foreground md:hidden">Only you see this chat. Clients never do.</p>

        {!chat && error && (
          <button type="button" onClick={onBack} className="min-h-11 text-primary">Back to all chats</button>
        )}

        {chat && !chat.configured && (
          <p className="rounded-[1.25rem] border border-hairline bg-card px-4 py-3 text-sm shadow-soft">
            {name} is off right now. Ask the person who set up your app to turn it on.
          </p>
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
      {(chat || !error) && <TollyInput id="assistant-message" name={name} onSend={send} className="mx-3 md:mb-4" />}
    </div>
  );
}
