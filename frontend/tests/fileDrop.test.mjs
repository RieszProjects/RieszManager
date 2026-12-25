import assert from "node:assert/strict";
import { test } from "node:test";
import { droppedFiles, isFileDrag } from "../src/features/composer/fileDrop.ts";

const file = new File(["attachment"], "附件.txt");
const image = new File(["image"], "test.png");
const item = (value) => ({ kind: "file", getAsFile: () => value });

test("file drags are recognized before the browser discloses the files", () => {
  assert.ok(isFileDrag({ types: ["Files"], files: [], items: [] }));
  assert.ok(isFileDrag({ types: [], files: [], items: [item(null)] }));
  assert.ok(isFileDrag({ types: [], files: [file] }));
  assert.equal(isFileDrag({ types: ["text/plain"], files: [], items: [{ kind: "string" }] }), false);
});

test("drop snapshots the file list once, preserving order when items expose the same files", () => {
  const data = { files: [image, file], items: [item(image), item(file)] };
  const result = droppedFiles(data);
  data.files.length = 0;
  assert.deepEqual(result, [image, file]);
});

test("drop reads file items if the file list is empty and ignores text and unreadable items", () => {
  const data = { files: [], items: [item(file), { kind: "string" }, item(null), item(image)] };
  assert.deepEqual(droppedFiles(data), [file, image]);
});
