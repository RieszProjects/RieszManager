import assert from "node:assert/strict";
import test from "node:test";
import { installFallbackHint, isStandaloneDisplay, setupPwaInstall, usePwaInstall } from "../src/lib/pwaInstall.ts";

function fakeWindow({ standalone = false } = {}) {
  const mql = Object.assign(new EventTarget(), { matches: standalone });
  return Object.assign(new EventTarget(), {
    navigator: { standalone: false, userAgent: "Mozilla/5.0", maxTouchPoints: 0 },
    matchMedia: (q) => (q === "(display-mode: standalone)" ? mql : { matches: false }),
    mql,
  });
}

test("captures beforeinstallprompt early, handles dismissal vs acceptance, and reacts to appinstalled", async () => {
  const win = fakeWindow();
  usePwaInstall.setState({ promptEvent: null, installed: false });
  const cleanup = setupPwaInstall(win);
  try {
    assert.equal(usePwaInstall.getState().promptEvent, null);
    assert.equal(usePwaInstall.getState().installed, false);

    // 1. Dismissed prompt clears the single-use event without marking installed.
    let prompted = 0;
    const ev1 = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => { prompted += 1; },
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    win.dispatchEvent(ev1);
    assert.equal(ev1.defaultPrevented, true);
    assert.equal(usePwaInstall.getState().promptEvent, ev1);

    await usePwaInstall.getState().trigger();
    assert.equal(prompted, 1);
    assert.equal(usePwaInstall.getState().promptEvent, null);
    assert.equal(usePwaInstall.getState().installed, false);

    // 2. Subsequent beforeinstallprompt re-enables the button; accepting marks installed.
    const ev2 = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: async () => { prompted += 1; },
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    win.dispatchEvent(ev2);
    await usePwaInstall.getState().trigger();
    assert.equal(prompted, 2);
    assert.equal(usePwaInstall.getState().installed, true);

    // 3. Browser menu installation (`appinstalled`) also marks installed and clears any pending prompt.
    usePwaInstall.setState({ promptEvent: ev2, installed: false });
    win.dispatchEvent(new Event("appinstalled"));
    assert.equal(usePwaInstall.getState().installed, true);
    assert.equal(usePwaInstall.getState().promptEvent, null);
  } finally {
    cleanup();
  }
});

test("detects standalone display mode and gives accurate platform fallback hints", () => {
  assert.equal(isStandaloneDisplay(fakeWindow({ standalone: true })), true);
  assert.equal(isStandaloneDisplay(fakeWindow({ standalone: false })), false);

  assert.match(installFallbackHint("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5), /分享菜单/);
  assert.match(installFallbackHint("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), /分享菜单/);
  assert.match(
    installFallbackHint("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/138.0.0.0 Safari/537.36", 5),
    /不支持安装 Web 应用|已安装/,
  );
});
