import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

function resolveTsFile(base) {
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const file = resolveTsFile(path.join(srcDir, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      fileURLToPath(context.parentURL).startsWith(srcDir)
    ) {
      const file = resolveTsFile(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};
globalThis.document = { cookie: "riesz_csrf=test-csrf" };
globalThis.window = Object.assign(new EventTarget(), {
  location: { origin: "http://localhost", pathname: "/s/s-shell", search: "", hash: "" },
  history: {
    pushState: (_s, _t, url) => { globalThis.window.location.pathname = url; },
    replaceState: (_s, _t, url) => { globalThis.window.location.pathname = url; },
  },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
});

const { handOff } = await import("../src/lib/handoff.ts");
const { useApp } = await import("../src/store/app.ts");
const { useUi } = await import("../src/store/ui.ts");

test("switching back before WS update clears cached handedOffTo immediately and drops unwound shells", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "http://localhost/api/sessions/s-shell/handoff");
    assert.deepEqual(JSON.parse(init.body), { harness: "codex" });
    return new Response(JSON.stringify({ sessionId: "s-orig" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    useApp.setState({
      sessions: {
        "s-orig": {
          sessionId: "s-orig", harness: "codex", cwd: "/w", project: "p",
          title: "原会话", handedOffTo: "s-shell", handoffFrom: null,
          mtime: 10, promptCount: 5,
        },
        "s-shell": {
          sessionId: "s-shell", harness: "antigravity", cwd: "/w", project: "p",
          title: "原会话", handedOffTo: null, handoffFrom: "s-orig",
          mtime: 20, promptCount: 1,
        },
      },
      live: {
        "s-shell": { hosted: true, busy: false, pid: 1234 },
      },
    });
    useUi.getState().navigate({ view: "session", sessionId: "s-shell" }, true);

    // HTTP response returns s-orig BEFORE the WebSocket `sessions` broadcast arrives.
    await handOff("s-shell", "codex");

    assert.deepEqual(useUi.getState().route, { view: "session", sessionId: "s-orig" });
    assert.equal(useApp.getState().sessions["s-orig"].handedOffTo, null);

    // WebSocket broadcast arrives next, removing the unwound intermediate shell and its live entry.
    useApp.getState().handleEvent({
      ev: "sessions",
      sessions: [{
        sessionId: "s-orig", harness: "codex", cwd: "/w", project: "p",
        title: "原会话", handedOffTo: null, handoffFrom: null,
        mtime: 10, promptCount: 5,
      }],
      removed: ["s-shell"],
    });

    assert.equal(useApp.getState().sessions["s-shell"], undefined);
    assert.equal(useApp.getState().live["s-shell"], undefined);
    assert.deepEqual(Object.keys(useApp.getState().sessions), ["s-orig"]);
    assert.equal(useApp.getState().sessions["s-orig"].handedOffTo, null);
  } finally {
    globalThis.fetch = origFetch;
  }
});
