/**
 * The assistant chats this screen has already shown, kept in memory only.
 * Going back to the list, or opening a chat again, shows the last copy at once while a fresh one loads.
 * Nothing is written to the phone. Logging out forgets it all.
 */
const KEEP = 30;
const seen = new Map<string, unknown>();
// Goes up on every logout. An answer that was asked for before the logout must not be kept after it.
let login = 0;

/** Read this before asking the server, and hand it to `rememberChat` with the answer. */
export function chatLogin(): number {
  return login;
}

/** Keeps the newest copy. The oldest ones go when there are too many. An answer from before the last logout is dropped. */
export function rememberChat(key: string, value: unknown, askedAt: number = login): void {
  if (askedAt !== login) return;
  seen.delete(key);
  seen.set(key, value);
  while (seen.size > KEEP) {
    const oldest = seen.keys().next().value;
    if (oldest === undefined) break;
    seen.delete(oldest);
  }
}

export function recallChat<T>(key: string): T | null {
  return (seen.get(key) as T | undefined) ?? null;
}

export function forgetChats(): void {
  login += 1;
  seen.clear();
}

/** True when the server sent the same thing as last time, so the screen has nothing to draw again. */
export function sameData(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * A card in a chat starts small. It gets a "Show all" button only when a good part of it is hidden:
 * a card that is just a little too tall shows in full.
 */
export const CARD_SMALL_PX = 232;
export function cardIsLong(fullHeight: number, small = CARD_SMALL_PX, slack = 72): boolean {
  return fullHeight > small + slack;
}
