import { useEffect, useRef, useState } from "preact/hooks";
import { ArrowUpIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { cn } from "@/lib/utils";
import { chatLogin, rememberChat } from "@/lib/chat-cache";
import { HINT_STAY_MS, letterDelays, tollyHints } from "@/lib/phone-nav";
import type { View } from "../types";

/** One hint, drawn letter by letter so each letter can move on its own. */
function HintLetters({ text, motion }: { text: string; motion?: "hint-in" | "hint-out" }) {
  const delays = letterDelays(text);
  return (
    <span className={cn("absolute inset-0 block overflow-hidden whitespace-nowrap", motion)}>
      {Array.from(text).map((letter, i) => (
        <span key={i} className="hint-letter" style={{ animationDelay: `${delays[i] + (motion === "hint-in" ? 90 : 0)}ms` }}>{letter}</span>
      ))}
    </span>
  );
}

/**
 * The grey hints in the empty box. They take turns: the letters of the old hint
 * slide up and away one after another, while the letters of the next one slide in.
 */
function RotatingHint({ hints }: { hints: string[] }) {
  const list = hints.join("\n");
  const [turn, setTurn] = useState({ list, n: 0 });
  // A new screen starts again at its first hint.
  const n = turn.list === list ? turn.n : 0;
  const text = hints[n % hints.length] ?? "";

  useEffect(() => {
    if (hints.length < 2) return;
    const timer = setInterval(() => {
      // People who asked their phone for less motion keep one still hint.
      const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!document.hidden && !still) setTurn((t) => ({ list, n: (t.list === list ? t.n : 0) + 1 }));
    }, HINT_STAY_MS);
    return () => clearInterval(timer);
  }, [list]);

  // Remember the hint before this one, so it can slide away.
  // A new list (another screen, or the name from Settings just loaded) swaps at once, with no motion.
  const seen = useRef<{ list: string; text: string; leaving: string | null; moves: number }>({ list, text, leaving: null, moves: 0 });
  if (seen.current.list !== list) seen.current = { list, text, leaving: null, moves: 0 };
  else if (seen.current.text !== text) seen.current = { list, text, leaving: seen.current.text, moves: seen.current.moves + 1 };
  const { leaving, moves } = seen.current;

  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 right-1 my-2.5 block h-6 text-base leading-6 text-muted-foreground">
      {leaving !== null && <HintLetters key={`out-${moves}`} text={leaving} motion="hint-out" />}
      <HintLetters key={moves > 0 ? `in-${moves}` : `still-${list}`} text={text} motion={moves > 0 ? "hint-in" : undefined} />
    </span>
  );
}

/**
 * The box where the barber writes to the assistant. `onSend` must throw when the message is not sent, so the words stay.
 * With `hints`, the empty box shows them in turn. Without, it shows "Message <name>".
 */
export function TollyInput({ id, name, hints, onSend, className }: { id: string; name: string; hints?: string[]; onSend: (text: string) => Promise<void>; className?: string }) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  // A held Enter key must not send the same words twice.
  const busy = useRef(false);

  const moving = hints !== undefined && hints.length > 0;

  const send = async () => {
    const body = draft.trim();
    if (!body || busy.current) return;
    busy.current = true;
    setSending(true);
    // Empty the box at once, so sending never feels slow.
    setDraft("");
    try {
      await onSend(body);
    } catch {
      // The caller shows the problem. The words go back in the box, in front of anything typed since.
      setDraft((now) => (now.trim() ? `${body} ${now}` : body));
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); send(); }}
      className={cn("flex touch-none items-end gap-1 rounded-[1.75rem] glass p-1.5 focus-within:ring-2 focus-within:ring-ring", className)}
    >
      <label htmlFor={id} className="sr-only">Message to {name}</label>
      <div className="relative flex min-w-0 flex-1">
        {moving && !draft && <RotatingHint hints={hints} />}
        <textarea
          id={id} rows={1} maxLength={2000} value={draft} placeholder={hints?.[0] ?? `Message ${name}`}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          className={cn(
            "max-h-40 min-h-11 flex-1 touch-pan-y resize-none overscroll-contain bg-transparent px-3 py-2.5 text-base focus:outline-none",
            // The moving hint stands in for the placeholder, which stays for screen readers.
            moving ? "placeholder:text-transparent" : "placeholder:text-muted-foreground",
          )}
        />
      </div>
      <button
        type="submit"
        disabled={!draft.trim() || sending}
        aria-label="Send"
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-tint disabled:pointer-events-none disabled:bg-none disabled:bg-press disabled:[--glass-bg-solid:var(--press)] disabled:text-muted-foreground disabled:shadow-none disabled:inset-shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ArrowUpIcon className="h-5 w-5" aria-hidden="true" />
      </button>
    </form>
  );
}

/**
 * The assistant's input on the other screens. Sending a message adds it to the
 * main chat with the assistant and opens that chat, where the answer shows.
 * The grey hint in the box changes with the screen.
 */
export function TollyBar({ screen, onSent }: { screen: View; onSent: () => void }) {
  const [name, setName] = useState("Tolly");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    api<{ agent_name: string }>("GET", "/api/assistant/threads")
      .then((chat) => { if (!stop && chat.agent_name) setName(chat.agent_name); })
      .catch(() => { /* Keep the default name. */ });
    return () => { stop = true; };
  }, []);

  const send = async (body: string) => {
    setError(null);
    try {
      const asked = chatLogin();
      // The main chat opens with this message in it, with no wait.
      rememberChat("/api/assistant", await api<unknown>("POST", "/api/assistant/messages", { body }), asked);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send. Try again.");
      throw err;
    }
    onSent();
  };

  return (
    <div className="print:hidden">
      {error && <p role="alert" className="mx-1 mb-1.5 rounded-xl border border-hairline bg-card px-3 py-2 text-sm text-destructive shadow-soft">{error}</p>}
      <TollyInput id="tolly-bar-message" name={name} hints={tollyHints(screen, name)} onSend={send} />
    </div>
  );
}
