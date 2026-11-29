/** The reply box in a client chat: the barber replies, asks the assistant to reply, or writes a staff note (the plus button). */

/** How the barber answers a client: with their own words, through the assistant, or not at all (a note). */
export type ReplyWay = "reply" | "ask" | "note";
/** The tabs above the box. A note is not a tab: the plus button in the box starts one. */
export const REPLY_WAYS: ReplyWay[] = ["reply", "ask"];

/** The words on the plus button, which starts a note and stops it again. */
export function noteButtonLabel(writingNote: boolean): string {
  return writingNote ? "Stop the note" : "Add a note";
}

/** The words on the reply box for each way. `name` is the assistant's name. */
export function replyWords(way: ReplyWay, name: string): { tab: string; label: string; placeholder: string; help: string; send: string } {
  if (way === "ask") {
    return {
      tab: `Ask ${name}`, label: `Request to ${name}`, placeholder: `Tell ${name} what to say`,
      help: `Only ${name} reads this. ${name} writes the text to the client.`, send: `Ask ${name}`,
    };
  }
  if (way === "note") {
    return { tab: "Note", label: "Staff note", placeholder: "Write a note", help: "For staff only. The client never sees it.", send: "Save note" };
  }
  return {
    tab: "Reply", label: "Reply", placeholder: "Write a reply",
    help: `The client gets your words. ${name} still answers common questions.`, send: "Send",
  };
}

/** Arrow keys move between the choices, like a set of radio buttons. Returns the new choice, or null. */
export function nextChoice<T>(choices: readonly T[], current: T, key: string): T | null {
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  const at = choices.indexOf(current);
  if (step === 0 || at < 0) return null;
  return choices[(at + step + choices.length) % choices.length];
}
