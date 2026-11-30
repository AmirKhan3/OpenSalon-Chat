import assert from "node:assert/strict";
import { test } from "node:test";
import { autoAnswerNote, nextChoice, noteButtonLabel, replyWords } from "./reply.ts";

test("replyWords: a reply and a note have their own words", () => {
  assert.equal(replyWords("reply").send, "Send");
  assert.equal(replyWords("reply").help, "The client gets your words.");
  assert.equal(replyWords("note").send, "Save note");
  assert.match(replyWords("note").help, /client never sees/);
});

test("the plus button starts a note and stops it", () => {
  assert.equal(noteButtonLabel(false), "Add a note");
  assert.equal(noteButtonLabel(true), "Stop the note");
});

test("the line above the box says the assistant answers common questions, by its own name", () => {
  assert.equal(autoAnswerNote("Tolly"), "Tolly will auto-answer common questions.");
  assert.equal(autoAnswerNote("Max"), "Max will auto-answer common questions.");
});

test("nextChoice: arrow keys move and wrap around", () => {
  assert.equal(nextChoice(["a", "b", "c"], "a", "ArrowRight"), "b");
  assert.equal(nextChoice(["a", "b", "c"], "c", "ArrowDown"), "a");
  assert.equal(nextChoice(["a", "b", "c"], "a", "ArrowLeft"), "c");
  assert.equal(nextChoice(["a", "b", "c"], "b", "ArrowUp"), "a");
});

test("nextChoice: other keys and unknown choices do nothing", () => {
  assert.equal(nextChoice(["a", "b"], "a", "Enter"), null);
  assert.equal(nextChoice(["a", "b"], "z", "ArrowRight"), null);
  assert.equal(nextChoice([], "z", "ArrowRight"), null);
});
