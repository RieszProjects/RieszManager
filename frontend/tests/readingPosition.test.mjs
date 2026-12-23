import test from "node:test";
import assert from "node:assert/strict";
import { replayIndex } from "../src/features/chat/readingPosition.ts";

const user = (key, text, uuid = null) => ({ kind: "user", key, text, uuid });

test("a full replay with regenerated keys keeps the visible occurrence in the recent page", () => {
  const page = Array.from({ length: 160 }, (_, i) => user("old" + i, "prompt " + i));
  const replay = Array.from({ length: 960 }, (_, i) => user("new" + i, "prompt " + (i % 160)));
  assert.equal(replayIndex(page, replay, 142), 942);
  assert.equal(replayIndex(replay, page, 942), 142);
});

test("stable keys and UUIDs survive edits, inserts, and new messages at the end", () => {
  const page = [user("a", "hello"), user("b", "hello", "stable")];
  const replay = [user("x", "new"), user("a", "edited"), user("y", "edited", "stable"), user("z", "hello")];
  assert.equal(replayIndex(page, replay, 0), 1);
  assert.equal(replayIndex(page, replay, 1), 2);
});

test("folded tools and regenerated assistant messages can be found without a common key", () => {
  const reply = (key) => ({ kind: "assistant", key, blocks: [{ type: "text", text: "answer" }] });
  const fold = (key) => ({ kind: "turn-fold", key, details: [{ kind: "assistant", blocks: [{ type: "tool", id: "tool1" }] }] });
  const old = [fold("a"), reply("b")];
  const next = [user("x", "first"), fold("c"), reply("d"), user("y", "last")];
  assert.equal(replayIndex(old, next, 0), 1);
  assert.equal(replayIndex(old, next, 1), 2);
});

test("an unmatched row keeps its distance from the tail within the available page", () => {
  const old = [user("a", "a"), user("b", "b")];
  const next = [user("x", "x"), user("y", "y"), user("z", "z")];
  assert.equal(replayIndex(old, next, 0), 1);
  assert.equal(replayIndex(next, old, 0), 0);
  assert.equal(replayIndex(old, [], 1), -1);
});
