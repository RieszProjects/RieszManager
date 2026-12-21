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
