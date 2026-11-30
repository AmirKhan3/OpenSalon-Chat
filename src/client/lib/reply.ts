/** The reply box in a client chat: the barber replies, or writes a staff note (the plus button). */

/** What the barber writes: a text to the client, or a note for staff only. */
export type ReplyWay = "reply" | "note";

/** The words on the plus button, which starts a note and stops it again. */
export function noteButtonLabel(writingNote: boolean): string {
  return writingNote ? "Stop the note" : "Add a note";
}

/** The line above the box: the assistant answers the easy texts by itself. `name` is the assistant's name. */
export function autoAnswerNote(name: string): string {
  return `${name} will auto-answer common questions.`;
}

/** The words on the reply box for each way. */
export function replyWords(way: ReplyWay): { label: string; placeholder: string; help: string; send: string } {
  if (way === "note") {
    return { label: "Staff note", placeholder: "Write a note", help: "For staff only. The client never sees it.", send: "Save note" };
  }
  return { label: "Reply", placeholder: "Write a reply", help: "The client gets your words.", send: "Send" };
}

/** Arrow keys move between the choices, like a set of radio buttons. Returns the new choice, or null. */
export function nextChoice<T>(choices: readonly T[], current: T, key: string): T | null {
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  const at = choices.indexOf(current);
  if (step === 0 || at < 0) return null;
  return choices[(at + step + choices.length) % choices.length];
}
