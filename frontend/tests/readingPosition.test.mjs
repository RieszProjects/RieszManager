import test from "node:test";
import assert from "node:assert/strict";
import { replayAnchor, rowsRelocated } from "../src/features/chat/readingPosition.ts";

const user = (key, text, uuid = null) => ({ kind: "user", key, text, uuid });
const replayIndex = (before, after, index) => replayAnchor(before, after, [{ index, offset: 0 }])?.index ?? -1;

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

test("partial overlaps and reorders need restoration even if the head and tail match", () => {
  const page = [user("a", "a"), user("b", "b"), user("c", "c")];
  const older = user("older", "older");
  assert.equal(rowsRelocated(page, [...page, older]), false);
  assert.equal(rowsRelocated(page, [older, ...page]), false);
  assert.equal(rowsRelocated(page, [page[0], older, ...page.slice(1)]), true);
  assert.equal(rowsRelocated(page, page.toReversed()), true);
  assert.equal(rowsRelocated(page, page.slice(1)), true);
});

test("a vanished top row yields to a visible neighbour with its original screen offset", () => {
  const before = [user("temp", "temp"), user("anchor", "stable")];
  const after = [user("x", "temp"), before[1], user("y", "y"), user("z", "z")];
  const visible = [{ index: 0, offset: -22 }, { index: 1, offset: 38 }];
  const anchor = replayAnchor(before, after, visible);
  assert.deepEqual(anchor, { index: 1, offset: 38 });
  assert.deepEqual(replayAnchor(after, before, [anchor]), { index: 1, offset: 38 });
});

test("a recycled key cannot override a different stable UUID", () => {
  const page = [user("0", "old", "stable")];
  assert.equal(replayIndex(page, [user("0", "new", "other"), user("1", "old", "stable")], 0), 1);
});
