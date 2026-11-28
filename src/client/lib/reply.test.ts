import assert from "node:assert/strict";
import { test } from "node:test";
import { nextChoice, REPLY_WAYS, replyWords } from "./reply.ts";

test("replyWords: each way has its own words, with the assistant's name", () => {
  assert.equal(replyWords("reply", "Tolly").send, "Send");
  assert.equal(replyWords("ask", "Tolly").send, "Ask Tolly");
  assert.equal(replyWords("ask", "Max").placeholder, "Tell Max what to say");
  assert.equal(replyWords("note", "Tolly").send, "Save note");
  assert.match(replyWords("ask", "Tolly").help, /Only Tolly reads this/);
  assert.match(replyWords("note", "Tolly").help, /client never sees/);
});

test("nextChoice: arrow keys move and wrap around", () => {
  assert.equal(nextChoice(REPLY_WAYS, "reply", "ArrowRight"), "ask");
  assert.equal(nextChoice(REPLY_WAYS, "note", "ArrowRight"), "reply");
  assert.equal(nextChoice(REPLY_WAYS, "reply", "ArrowLeft"), "note");
  assert.equal(nextChoice(REPLY_WAYS, "ask", "ArrowDown"), "note");
  assert.equal(nextChoice(REPLY_WAYS, "ask", "ArrowUp"), "reply");
});

test("nextChoice: other keys and unknown choices do nothing", () => {
  assert.equal(nextChoice(REPLY_WAYS, "reply", "Enter"), null);
  assert.equal(nextChoice(REPLY_WAYS, "reply", "a"), null);
  assert.equal(nextChoice(["a", "b"], "z", "ArrowRight"), null);
  assert.equal(nextChoice([], "z", "ArrowRight"), null);
});
