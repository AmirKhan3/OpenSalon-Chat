import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { ChatBubbleLeftIcon, ChatBubbleLeftRightIcon, ChevronLeftIcon, DevicePhoneMobileIcon, DocumentTextIcon, FunnelIcon, MagnifyingGlassIcon, PencilSquareIcon, PlusIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { chatLogin, recallChat, rememberChat, sameData } from "@/lib/chat-cache";
import { filterThreads } from "@/lib/confirm";
import { nextChoice, noteButtonLabel, REPLY_WAYS, replyWords, type ReplyWay } from "@/lib/reply";

export interface ChatThread {
  id: number; channel: "web" | "sms"; display_name: string; phone: string | null; client_id: number | null;
  needs_attention: boolean; staff_unread: number; last_message_at: string | null; preview: string;
}
export interface ChatMessage { id: number; sender: "client" | "agent" | "staff" | "system" | "note"; body: string; delivery_status: string; created_at: string }
interface ThreadList { threads: ChatThread[]; unread: number; needs_attention: number }
interface ThreadDetail { thread: ChatThread; agent_name: string; typing: boolean; messages: ChatMessage[] }

const LIST_POLL_MS = 5000;
const THREAD_POLL_MS = 3000;

/** Timestamps are UTC text from the server. */
export function chatTime(utc: string | null): string {
  if (!utc) return "";
  const date = new Date(utc.includes("T") ? utc : `${utc.replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** The inbox: every chat with a client. The barber reads and answers here. */
export function Inbox({ id, navigate }: { id: string | null; navigate: (to: string) => void }) {
  // The last list shows at once, so opening the inbox never waits for the server.
  const [list, setList] = useState<ThreadList | null>(() => recallChat<ThreadList>("inbox"));
  const [error, setError] = useState<string | null>(null);
  const selected = id && /^\d+$/.test(id) ? Number(id) : null;
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyNeedsYou, setOnlyNeedsYou] = useState(false);
  const searchBox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (searching) searchBox.current?.focus(); }, [searching]);
  const shown = list ? filterThreads(list.threads, query, onlyNeedsYou) : [];
  const waiting = list?.needs_attention ?? 0;
  const iconButton = "relative flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-press active:bg-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  const loadList = useCallback(async () => {
    try {
      const asked = chatLogin();
      const next = await api<ThreadList>("GET", "/api/chat/threads");
      rememberChat("inbox", next, asked);
      // The same list again: nothing to draw.
      setList((old) => (sameData(old, next) ? old : next));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the inbox.");
    }
  }, []);

  useEffect(() => {
    loadList();
    const timer = window.setInterval(loadList, LIST_POLL_MS);
    return () => window.clearInterval(timer);
  }, [loadList]);

  return (
    <div className="flex h-full min-h-0">
      <section aria-label="Chats" className={cn("min-h-0 w-full flex-col border-r md:flex md:w-80 md:shrink-0", selected ? "hidden" : "flex")}>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="glass-head sticky top-0 z-10">
            <div className="flex items-center justify-between gap-2 px-4 py-4">
              <h1 className="text-[1.65rem] font-medium leading-tight tracking-tight">Inbox</h1>
              <div className="-mr-2 flex items-center">
                <button
                  type="button" aria-label="Search chats" title="Search chats" aria-expanded={searching}
                  className={cn(iconButton, searching && "bg-press text-foreground")}
                  onClick={() => { if (searching) setQuery(""); setSearching(!searching); }}
                >
                  <MagnifyingGlassIcon className="h-5 w-5" aria-hidden="true" />
                </button>
                <button
                  type="button" aria-pressed={onlyNeedsYou} title="Show only chats that need you"
                  aria-label={waiting > 0 ? `Show only chats that need you. ${waiting} ${waiting === 1 ? "chat needs" : "chats need"} you.` : "Show only chats that need you"}
                  className={cn(iconButton, onlyNeedsYou && "bg-primary text-primary-foreground hover:bg-primary active:bg-primary")}
                  onClick={() => setOnlyNeedsYou(!onlyNeedsYou)}
                >
                  <FunnelIcon className="h-5 w-5" aria-hidden="true" />
                  {waiting > 0 && !onlyNeedsYou && <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full border-2 border-background bg-destructive" aria-hidden="true" />}
                </button>
              </div>
            </div>
            {searching && (
              <div className="relative px-4 pb-2">
                <label htmlFor="inbox-search" className="sr-only">Search chats</label>
                <MagnifyingGlassIcon className="pointer-events-none absolute left-7 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <input
                  id="inbox-search" ref={searchBox} type="search" value={query} placeholder="Name, number or message" autoComplete="off"
                  onInput={(e) => setQuery(e.currentTarget.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); setSearching(false); } }}
                  className="h-11 w-full rounded-full bg-muted pl-10 pr-11 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button type="button" aria-label="Clear search" className="absolute right-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => { setQuery(""); searchBox.current?.focus(); }}>
                    <XMarkIcon className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
          {error && <p className="p-4 text-sm text-destructive">{error}</p>}
          {list && list.threads.length === 0 && (
            <p className="p-6 text-sm text-muted-foreground">No chats yet. Messages from clients show up here.</p>
          )}
          {list && list.threads.length > 0 && shown.length === 0 && (
            <p className="p-6 text-sm text-muted-foreground">{query.trim() ? "No chats match." : "No chats need you right now."}</p>
          )}
          {shown.map((t) => (
            <button
              key={t.id} onClick={() => navigate(`/inbox/${t.id}`)} aria-current={selected === t.id ? "true" : undefined}
              className={cn(
                "flex w-full items-start gap-3 border-b px-4 py-3 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                selected === t.id && "bg-accent",
              )}
            >
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                {t.channel === "sms" ? <DevicePhoneMobileIcon className="h-4 w-4" /> : <ChatBubbleLeftIcon className="h-4 w-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={cn("truncate text-sm", t.staff_unread > 0 ? "font-semibold" : "font-medium")}>{t.display_name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{chatTime(t.last_message_at)}</span>
                </div>
                <p className={cn("truncate text-sm", t.staff_unread > 0 ? "text-foreground" : "text-muted-foreground")}>{t.preview || " "}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {t.needs_attention && <Badge variant="destructive" className="h-5 px-1.5 text-xs">Needs you</Badge>}
                  {t.staff_unread > 0 && <Badge className="h-5 px-1.5 text-xs">{t.staff_unread} new</Badge>}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section aria-label="Chat" className={cn("min-h-0 min-w-0 flex-1 flex-col md:flex", selected ? "flex" : "hidden")}>
        {selected ? (
          <ThreadView key={selected} id={selected} onBack={() => navigate("/inbox")} onChanged={loadList} />
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">Pick a chat to read it.</div>
        )}
      </section>
    </div>
  );
}

function ThreadView({ id, onBack, onChanged }: { id: number; onBack: () => void; onChanged: () => void }) {
  // The last copy of this chat shows at once while a fresh one loads.
  const [detail, setDetailNow] = useState<ThreadDetail | null>(() => recallChat<ThreadDetail>(`inbox/${id}`));
  const setDetail = (next: ThreadDetail, asked: number) => {
    rememberChat(`inbox/${id}`, next, asked);
    setDetailNow((old) => (sameData(old, next) ? old : next));
  };
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // The tab picks who answers the client. The plus button in the box starts a staff note instead.
  const [tab, setTab] = useState<ReplyWay>("reply");
  const [note, setNote] = useState(false);
  const way: ReplyWay = note ? "note" : tab;
  // Words written as a note never turn into a text to the client: leaving the note empties the box.
  const stopNote = () => { if (note) setDraft(""); setNote(false); };
  const setWay = (next: ReplyWay) => { setTab(next); stopNote(); };
  const box = useRef<HTMLTextAreaElement>(null);
  const ways = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stop = false;
    const read = async (markRead: boolean) => {
      try {
        const asked = chatLogin();
        const d = await api<ThreadDetail>(markRead ? "POST" : "GET", `/api/chat/threads/${id}${markRead ? "/read" : ""}`);
        if (stop) return;
        setDetail(d, asked);
        setError(null);
        // New messages arrived while the chat is open: they are read.
        if (!markRead && d.thread.staff_unread > 0) read(true);
        if (markRead) onChanged();
      } catch (err) {
        if (!stop) setError(err instanceof Error ? err.message : "Could not load the chat.");
      }
    };
    read(true);
    const timer = window.setInterval(() => read(false), THREAD_POLL_MS);
    return () => { stop = true; window.clearInterval(timer); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const count = detail?.messages.length ?? 0;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [count, detail?.typing]);

  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const asked = chatLogin();
      setDetail(await api<ThreadDetail>("POST", `/api/chat/threads/${id}/${path}`, body), asked);
      onChanged();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const send = async (e?: Event) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    const sent = way === "ask" ? await act("ask", { body }) : await act("messages", { body, note: way === "note" });
    if (sent) { setDraft(""); setNote(false); }
  };

  if (!detail) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        <Button variant="ghost" className="mb-2 md:hidden" onClick={onBack}><ChevronLeftIcon className="h-4 w-4" /> Inbox</Button>
        <p className={error ? "text-destructive" : ""}>{error ?? "Loading..."}</p>
      </div>
    );
  }
  const { thread } = detail;
  const name = detail.agent_name || "Assistant";
  const words = replyWords(way, name);
  const WAY_ICONS = { reply: PencilSquareIcon, ask: ChatBubbleLeftRightIcon, note: DocumentTextIcon };
  const noteLabel = noteButtonLabel(note);

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="glass-head sticky top-0 z-10">
          <header className="flex flex-wrap items-center gap-2 px-3 py-3 sm:px-4">
            <Button variant="ghost" size="icon" className="h-11 w-11 md:hidden" aria-label="Back to the inbox" onClick={onBack}>
              <ChevronLeftIcon className="h-5 w-5" />
            </Button>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-semibold">{thread.display_name}</h2>
              <p className="truncate text-xs text-muted-foreground">
                {thread.channel === "sms" ? "Text messages" : "Web chat"}{thread.phone ? ` · ${thread.phone}` : ""}
              </p>
            </div>
          </header>
          {thread.needs_attention && (
            <p className="bg-destructive/10 px-4 py-2 text-sm text-destructive">This client is waiting for a barber. Write a reply below.</p>
          )}
        </div>
        <div className="space-y-2 px-3 py-4 sm:px-4" aria-live="polite">
          {detail.messages.map((m) => <StaffBubble key={m.id} message={m} />)}
          {detail.typing && <p className="px-1 text-xs text-muted-foreground">{name} is writing...</p>}
          <div ref={end} />
        </div>
      </div>

      {error && <p role="alert" className="px-4 pb-2 text-sm text-destructive">{error}</p>}
      <form onSubmit={send} className={cn("space-y-2 border-t px-3 py-3 sm:px-4", way === "note" && "bg-warning-soft")}>
        <div
          ref={ways} role="radiogroup" aria-label="How to answer" className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1"
          onKeyDown={(e) => {
            const next = nextChoice(REPLY_WAYS, way, e.key);
            if (!next) return;
            e.preventDefault();
            setWay(next);
            ways.current?.querySelector<HTMLButtonElement>(`[data-way="${next}"]`)?.focus();
          }}
        >
          {REPLY_WAYS.map((value) => {
            const Icon = WAY_ICONS[value];
            const on = !note && tab === value;
            return (
              <button
                key={value} type="button" role="radio" aria-checked={on} tabIndex={tab === value ? 0 : -1} data-way={value} onClick={() => setWay(value)}
                className={cn(
                  "flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "bg-card text-foreground shadow-soft" : "text-muted-foreground active:bg-press",
                )}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" /> <span className="truncate">{replyWords(value, name).tab}</span>
              </button>
            );
          })}
        </div>
        <label htmlFor="inbox-reply" className="sr-only">{words.label}</label>
        <div className={cn("rounded-2xl border border-input bg-card focus-within:ring-2 focus-within:ring-ring", note && "border-warning")}>
          {note && (
            <p className="flex items-center gap-1.5 px-3 pt-2 text-xs font-medium text-warning-foreground">
              <DocumentTextIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> {words.label}
            </p>
          )}
          <textarea
            ref={box} id="inbox-reply" rows={2} maxLength={2000} value={draft} placeholder={words.placeholder} aria-describedby="inbox-reply-help"
            onInput={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } }}
            className="block w-full resize-none bg-transparent px-3 pt-2 text-base focus:outline-none sm:text-sm"
          />
          <div className="flex items-center gap-2 p-1.5">
            <button
              type="button" aria-label={noteLabel} title={noteLabel}
              onClick={() => { if (note) stopNote(); else setNote(true); box.current?.focus(); }}
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-press",
                note ? "bg-warning-soft text-warning-foreground" : "bg-muted text-foreground",
              )}
            >
              <PlusIcon className={cn("h-5 w-5 transition-transform duration-150 ease-(--ease-out)", note && "rotate-45")} aria-hidden="true" />
            </button>
            <p id="inbox-reply-help" className="min-w-0 flex-1 text-xs text-muted-foreground">{words.help}</p>
            <Button type="submit" className="min-h-11 shrink-0 rounded-full" disabled={busy || !draft.trim()}>{words.send}</Button>
          </div>
        </div>
      </form>
    </>
  );
}

function StaffBubble({ message }: { message: ChatMessage }) {
  if (message.sender === "system") {
    return <p className="py-1 text-center text-xs text-muted-foreground">Shown to the client: {message.body}</p>;
  }
  if (message.sender === "note") {
    return (
      <div className="mx-auto flex max-w-[90%] items-start gap-2 rounded-2xl border border-warning-border bg-warning-soft px-3 py-2 text-sm text-warning-foreground">
        <DocumentTextIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="min-w-0 whitespace-pre-wrap break-words"><span className="font-medium">Only staff see this. </span>{message.body}</p>
      </div>
    );
  }
  const theirs = message.sender === "client";
  const failed = message.delivery_status.startsWith("failed");
  return (
    <div className={cn("flex flex-col", theirs ? "items-start" : "items-end")}>
      <p className={cn(
        "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-snug",
        theirs ? "rounded-bl-md bg-muted" : message.sender === "agent" ? "rounded-br-md bg-secondary text-secondary-foreground" : "rounded-br-md bg-primary text-primary-foreground",
        failed && "ring-2 ring-destructive",
      )}>
        {message.body}
      </p>
      <span className={cn("mt-0.5 px-1 text-xs", failed ? "text-destructive" : "text-muted-foreground")}>
        {theirs ? "Client" : message.sender === "agent" ? "Assistant" : "You"} · {chatTime(message.created_at)}
        {failed ? ` · Not delivered${message.delivery_status.includes(":") ? ` (${message.delivery_status.split(":").slice(1).join(":").trim()})` : ""}` : ""}
      </span>
    </div>
  );
}
