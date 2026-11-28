import { useEffect, useRef, useState } from "preact/hooks";
import { ArrowUpIcon } from "@heroicons/react/24/outline";
import { api } from "../api";
import { cn } from "@/lib/utils";
import { tollyHint } from "@/lib/phone-nav";
import type { View } from "../types";

/** The box where the barber writes to the assistant. `onSend` must throw when the message is not sent, so the words stay. */
export function TollyInput({ id, name, hint, onSend, className }: { id: string; name: string; hint?: string; onSend: (text: string) => Promise<void>; className?: string }) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  // A held Enter key must not send the same words twice.
  const busy = useRef(false);

  const send = async () => {
    const body = draft.trim();
    if (!body || busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      await onSend(body);
      setDraft("");
    } catch {
      // The caller shows the problem. The words stay in the box.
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
      <textarea
        id={id} rows={1} maxLength={2000} value={draft} placeholder={hint ?? `Message ${name}`}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
        className="max-h-40 min-h-11 flex-1 touch-pan-y resize-none overscroll-contain bg-transparent px-3 py-2.5 text-base placeholder:text-muted-foreground focus:outline-none"
      />
      <button
        type="submit"
        disabled={sending || !draft.trim()}
        aria-label="Send"
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full glass-tint disabled:pointer-events-none disabled:bg-none disabled:bg-press disabled:[--glass-bg-solid:var(--press)] disabled:text-muted-foreground disabled:shadow-none disabled:inset-shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ArrowUpIcon className="h-5 w-5" aria-hidden="true" />
      </button>
    </form>
  );
}

/**
 * The assistant's input on the other screens. Sending a message starts a new
 * chat with the assistant and opens it, where the answer shows.
 * The grey hint in the box changes with the screen.
 */
export function TollyBar({ screen, onSent }: { screen: View; onSent: (threadId: number) => void }) {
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
    let thread: { id: number };
    try {
      thread = await api<{ id: number }>("POST", "/api/assistant/threads", { body });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send. Try again.");
      throw err;
    }
    onSent(thread.id);
  };

  return (
    <div className="print:hidden">
      {error && <p role="alert" className="mx-1 mb-1.5 rounded-xl border border-hairline bg-card px-3 py-2 text-sm text-destructive shadow-soft">{error}</p>}
      <TollyInput id="tolly-bar-message" name={name} hint={tollyHint(screen, name)} onSend={send} />
    </div>
  );
}
