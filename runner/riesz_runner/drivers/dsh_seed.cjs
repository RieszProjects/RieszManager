// Use the persistence plugin shipped with this exact CLI. Never open an existing session for writing.
const { createRequire } = require("node:module");
const { readFileSync, realpathSync } = require("node:fs");
const { randomUUID } = require("node:crypto");

async function seed() {
  const [bin, root, id, cwd, provider, model] = process.argv.slice(2);
  const fromCli = createRequire(realpathSync(bin));
  const { Context } = fromCli("@deepseek-ai/cordis");
  const plugin = fromCli("@deepseek-ai/dsh-session-persistence-jsonl");
  const messages = JSON.parse(readFileSync(0, "utf8"));
  const now = Date.now();
  const events = [];
  const add = (type, data, surface = false) => events.push({
    type, seq: events.length, time: now, data, ...(surface ? { surfaceOp: "append" } : {}),
  });
  const message = (role, text, source) => ({
    id: "rz-import-" + randomUUID(), role, content: [{ type: "text", text }], source,
  });
  for (let i = 0, turn = 1; i < messages.length; turn++) {
    const step = { turn, step: 1 };
    add("turn/start", { turn });
    add("step/start", step);
    // DSH needs a system head before any surface messages. On resume it supplies its own prompt.
    if (turn === 1) add("system/message", { ...step, message: message("system", "", { kind: "system-prompt" }) }, true);
    if (messages[i].role !== "user") throw new Error("Expected user message");
    add("user/message", message("user", messages[i++].text, { kind: "user" }), true);
    if (messages[i]?.role === "assistant") {
      const reply = message("assistant", messages[i++].text, { kind: "model", provider, model });
      add("assistant/message", { ...step, message: reply, stream: [] }, true);
    }
    add("step/end", step);
    add("turn/end", { turn, reason: { kind: "completed" } });
  }
  const ctx = new Context();
  const scope = ctx.plugin(plugin, { root, compression: "zstd", listConcurrency: 1 });
  await scope.await();
  try {
    const handle = await ctx.sessionPersistence.create({
      version: 4, id, cwd, createdAt: now, isSeeded: false, delegationDepth: 0,
    });
    try {
      await handle.append(events);
      await handle.flush();
    } finally { await handle.close(); }
  } finally { await scope.dispose(); }
}
seed().catch((err) => { console.error(err.name); process.exitCode = 1; });
