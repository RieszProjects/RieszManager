import assert from "node:assert/strict";
import test from "node:test";
import { socket } from "../src/api/socket.ts";

test("foreground refresh, missed snapshots and unsubscribe", () => {
  const timers = new Map();
  let id = 0;
  const schedule = (fn, ms) => { timers.set(++id, { fn, ms }); return id; };
  const run = (ms) => {
    const [key, timer] = [...timers].find(([, t]) => t.ms === ms);
    timers.delete(key);
    timer.fn();
  };
  globalThis.window = Object.assign(new EventTarget(), {
    location: { protocol: "http:", host: "localhost" }, setTimeout: schedule, setInterval: schedule,
    clearTimeout: (i) => timers.delete(i), clearInterval: (i) => timers.delete(i),
  });
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const sent = [];
  let ws;
  globalThis.WebSocket = class {
    static OPEN = 1;
    readyState = 1;
    constructor() { ws = this; }
    send(data) { sent.push(JSON.parse(data)); }
    close() { this.readyState = 3; }
  };
  const snapshot = () => ws.onmessage({ data: JSON.stringify({ ev: "snapshot", sessionId: "a" }) });
  const count = () => sent.filter((e) => e.op === "sub").length;
  socket.start();
  const unsubscribe = socket.subscribeSession("a");
  ws.onopen();
  snapshot();
  const initial = count();
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("online"));
  assert.equal(count(), initial + 1);
  ws.onmessage({ data: '{"ev":"pong"}' });
  run(15000);
  assert.equal(count(), initial + 2);
  snapshot();
  assert.equal(timers.size, 1);
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  assert.equal(count(), initial + 3);
  unsubscribe();
  assert.equal(timers.size, 1);
  socket.stop();
  assert.equal(timers.size, 0);
});

test("a gateway handshake alone never triggers index reloads or clears reconnect backoff", () => {
  const timers = new Map();
  let id = 0, ws;
  const schedule = (fn, ms) => { timers.set(++id, { fn, ms }); return id; };
  globalThis.window = Object.assign(new EventTarget(), {
    location: { protocol: "https:", host: "localhost" }, setTimeout: schedule, setInterval: schedule,
    clearTimeout: (i) => timers.delete(i), clearInterval: (i) => timers.delete(i),
  });
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  globalThis.WebSocket = class {
    static OPEN = 1;
    readyState = 1;
    sent = [];
    constructor() { ws = this; }
    send(data) { this.sent.push(JSON.parse(data).op); }
    close() { this.readyState = 3; }
  };
  const states = [];
  const off = socket.onState((s) => states.push(s));
  socket.subscribeGlobal();
  socket.start();
  try {
    for (let i = 0; i < 2; i++) {
      ws.onopen();
      assert.ok(ws.sent.includes("sub_global"));
      ws.onmessage({ data: '{"ev":"runner_unavailable"}' });
      ws.onclose({ code: 4503 });
      assert.equal(states.includes("open"), false);
      const [key, next] = [...timers][0];
      assert.ok(next.ms >= 600 * 2 ** i && next.ms < 600 * 2 ** i + 400);
      timers.delete(key);
      next.fn();
    }
    ws.onopen();
    for (let i = 0; i < 2; i++) ws.onmessage({ data: '{"ev":"live","live":[]}' });
    assert.equal(states.filter((s) => s === "open").length, 1);
  } finally {
    off();
    socket.stop();
  }
});
