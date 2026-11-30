import { test } from "node:test";
import assert from "node:assert/strict";
import { CARD_SMALL_PX, cardIsLong, chatLogin, forgetChats, recallChat, rememberChat, sameData } from "./chat-cache";

test("a chat that was shown comes back at once, and logging out forgets it", () => {
  forgetChats();
  assert.equal(recallChat("list"), null);
  rememberChat("list", { threads: [1] });
  assert.deepEqual(recallChat("list"), { threads: [1] });
  rememberChat("list", { threads: [1, 2] });
  assert.deepEqual(recallChat("list"), { threads: [1, 2] });
  forgetChats();
  assert.equal(recallChat("list"), null);
});

test("only the newest chats are kept", () => {
  forgetChats();
  for (let i = 0; i < 40; i++) rememberChat(`chat-${i}`, i);
  assert.equal(recallChat("chat-0"), null);
  assert.equal(recallChat("chat-9"), null);
  assert.equal(recallChat("chat-10"), 10);
  assert.equal(recallChat("chat-39"), 39);
  // Using a chat again keeps it.
  rememberChat("chat-10", 10);
  rememberChat("chat-40", 40);
  assert.equal(recallChat("chat-10"), 10);
  assert.equal(recallChat("chat-11"), null);
  forgetChats();
});

test("the same answer from the server is not drawn again", () => {
  assert.equal(sameData({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }), true);
  assert.equal(sameData({ a: 1 }, { a: 2 }), false);
  assert.equal(sameData(null, null), true);
  assert.equal(sameData(null, { a: 1 }), false);
});

test("a card gets a Show all button only when a good part is hidden", () => {
  assert.equal(cardIsLong(100), false);
  assert.equal(cardIsLong(CARD_SMALL_PX), false);
  assert.equal(cardIsLong(CARD_SMALL_PX + 60), false);
  assert.equal(cardIsLong(CARD_SMALL_PX + 73), true);
  assert.equal(cardIsLong(900), true);
});

test("an answer that comes back after logout is not kept for the next person", () => {
  forgetChats();
  const asked = chatLogin();
  rememberChat("list", { threads: ["before"] }, asked);
  assert.deepEqual(recallChat("list"), { threads: ["before"] });
  forgetChats();
  // The server answers a request from before the logout.
  rememberChat("list", { threads: ["late"] }, asked);
  assert.equal(recallChat("list"), null);
  // A request made after it is kept.
  rememberChat("list", { threads: ["new"] }, chatLogin());
  assert.deepEqual(recallChat("list"), { threads: ["new"] });
  forgetChats();
});
