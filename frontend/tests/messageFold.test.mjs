import { test } from "node:test";
import assert from "node:assert/strict";
import { messageFold } from "../src/features/chat/messageFold.ts";

const body = "长消息".repeat(1000);

test("short notifications stay visible and long or many-line internal messages fold", () => {
  for (const source of [
    { kind: "user", origin: "system" }, { kind: "user", origin: "peer" },
    { kind: "task" }, { kind: "notice", subtype: "system" }, { kind: "notice" },
  ]) {
    assert.equal(messageFold({ ...source, text: "已恢复" }), null);
    assert.ok(messageFold({ ...source, text: body }));
    assert.ok(messageFold({ ...source, text: "a\nb\nc\nd\ne" }));
  }
  assert.equal(messageFold({ kind: "user", origin: "human", text: body }), null);
  assert.equal(messageFold({ kind: "assistant", text: body }), null);
});

test("legacy callback envelopes and new messages show the sender and preview the result", () => {
  for (const origin of ["system", "user"]) {
    for (const label of ["子代理", "浏览器任务"]) {
      for (const ending of ["这一轮做完了，回复如下", "后台任务完成后又更新了回复，最新结果如下"]) {
        const text = `[${label} 1234abcd ${ending}]\n\n${body}`;
        const fold = messageFold({ kind: "user", origin, text });
        assert.equal(fold.label, label + " 1234abcd");
        assert.ok(fold.preview.startsWith("长消息"));
      }
    }
  }
  assert.equal(messageFold({ kind: "user", origin: "user", text: "[子代理 1234abcd 自定义]\n\n" + body }), null);
  assert.ok(messageFold({ kind: "notice", text: body, level: "error" }).warning);
  assert.equal(messageFold({ kind: "task", text: body, summary: "已完成" }).preview, "已完成");
});
