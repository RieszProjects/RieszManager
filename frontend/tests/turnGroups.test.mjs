import assert from "node:assert/strict";
import test from "node:test";
import { buildTranscriptRows, isTurnFoldRow, isUserOutputTool } from "../src/features/chat/turnGroups.ts";

let seq = 0;
const base = (key, ts = "2026-12-20T00:00:00Z") => ({ key, seq: ++seq, ts, uuid: null });
const user = (key, text, origin = null) => ({ ...base(key), kind: "user", text, images: [], origin });
const assistant = (key, blocks, extra = {}) => ({
  ...base(key), kind: "assistant", msgId: key, model: "claude-opus-5-5", synthetic: false, blocks, stopReason: null, ...extra,
});
const tool = (id, name = "Read", isError = false) => ({
  type: "tool", id, name, input: { file_path: `/tmp/${id}` },
  result: { text: isError ? "boom" : "ok", truncated: false, isError, images: [] },
});
const thinking = (text = "想一下") => ({ type: "thinking", text, redacted: false });
const text = (t) => ({ type: "text", text: t });
const notice = (key, level = "warning", t = "注意") => ({ ...base(key), kind: "notice", subtype: null, level, text: t });

test("folding is opt-in: disabled by default and returns the original items untouched", () => {
  const items = [
    user("u1", "修 bug"),
    assistant("a1", [thinking(), text("我先看看"), tool("t1", "Read")]),
    assistant("a2", [tool("t2", "Edit")]),
    assistant("a3", [text("已经修好了")]),
  ];
  const off = buildTranscriptRows(items, false);
  assert.equal(off, items, "omitted foldEnabled returns the exact original array");
  assert.ok(off.every((r) => !isTurnFoldRow(r)));
  const explicitOff = buildTranscriptRows(items, true, false);
  assert.equal(explicitOff, items);
  assert.ok(explicitOff.every((r) => !isTurnFoldRow(r)));
});

test("plain Q&A turns without tools or thinking stay unfolded", () => {
  const items = [user("u1", "你好"), assistant("a1", [text("你好！")])];
  const rows = buildTranscriptRows(items, false, true);
  assert.deepEqual(rows.map((r) => r.key), ["u1", "a1"]);
  assert.ok(rows.every((r) => !isTurnFoldRow(r)));
});

test("completed turn folds thinking, tools and intermediate text, keeping prompt and final answer visible", () => {
  const items = [
    user("u1", "修 bug"),
    assistant("a1", [thinking(), text("我先看看"), tool("t1", "Read")]),
    assistant("a2", [tool("t2", "Edit")]),
    assistant("a3", [thinking("总结"), text("已经修好了")]),
  ];
  const rows = buildTranscriptRows(items, false, true);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].key, "u1");
  assert.ok(isTurnFoldRow(rows[1]));
  assert.equal(rows[1].key, "fold:a1");
  assert.equal(rows[1].active, false);
  assert.equal(rows[1].toolCount, 2);
  assert.equal(rows[1].stepCount, 3); // 2 thinking + 1 intermediate text
  assert.equal(rows[1].hasError, false);
  assert.deepEqual(rows[1].details.map((d) => d.key), ["a1", "a2", "a3"]);
  assert.equal(rows[2].key, "a3");
  assert.deepEqual(rows[2].blocks, [text("已经修好了")]);
});

test("final answer item stays whole and ordered when a visible block precedes a tool", () => {
  const items = [
    user("u1", "查一下"),
    assistant("a1", [text("先读文件"), tool("t1"), text("文件里是 X")], { modelNote: "claude-sonnet-5" }),
  ];
  const rows = buildTranscriptRows(items, false, true);
  assert.deepEqual(rows.map((r) => r.key), ["u1", "a1"]);
  assert.ok(rows.every((r) => !isTurnFoldRow(r)), "an interleaved final item cannot be split without reordering");
  assert.deepEqual(rows[1].blocks, [text("先读文件"), tool("t1"), text("文件里是 X")]);
  assert.equal(rows[1].modelNote, "claude-sonnet-5");
});

test("detail then visible still folds in order for assistant items before the final answer", () => {
  const items = [
    user("u1", "查一下"),
    assistant("a1", [text("先读文件"), tool("t1"), text("读完了")], { modelNote: "claude-sonnet-5" }),
    assistant("a2", [text("最终答复")]),
  ];
  const rows = buildTranscriptRows(items, false, true);
  assert.deepEqual(rows.map((r) => r.key), ["u1", "fold:a1", "a1", "a2"]);
  const fold = rows[1];
  assert.ok(isTurnFoldRow(fold));
  assert.equal(fold.toolCount, 1);
  assert.equal(fold.stepCount, 1);
  assert.deepEqual(fold.details[0].blocks, [text("先读文件"), tool("t1")]);
  assert.equal(fold.details[0].modelNote, undefined);
  assert.deepEqual(rows[2].blocks, [text("读完了")]);
  assert.equal(rows[2].modelNote, "claude-sonnet-5");
  assert.deepEqual(rows[3].blocks, [text("最终答复")]);
});

test("trailing tool call after the final answer text never folds the answer away (note_write / tool-only tail)", () => {
  // 1. Same item: text(正式答复) + tool(note_write 收尾) — both text and NoteShortcut stay visible.
  const sameItem = buildTranscriptRows([
    user("u1", "记一下"),
    assistant("a1", [text("正式答复"), tool("t1", "note_write")]),
  ], false, true);
  assert.deepEqual(sameItem.map((r) => r.key), ["u1", "a1"]);
  assert.deepEqual(sameItem[1].blocks, [text("正式答复"), tool("t1", "note_write")]);

  // 2. Same item with a non-exempt trailing tool: the whole mixed item stays visible in input order.
  const sameItemRead = buildTranscriptRows([
    user("u1", "答复后读文件"),
    assistant("a1", [text("正式答复"), tool("t1", "Read")]),
  ], false, true);
  assert.deepEqual(sameItemRead.map((r) => r.key), ["u1", "a1"]);
  assert.deepEqual(sameItemRead[1].blocks, [text("正式答复"), tool("t1", "Read")]);

  // 3. Separate trailing tool-only item after the final answer item.
  const toolTail = buildTranscriptRows([
    user("u1", "跑检查"),
    assistant("a1", [tool("t0", "Bash")]),
    assistant("a2", [text("正式答复")]),
    assistant("a3", [tool("t1", "task_status_set"), tool("t2", "Read")]),
  ], false, true);
  assert.deepEqual(toolTail.map((r) => r.key), ["u1", "fold:a1", "a2", "fold:a3"]);
  assert.deepEqual(toolTail[2].blocks, [text("正式答复")]);
  assert.equal(toolTail[1].toolCount, 1);
  assert.equal(toolTail[3].toolCount, 2);
});

test("multi-part text without tools is never mistaken for intermediate steps", () => {
  const single = buildTranscriptRows([
    user("u1", "写两段"),
    assistant("a1", [thinking(), text("第一段"), text("第二段")]),
  ], false, true);
  assert.deepEqual(single.map((r) => r.key), ["u1", "fold:a1", "a1"]);
  assert.deepEqual(single[2].blocks, [text("第一段"), text("第二段")]);

  const multi = buildTranscriptRows([
    user("u1", "分两条发"),
    assistant("a1", [text("第一段")]),
    assistant("a2", [text("第二段")]),
  ], false, true);
  assert.deepEqual(multi.map((r) => r.key), ["u1", "a1", "a2"]);
});

test("user-facing output tool cards stay in the main stream while execution tools fold", () => {
  const exemptNames = [
    "send_file", "mcp__riesz__send_file", "Run mcp_riesz_send_file",
    "Agent", "Task", "subAgentActivity", "browser_task", "subagent_start", "mcp__riesz__subagent_send",
    "note_write", "mcp__riesz__note_write",
  ];
  for (const name of exemptNames) assert.equal(isUserOutputTool(name), true, name);
  for (const name of ["Read", "Edit", "Bash", "note_list", "task_status_set", "mcp__other__send_file"]) {
    assert.equal(isUserOutputTool(name), false, name);
  }

  const items = [
    user("u1", "产出结果"),
    assistant("a1", [tool("t1", "Read"), tool("t2", "mcp__riesz__send_file")]),
    assistant("a2", [tool("t3", "Agent"), tool("t4", "Bash")]),
    assistant("a3", [tool("t5", "browser_task"), tool("t6", "note_write")]),
    assistant("a4", [text("都完成了")]),
  ];
  const rows = buildTranscriptRows(items, false, true);
  assert.deepEqual(rows.map((r) => r.key), ["u1", "fold:a1", "a1", "a2", "a3", "a4"]);
  assert.deepEqual(rows[2].blocks.map((b) => b.name), ["mcp__riesz__send_file"]);
  assert.deepEqual(rows[3].blocks.map((b) => b.name), ["Agent", "Bash"]);
  assert.deepEqual(rows[4].blocks.map((b) => b.name), ["browser_task", "note_write"]);
  assert.equal(rows[1].toolCount, 1);
});

test("mixed assistant blocks keep their exact input order while running and after completion", () => {
  const items = [
    user("u1", "把结果发出去"),
    assistant("a1", [text("正文"), tool("send", "send_file"), tool("status", "task_status_set")]),
  ];
  const flatten = (rows) => rows.flatMap((row) => (isTurnFoldRow(row) ? row.details : [row]))
    .filter((row) => row.kind === "assistant")
    .flatMap((row) => row.blocks.map((block) => block.type === "tool" ? block.id : block.text));

  for (const active of [true, false]) {
    const rows = buildTranscriptRows(items, active, true);
    assert.deepEqual(rows.map((r) => r.key), ["u1", "a1"]);
    assert.ok(rows.every((r) => !isTurnFoldRow(r)));
    assert.deepEqual(flatten(rows), ["正文", "send", "status"]);
  }

  // Control groups: these were already ordered and must keep folding.
  const detailThenVisible = buildTranscriptRows([
    user("u1", "思考后回答"),
    assistant("a1", [thinking(), text("最终答复")]),
  ], false, true);
  assert.deepEqual(detailThenVisible.map((r) => r.key), ["u1", "fold:a1", "a1"]);

  const toolThenCard = buildTranscriptRows([
    user("u1", "读文件然后发送"),
    assistant("a1", [tool("read", "Read"), tool("send", "send_file")], { modelNote: "model-x" }),
    assistant("a2", [text("完成")]),
  ], false, true);
  assert.deepEqual(toolThenCard.map((r) => r.key), ["u1", "fold:a1", "a1", "a2"]);
  assert.deepEqual(toolThenCard[1].details[0].blocks.map((b) => b.id), ["read"]);
  assert.deepEqual(toolThenCard[2].blocks.map((b) => b.id), ["send"]);
  assert.equal(toolThenCard[2].modelNote, "model-x");
});

test("only the newest turn is active while running, and historical turns stay inactive", () => {
  const items = [
    user("u1", "第一轮"),
    assistant("a1", [tool("t1"), text("答 1")]),
    user("u2", "第二轮"),
    assistant("a2", [tool("t2"), text("答 2")]),
  ];
  const running = buildTranscriptRows(items, true, true);
  const folds = running.filter(isTurnFoldRow);
  assert.deepEqual(folds.map((f) => [f.key, f.active]), [["fold:a1", false], ["fold:a2", true]]);
  const idle = buildTranscriptRows(items, false, true);
  assert.ok(idle.filter(isTurnFoldRow).every((f) => !f.active));
});

test("synthetic errors, notices and interruptions never fold away; tool errors are flagged", () => {
  const items = [
    user("u1", "跑命令"),
    assistant("a1", [tool("t1", "Bash", true), text("重试一下")]),
    assistant("a2", [tool("t2", "Bash")]),
    notice("n1", "error", "命令失败"),
    assistant("a3", [text("API Error: overloaded")], { synthetic: true, isError: true }),
    { ...base("i1"), kind: "interrupted" },
  ];
  const rows = buildTranscriptRows(items, false, true);
  assert.deepEqual(rows.map((r) => r.key), ["u1", "fold:a1", "a1", "fold:a2", "n1", "a3", "i1"]);
  const fold = rows[1];
  assert.ok(isTurnFoldRow(fold));
  assert.equal(fold.hasError, true);
  assert.deepEqual(fold.details.map((d) => d.key), ["a1"]);
  const second = rows[3];
  assert.ok(isTurnFoldRow(second));
  assert.equal(second.hasError, false);
  assert.deepEqual(second.details.map((d) => d.key), ["a2"]);
});

test("notice interleaved mid-turn splits folds in chronological order with independent fold keys", () => {
  const items = [
    user("u1", "第一轮"),
    assistant("a1", [tool("t1", "Bash")]),
    notice("n1", "info", "中途通知"),
    assistant("a2", [tool("t2", "Read")]),
    assistant("a3", [text("最终答复")]),
  ];
  const running = buildTranscriptRows(items, true, true);
  assert.deepEqual(running.map((r) => r.key), ["u1", "fold:a1", "n1", "fold:a2", "a3"]);
  const folds = running.filter(isTurnFoldRow);
  assert.deepEqual(folds.map((f) => [f.turnKey, f.active, f.toolCount]), [
    ["fold:a1", true, 1],
    ["fold:a2", true, 1],
  ]);
  assert.notEqual(folds[0].turnKey, folds[1].turnKey, "manual open state is tracked per fold, not per turn");

  const done = buildTranscriptRows(items, false, true);
  assert.deepEqual(done.map((r) => r.key), ["u1", "fold:a1", "n1", "fold:a2", "a3"]);
  assert.ok(done.filter(isTurnFoldRow).every((f) => !f.active));
});

test("command and bash items start turns; prelude items are preserved", () => {
  const items = [
    notice("n0", "info", "已交接"),
    { ...base("c1"), kind: "command", name: "/compact", args: "" },
    { ...base("o1"), kind: "output", text: "已压缩", isError: false },
    { ...base("b1"), kind: "bash", command: "ls", stdout: "a.txt", stderr: "" },
    assistant("a1", [thinking(), text("看到了 a.txt")]),
  ];
  const rows = buildTranscriptRows(items, false, true);
  assert.deepEqual(rows.map((r) => r.key), ["n0", "c1", "o1", "b1", "fold:a1", "a1"]);
});

test("row keys stay stable when older history is prepended and new items stream in", () => {
  const later = [user("u2", "后一轮"), assistant("a2", [tool("t2"), text("答 2")])];
  const before = buildTranscriptRows(later, false, true);
  const withOlder = buildTranscriptRows([user("u1", "前一轮"), assistant("a1", [tool("t1"), text("答 1")]), ...later], false, true);
  for (const row of before) {
    const match = withOlder.find((r) => r.key === row.key);
    assert.ok(match, `missing stable key ${row.key}`);
  }
  const streaming = buildTranscriptRows([...later, assistant("a3", [thinking(), tool("t3")])], true, true);
  assert.deepEqual(streaming.map((r) => r.key), ["u2", "fold:a2", "a2", "fold:a3"]);
  const lastFold = streaming.filter(isTurnFoldRow).at(-1);
  assert.equal(lastFold.key, "fold:a3");
  assert.equal(lastFold.active, true);
  assert.equal(lastFold.toolCount, 1);
});

test("queued mid-turn user message stays in chronological position without splitting the active turn", () => {
  const runningItems = [
    user("u1", "第一轮：跑检查"),
    assistant("a1", [tool("t1", "Bash")]),
    { ...user("u2", "运行中补充：顺便看日志"), queued: true },
    assistant("a2", [tool("t2", "Read")]),
  ];
  const running = buildTranscriptRows(runningItems, true, true);
  assert.deepEqual(running.map((r) => r.key), ["u1", "fold:a1", "u2", "fold:a2"]);
  const [firstFold, secondFold] = running.filter(isTurnFoldRow);
  assert.equal(firstFold.active, true, "queued prompt does not steal active state from the running turn");
  assert.equal(firstFold.toolCount, 1);
  assert.deepEqual(firstFold.details.map((d) => d.key), ["a1"]);
  assert.equal(secondFold.active, true);
  assert.equal(secondFold.toolCount, 1);
  assert.deepEqual(secondFold.details.map((d) => d.key), ["a2"]);
  assert.notEqual(firstFold.turnKey, secondFold.turnKey);
  assert.equal(running[2].queued, true, "queued user message itself is never folded");

  const finished = buildTranscriptRows([...runningItems, assistant("a3", [text("检查和日志都没问题")])], false, true);
  assert.deepEqual(finished.map((r) => r.key), ["u1", "fold:a1", "u2", "fold:a2", "a3"]);
  assert.ok(finished.filter(isTurnFoldRow).every((f) => !f.active), "completed turn's folds default to folded");
  assert.deepEqual(finished[4].blocks, [text("检查和日志都没问题")]);
});

test("isolated queued prompt at the head anchors a fallback segment until an earlier prompt is prepended", () => {
  const headPage = [
    { ...user("u2", "运行中插入"), queued: true },
    assistant("a2", [tool("t2"), text("后半段答复")]),
  ];
  const alone = buildTranscriptRows(headPage, true, true);
  assert.deepEqual(alone.map((r) => r.key), ["u2", "fold:a2", "a2"]);
  assert.equal(alone[1].active, true);

  const withPrelude = buildTranscriptRows([notice("n0", "info", "已交接"), ...headPage], true, true);
  assert.deepEqual(withPrelude.map((r) => r.key), ["n0", "u2", "fold:a2", "a2"]);

  const prepended = buildTranscriptRows([
    user("u1", "真正的轮次起点"),
    assistant("a1", [thinking(), text("前半段过程")]),
    ...headPage,
  ], true, true);
  assert.deepEqual(prepended.map((r) => r.key), ["u1", "fold:a1", "u2", "fold:a2", "a2"]);
  assert.equal(prepended[1].toolCount, 0);
  assert.equal(prepended[1].stepCount, 2);
  assert.equal(prepended[1].active, true);
  assert.equal(prepended[3].toolCount, 1);
});
