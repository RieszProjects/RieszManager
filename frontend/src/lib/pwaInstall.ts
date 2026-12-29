/**
 * Browser PWA installation state (`beforeinstallprompt`, `appinstalled`, standalone display mode).
 *
 * Kept in one store registered before React mounts so an early `beforeinstallprompt` event is never
 * missed before the user opens Settings, and Settings can still show where to install when the
 * browser withholds the prompt (Safari, Firefox, desktop-site mode on tablets, or already installed).
 */
import { create } from "zustand";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface PwaInstallStore {
  promptEvent: BeforeInstallPromptEvent | null;
  installed: boolean;
  trigger: () => Promise<void>;
}

export function isStandaloneDisplay(win: Window = window): boolean {
  const nav = win.navigator as Navigator & { standalone?: boolean };
  return Boolean(nav.standalone) || Boolean(win.matchMedia?.("(display-mode: standalone)").matches);
}

export function installFallbackHint(userAgent: string, maxTouchPoints = 0): string {
  const isIos = /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
  if (isIos) return "在浏览器分享菜单中选择「添加到主屏幕」";
  return "当前浏览器不支持安装 Web 应用，或此设备已安装";
}

export const usePwaInstall = create<PwaInstallStore>((set, get) => ({
  promptEvent: null,
  installed: typeof window !== "undefined" ? isStandaloneDisplay() : false,

  trigger: async () => {
    const ev = get().promptEvent;
    if (!ev) return;
    // A `beforeinstallprompt` event can only be prompted once.
    set({ promptEvent: null });
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      if (choice?.outcome === "accepted") {
        set({ installed: true });
      }
    } catch {
      // Ignored: browser will fire a fresh event later if eligible.
    }
  },
}));

let initialized = false;

export function setupPwaInstall(win: Window = window): () => void {
  if (initialized) return () => undefined;
  initialized = true;

  const updateStandalone = () => {
    if (isStandaloneDisplay(win)) {
      usePwaInstall.setState({ installed: true, promptEvent: null });
    }
  };
  updateStandalone();

  const onBeforeInstall = (e: Event) => {
    e.preventDefault();
    usePwaInstall.setState({ promptEvent: e as BeforeInstallPromptEvent });
  };
  const onInstalled = () => {
    usePwaInstall.setState({ installed: true, promptEvent: null });
  };

  win.addEventListener("beforeinstallprompt", onBeforeInstall);
  win.addEventListener("appinstalled", onInstalled);
  const mql = win.matchMedia?.("(display-mode: standalone)");
  mql?.addEventListener?.("change", updateStandalone);

  return () => {
    initialized = false;
    win.removeEventListener("beforeinstallprompt", onBeforeInstall);
    win.removeEventListener("appinstalled", onInstalled);
    mql?.removeEventListener?.("change", updateStandalone);
  };
}
