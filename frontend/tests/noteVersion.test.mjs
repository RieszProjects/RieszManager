import assert from "node:assert/strict";
import test from "node:test";
import { noteResponseIsFresh } from "../src/features/notes/noteVersion.ts";

const note = (id, updatedAt) => ({ id, updatedAt });

test("an older note response cannot replace a newer cached version", () => {
  const current = note("n1", 200);
  assert.equal(noteResponseIsFresh(current, note("n1", 100)), false);
  assert.equal(noteResponseIsFresh(current, note("n1", 200)), true);
  assert.equal(noteResponseIsFresh(current, note("n1", 300)), true);
});

test("the first response for a note or a different id is accepted", () => {
  assert.equal(noteResponseIsFresh(undefined, note("n1", 100)), true);
  assert.equal(noteResponseIsFresh(note("n1", 200), note("n2", 100)), true);
});

test("the delayed save sequence keeps the newer remote version", () => {
  let cached = note("n1", 100);
  const firstSave = note("n1", 110);
  const remoteEdit = note("n1", 120);

  // The remote update arrives over WS and is cached first.
  if (noteResponseIsFresh(cached, remoteEdit)) cached = remoteEdit;
  assert.equal(cached.updatedAt, 120);

  // The first save's HTTP response arrives late and must be ignored in both branches.
  if (noteResponseIsFresh(cached, firstSave)) cached = firstSave;
  assert.equal(cached.updatedAt, 120);
});
