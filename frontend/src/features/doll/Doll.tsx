/**
 * The doll widget: Riesz, the mascot, peeking into the window, which can be squeezed
 * and tells you how much of each subscription and API balance is left.
 *
 * - Desktop: she leans in from a bottom corner. Drag her to the other corner.
 *   When the composer reaches into her corner she stands on top of it instead.
 * - Phone: only half of her head peeks in from a screen edge. Tap to bring her
 *   out (and see the usage), drag to move her along the edge or to the other side.
 * - Tapping her opens a panel: quick phrases, the quotas (subscription limits and API balances,
 *   the current session's route first; see quota.ts), then what she says.
 * - Press and hold to squeeze. Right-click (desktop) or long-press (phone) for options.
 *
 * Everything lives in a fixed overlay that ignores pointer events except on her
 * silhouette, so the page underneath keeps working. Drawers and dialogs stack above her.
 */
import { ListItemIcon, ListItemText, Menu, MenuItem } from "@mui/material";
import { Check, EyeOff, MessageSquareText, Pencil, RefreshCw, Volume2, VolumeX } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { DRAGGING_CLASS } from "@/features/organize/SortableList";
import { composerBus } from "@/lib/composerBus";
import { storage } from "@/lib/storage";
import { useIsMobile } from "@/lib/useIsMobile";
import { sessionTitle, useApp } from "@/store/app";
import { useSessions } from "@/store/sessions";
import { toast, useUi } from "@/store/ui";
import { ART, EXPRESSIONS, type Expression } from "./art";
import { SIZE_LABELS } from "./DollSettings";
import * as say from "./lines";
import { formatBalance, useBalances } from "./balances";
import { phraseLabel, usePhrases } from "./phrases";
import { PhrasesDialog } from "./PhrasesDialog";
import { useDollPrefs, type DollSize } from "./prefs";
import { squeak } from "./sound";
import { CLAUDE_ROUTE, ordered, peakOf, quotas, sessionRoute, useLimits, type Quota } from "./quota";
import { resetLabel, useUsage, windowName, type UsageWindow } from "./usage";
import "./doll.css";

const HEIGHTS = { corner: { s: 150, m: 200, l: 260 }, side: { s: 100, m: 124, l: 156 } } as const;
const DRAG_THRESHOLD = 6;
const LONG_PRESS_MS = 900;
const SQUEEZE_MS = 320;
const SLEEP_AFTER_MS = 3 * 60 * 1000;
const BUBBLE_MS = { status: 15000, squish: 2600, waiting: 9000, warn: 9000 } as const;
/** Phones: fraction of her width hidden beyond the edge while she only peeks. */
const PEEK_HIDDEN = 0.42;

type BubbleKind = keyof typeof BUBBLE_MS;

interface Bubble {
  kind: BubbleKind;
  text: string;
  usage?: boolean;
  /** A warning about this quota's windows (Quota.id): they are shown under the line. */
  quota?: string;
  /** Opened before the usage had loaded: say the line again once it has. */
  awaitUsage?: boolean;
  action?: { label: string; run: () => void };
  id: number;
}

interface Press {
  pointerId: number;
  x0: number;
  y0: number;
  t0: number;
  dragging: boolean;
  touch: boolean;
  /** The long press opened the menu; the release must not do anything else. */
  menu: boolean;
}

/** Swallow the click a touch screen fires after a long press, so it does not close the menu it opened. */
function swallowNextClick() {
  const swallow = (ev: Event) => {
    ev.stopPropagation();
    ev.preventDefault();
  };
  document.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => document.removeEventListener("click", swallow, true), 600);
}

let bubbleSeq = 0;

/** Phones: a finger covers her face while pressing, so instead she pulls a random face each time she comes out. */
const REACTIONS: Expression[] = ["happy", "squish", "sleep"];
let lastReaction: Expression | null = null;
function randomReaction(): Expression {
  const choices = REACTIONS.filter((e) => e !== lastReaction);
  lastReaction = choices[Math.floor(Math.random() * choices.length)];
  return lastReaction;
}

/** A quota's windows: with meters for the one in use, one short line each for the others. */
function WindowRows({ windows, compact }: { windows: UsageWindow[]; compact: boolean }) {
  return (
    <div className={`rz-doll-usage${compact ? " compact" : ""}`}>
      {windows.map((w) => {
        const level = w.percent >= 90 ? "high" : w.percent >= 80 ? "mid" : "";
        const reset = resetLabel(w.resetsAt, w.resetText);
        if (compact)
          return (
            <div key={w.label} className={`rz-doll-minor ${level}`} title={reset ? `${reset} 重置` : undefined}>
              <span>{windowName(w)}</span>
              <span className="mono">{Math.round(w.percent)}%</span>
            </div>
          );
        return (
          <div key={w.label} className={`rz-doll-window ${level}`}>
            <span className="rz-doll-window-name">{windowName(w)}</span>
            <div className="rz-doll-meter"><span style={{ width: `${Math.min(100, w.percent)}%` }} /></div>
            <span className="mono">{Math.round(w.percent)}%</span>
            {reset && <div className="rz-doll-reset dim">{reset} 重置</div>}
          </div>
        );
      })}
    </div>
  );
}

/** Render a service's balance(s): stacked onto separate lines for multi-unit quotas like NovelAI (Opus + Anlas). */
function BalanceValues({ balances }: { balances: { amount: number; unit: string }[] }) {
  if (!balances.length) return <span className="mono">—</span>;
  const formatted = balances.map(formatBalance);
  const stack = balances.length > 1 && balances.some((b) => b.unit !== "USD" && b.unit !== "CNY");
  if (stack) {
    return (
      <span className="rz-doll-balance-stack mono">
        {formatted.map((text, idx) => <span key={idx}>{text}</span>)}
      </span>
    );
  }
  if (formatted.length > 1) {
    return (
      <span className="rz-doll-balance-vals mono">
        {formatted.map((text, idx) => (
          <span key={idx}>
            {idx > 0 && <span className="dim">· </span>}
            {text}
          </span>
        ))}
      </span>
    );
  }
  return <span className="mono">{formatted[0]}</span>;
}

/** Every quota alike; the one the open session uses is marked and shown in full, the others briefly. */
function QuotaRows({ list, current }: { list: Quota[]; current: string | null }) {
  if (!list.length) return <div className="rz-doll-usage dim">没有可查的额度</div>;
  return (
    <div className="rz-doll-quotas">
      {list.map((q) => (
        <div key={q.id} className="rz-doll-quota">
          <div className="rz-doll-balance">
            <span className="rz-doll-balance-label">
              {q.label}
              {current !== null && q.route === current && <span className="rz-doll-tag">当前</span>}
            </span>
            {q.error ? (
              <span className="dim" title={q.error}>查询失败</span>
            ) : q.windows === null ? (
              <span className="dim">正在看……</span>
            ) : q.balances ? (
              <BalanceValues balances={q.balances} />
            ) : null}
          </div>
          {!q.error && q.windows && q.windows.length > 0 && (
            <WindowRows windows={q.windows} compact={current === null || q.route !== current} />
          )}
        </div>
      ))}
    </div>
  );
}

/** The viewport is this much shorter than without the keyboard when the on-screen keyboard is open. */
const KEYBOARD_SHRINK = 0.78;

/**
 * Is the on-screen keyboard open? Judged by the viewport's height: with the keyboard up it is much shorter
 * than it has been at this width. (Focus does not tell: a text field keeps it when the keyboard is dismissed,
 * and has it with a hardware keyboard.) Only touch devices have such a keyboard.
 */
function useKeyboardOpen(enabled: boolean) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      return;
    }
    const vv = window.visualViewport;
    let base = { w: 0, h: 0 };   // the tallest the viewport has been at this width
    const check = () => {
      const w = window.innerWidth;
      const h = Math.min(vv?.height ?? window.innerHeight, window.innerHeight);
      if (w !== base.w) {
        // First look, or rotated. If the keyboard is already up, the height says nothing: go by the screen.
        const el = document.activeElement;
        const typing = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type !== "checkbox");
        base = { w, h: typing && h < window.screen.height * 0.6 ? window.screen.height * 0.8 : h };
      } else if (h > base.h) {
        base.h = h;
      }
      setOpen(h < base.h * KEYBOARD_SHRINK);
    };
    const later = () => window.setTimeout(check, 80);
    check();
    vv?.addEventListener("resize", check);
    window.addEventListener("resize", check);
    document.addEventListener("focusin", later);
    document.addEventListener("focusout", later);
    return () => {
      vv?.removeEventListener("resize", check);
      window.removeEventListener("resize", check);
      document.removeEventListener("focusin", later);
      document.removeEventListener("focusout", later);
    };
  }, [enabled]);
  return open;
}

/** Re-render when the viewport changes size (rotation, the keyboard, a resized window): her place depends on it. */
function useViewportSize() {
  const [, setSize] = useState("");
  useEffect(() => {
    const vv = window.visualViewport;
    const update = () => setSize(`${window.innerWidth}x${window.innerHeight}x${Math.round(vv?.height ?? 0)}`);
    window.addEventListener("resize", update);
    vv?.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      vv?.removeEventListener("resize", update);
    };
  }, []);
}

/** Bounding box of the composer, re-measured as the layout changes. */
function useComposerRect() {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    let last = "";
    const measure = () => {
      const el = document.querySelector(".rz-composer-wrap");
      const r = el?.getBoundingClientRect() ?? null;
      const key = r ? `${r.left|0},${r.top|0},${r.right|0},${r.bottom|0}` : "";
      if (key !== last) {
        last = key;
        setRect(r);
      }
    };
    measure();
    const timer = window.setInterval(measure, 700);
    window.addEventListener("resize", measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", measure);
    };
  }, []);
  return rect;
}

export default function Doll() {
  const isMobile = useIsMobile();
  const seniorMode = useUi((s) => s.seniorMode);
  const compact = isMobile || seniorMode;
  const pose = compact ? "side" : "corner";
  const art = ART[pose];
  const { sound, size, side, y, update } = useDollPrefs();
  useEffect(() => {
    if (sound) squeak.preload();
  }, [sound]);
  const live = useApp((s) => s.live);
  const sessions = useApp((s) => s.sessions);
  const route = useUi((s) => s.route);
  const navigate = useUi((s) => s.navigate);
  const { usage, failed: usageFailed, reload } = useUsage();
  const { balances, reload: reloadBalances } = useBalances();
  const { limits, reload: reloadLimits } = useLimits();
  // The session being looked at, and the route (subscription or API) it runs on.
  const viewing = route.view === "session" ? route.sessionId : null;
  const viewedState = useSessions((s) => (viewing ? s.data[viewing]?.state : undefined));
  const viewedSummary = viewing ? sessions[viewing] : undefined;
  const current = viewing
    ? sessionRoute(viewedState?.api ?? viewedSummary?.api, viewedState?.harness ?? viewedSummary?.harness)
    : null;
  const list = useMemo(() => ordered(quotas(usage, limits, balances, usageFailed), current), [usage, limits, balances, usageFailed, current]);

  const [pressed, setPressed] = useState(false);
  const [boing, setBoing] = useState(false);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [out, setOut] = useState(false);
  const [flash, setFlash] = useState<Expression | null>(null);
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [editingPhrases, setEditingPhrases] = useState(false);
  const phrases = usePhrases((s) => s.phrases);
  const [lastActive, setLastActive] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const press = useRef<Press | null>(null);
  const longPress = useRef<number | undefined>(undefined);
  const bubbleTimer = useRef<number | undefined>(undefined);
  const hovering = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  const height = HEIGHTS[pose][size];
  const width = Math.round((height * art.width) / art.height);
  const coarse = useMemo(() => window.matchMedia?.("(pointer: coarse)").matches ?? false, []);
  const keyboard = useKeyboardOpen(isMobile && coarse);
  const composer = useComposerRect();
  useViewportSize();

  // ---- what is going on ----------------------------------------------------
  const { busy, waiting } = useMemo(() => {
    const ids = Object.entries(live);
    return {
      busy: ids.some(([, l]) => l.busy),
      waiting: ids.filter(([, l]) => l.waiting).map(([sid]) => sid),
    };
  }, [live]);

  useEffect(() => {
    if (busy) setLastActive(Date.now());
  }, [busy]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(t);
  }, []);

  // What she worries about: the current session's quota; elsewhere, all subscriptions.
  const focus = current ? list.find((q) => q.route === current) : undefined;
  const peak = current ? peakOf(focus?.windows) : peakOf(list.flatMap((q) => q.windows ?? []));
  const limited = current ? Boolean(focus?.limited) : list.some((q) => q.limited);
  const unmetered = current && !peak && focus?.windows !== null ? (focus?.balances ? "balance" : "none") : undefined;
  const sleeping = !busy && waiting.length === 0 && now - lastActive > SLEEP_AFTER_MS;

  let expression: Expression = "normal";
  if (pressed && !compact) expression = "squish";
  else if (flash) expression = flash;
  else if (limited || (peak && peak.percent >= 90)) expression = "worried";
  else if (bubble?.kind === "status") expression = "happy";
  else if (waiting.length) expression = "normal";
  else if (busy) expression = "think";
  else if (sleeping) expression = "sleep";

  // ---- bubbles ---------------------------------------------------------------
  const showBubble = useCallback((b: Omit<Bubble, "id">) => {
    window.clearTimeout(bubbleTimer.current);
    setBubble({ ...b, id: ++bubbleSeq });
    const hide = () => {
      if (hovering.current) {
        bubbleTimer.current = window.setTimeout(hide, 1500);
        return;
      }
      setBubble(null);
      setOut(false);
      setFlash(null);
    };
    bubbleTimer.current = window.setTimeout(hide, BUBBLE_MS[b.kind]);
  }, []);

  const closeBubble = useCallback(() => {
    window.clearTimeout(bubbleTimer.current);
    setBubble(null);
    setOut(false);
    setFlash(null);
  }, []);

  useEffect(() => () => window.clearTimeout(bubbleTimer.current), []);

  // ---- quick phrases -----------------------------------------------------------
  const statusText = say.statusLine({ peak, limited, sleeping, busy, unmetered });
  const usageRef = useRef(usage);
  usageRef.current = usage;
  useEffect(() => {
    if (usage && bubble?.kind === "status" && bubble.awaitUsage) setBubble({ ...bubble, text: statusText, awaitUsage: false });
    // statusText is derived from usage; re-run only when usage arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usage, bubble]);
  /** The panel shown when she is tapped: quick phrases, plan usage, other balances. */
  const openStatus = useCallback((text: string) => {
    showBubble({ kind: "status", text, usage: true, awaitUsage: !usageRef.current });
    if (!usePhrases.getState().loaded) usePhrases.getState().load().catch(() => toast("快捷短语加载失败", "error"));
    void reloadBalances();
    void reloadLimits(true);
  }, [showBubble, reloadBalances, reloadLimits]);

  const pickPhrase = (text: string) => {
    if (composerBus.insert(text)) {
      closeBubble();
      return;
    }
    showBubble({ kind: "squish", text: "先打开一个会话，我才知道填到哪里。" });
  };

  // Close the bubble when tapping elsewhere.
  useEffect(() => {
    if (!bubble) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && e.target instanceof Node && root.current.contains(e.target)) return;
      closeBubble();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [bubble, closeBubble]);

  // A session starts waiting for a permission answer.
  const seenWaiting = useRef<Set<string>>(new Set(waiting));
  useEffect(() => {
    const fresh = waiting.filter((sid) => !seenWaiting.current.has(sid));
    seenWaiting.current = new Set(waiting);
    const target = fresh.find((sid) => !(route.view === "session" && route.sessionId === sid));
    if (!target) return;
    setLastActive(Date.now());
    setOut(true);
    showBubble({
      kind: "waiting",
      text: say.waitingLine(waiting.length),
      action: { label: sessionTitle(sessions[target]), run: () => navigate({ view: "session", sessionId: target }) },
    });
  }, [waiting, route, sessions, navigate, showBubble]);

  // A subscription's usage crosses 80% / 95%: say so once per window and reset period.
  const bubbleKind = useRef<BubbleKind | null>(null);
  bubbleKind.current = bubble?.kind ?? null;
  useEffect(() => {
    const warned = storage.get<Record<string, number>>("doll.warned", {});
    for (const q of list) {
      for (const w of q.windows ?? []) {
        const level = w.percent >= 95 ? 95 : w.percent >= 80 ? 80 : 0;
        if (!level) continue;
        const key = `${q.id === CLAUDE_ROUTE ? "" : `${q.id}|`}${w.label}|${w.resetsAt ?? w.resetText}|${level}`;
        if (warned[key]) continue;
        warned[key] = Date.now();
        // Forget keys older than two weeks.
        for (const [k, t] of Object.entries(warned)) if (Date.now() - t > 14 * 86400000) delete warned[k];
        storage.set("doll.warned", warned);
        // The panel the user opened shows these numbers already: do not replace it with the warning.
        if (bubbleKind.current === "status") continue;
        setOut(true);
        showBubble({ kind: "warn", text: say.warnLine(w, `${q.label} ${windowName(w)}`), quota: q.id });
        return;
      }
    }
  }, [list, showBubble]);

  // ---- pointer handling ------------------------------------------------------
  const endPress = useCallback(() => {
    window.clearTimeout(longPress.current);
    document.body.classList.remove(DRAGGING_CLASS);
    press.current = null;
  }, []);

  useEffect(() => endPress, [endPress]);

  /** Give up the press in progress, whatever state it is in (its release never came, or will not count). */
  const cancelPress = useCallback(() => {
    const p = press.current;
    if (!p) return;
    endPress();
    setPressed(false);
    if (p.dragging) setDrag(null);
    if (p.menu) swallowNextClick();
  }, [endPress]);

  // A release can get lost (the window lost focus while she was held): do not stay "pressed" forever.
  useEffect(() => {
    window.addEventListener("blur", cancelPress);
    return () => window.removeEventListener("blur", cancelPress);
  }, [cancelPress]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (press.current) {
      // A second finger is ignored; a new first one means the earlier press ended without telling us.
      if (!e.isPrimary) return;
      cancelPress();
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const touch = e.pointerType !== "mouse";
    // Keep the phone drawers from treating this as a swipe.
    if (touch) document.body.classList.add(DRAGGING_CLASS);
    press.current = { pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), dragging: false, touch, menu: false };
    setBoing(false);
    setPressed(true);
    setLastActive(Date.now());
    if (sound) squeak.press();
    if (touch) {
      longPress.current = window.setTimeout(() => {
        const p = press.current;
        if (!p || p.dragging) return;
        p.menu = true;
        setPressed(false);
        navigator.vibrate?.(12);
        setMenu({ x: p.x0, y: p.y0 });
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.pointerId !== e.pointerId) return;
    const dx = e.clientX - p.x0;
    const dy = e.clientY - p.y0;
    if (p.menu || (!p.dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD)) return;
    if (!p.dragging) {
      p.dragging = true;
      window.clearTimeout(longPress.current);
      setPressed(false);
      closeBubble();
    }
    setDrag({ dx, dy: compact ? dy : 0 });
  };

  const finishDrag = (clientX: number, dy: number) => {
    const nextSide = clientX < window.innerWidth / 2 ? "left" : "right";
    const patch: Partial<{ side: typeof side; y: number }> = {};
    if (nextSide !== side) patch.side = nextSide;
    if (compact) patch.y = clampY(y * window.innerHeight + dy) / window.innerHeight;
    update(patch);
    setDrag(null);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.pointerId !== e.pointerId) return;
    const held = performance.now() - p.t0;
    endPress();
    if (p.menu) {
      swallowNextClick();
      return;
    }
    if (p.dragging) {
      finishDrag(e.clientX, e.clientY - p.y0);
      return;
    }
    setPressed(false);
    setBoing(true);
    if (sound) squeak.release();
    if (compact) setFlash(randomReaction());
    if (compact && !out) {
      setOut(true);
      openStatus(statusText);
      void reload(true);
      return;
    }
    if (held >= SQUEEZE_MS) {
      showBubble({ kind: "squish", text: say.squishLine() });
      return;
    }
    if (bubble?.kind === "status") {
      closeBubble();
      return;
    }
    openStatus(statusText);
    if (!usage || Date.now() / 1000 - usage.fetchedAt > 60) void reload(true);
  };

  const onPointerCancel = cancelPress;
  /** Fires after every release as well; it only matters when the release itself never arrived. */
  const onLostPointerCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (press.current?.pointerId === e.pointerId) cancelPress();
  };

  // ---- geometry --------------------------------------------------------------
  const bubbleEl = useRef<HTMLDivElement>(null);
  const bubbleFit = useFitInViewport(bubbleEl, root, bubble?.kind === "status" ? bubble.id : null, compact);
  const topLimit = 64;
  const bottomLimit = () => {
    const floor = composer && composer.top > window.innerHeight / 3 ? composer.top : window.innerHeight;
    return floor - 12 - height;
  };
  function clampY(centre: number) {
    const top = centre - height / 2;
    return Math.max(topLimit, Math.min(bottomLimit(), top)) + height / 2;
  }

  const style: Record<string, string | number> = {
    "--doll-w": `${width}px`,
    "--doll-h": `${height}px`,
    "--doll-hull": art.hull,
  };
  if (compact) {
    const top = clampY(y * window.innerHeight) - height / 2 + (drag?.dy ?? 0);
    const sign = side === "right" ? 1 : -1;
    const shift = keyboard ? 1.1 : out || pressed || drag ? 0 : PEEK_HIDDEN;
    style.top = `${top}px`;
    style.transform = `translateX(${sign * shift * width + (drag?.dx ?? 0)}px)`;
  } else {
    // Stand on the composer when it reaches into her corner.
    let floor = 0;
    if (composer) {
      const intrudes = side === "right" ? composer.right > window.innerWidth - width : composer.left < width;
      if (intrudes && composer.top < window.innerHeight) floor = Math.max(0, window.innerHeight - composer.top + 4);
    }
    style.bottom = `${floor}px`;
    if (drag) style.transform = `translateX(${drag.dx}px)`;
  }

  const headStyle = { left: `${(side === "left" ? 1 - art.head.x : art.head.x) * 100}%`, top: `${art.head.y * 100}%` };

  const classes = [
    "rz-doll",
    compact ? "mobile" : "desktop",
    `side-${side}`,
    pressed && "pressed",
    drag && "dragging",
    expression === "sleep" && "sleeping",
    out && "out",
    compact && keyboard && "away",
  ].filter(Boolean).join(" ");

  const sizeItem = (k: DollSize) => (
    <MenuItem key={k} dense onClick={() => { update({ size: k }); setMenu(null); }}>
      <ListItemIcon>{size === k ? <Check size={15} /> : null}</ListItemIcon>
      <ListItemText>{SIZE_LABELS[k]}号</ListItemText>
    </MenuItem>
  );

  return (
    <div ref={root} className={classes} style={style as CSSProperties} aria-hidden={(compact && keyboard) || undefined}>
      {bubble && (
        <div
          key={bubble.id}
          ref={bubbleEl}
          className={`rz-doll-bubble ${bubble.kind}`}
          style={bubbleFit as CSSProperties | undefined}
          role="status"
          onPointerEnter={() => { hovering.current = true; }}
          onPointerLeave={() => { hovering.current = false; }}
        >
          {bubble.kind === "status" ? (
            <div className="rz-doll-panel">
              <section className="rz-doll-sec">
                <div className="rz-doll-sec-head">
                  <span>快捷短语</span>
                  <button type="button" className="rz-doll-link" onClick={() => { closeBubble(); setEditingPhrases(true); }}>
                    <Pencil size={11} /> {phrases.length ? "编辑" : "添加"}
                  </button>
                </div>
                {phrases.length > 0 && (
                  <div className="rz-doll-phrases">
                    {phrases.map((p) => (
                      <button key={p.id} type="button" className="rz-doll-phrase" title={p.text} onClick={() => pickPhrase(p.text)}>
                        {phraseLabel(p.text)}
                      </button>
                    ))}
                  </div>
                )}
              </section>
              <section className="rz-doll-sec">
                <div className="rz-doll-sec-head"><span>额度</span></div>
                <QuotaRows list={list} current={current} />
              </section>
              <section className="rz-doll-sec">
                <div className="rz-doll-line">{bubble.text}</div>
              </section>
            </div>
          ) : (
            <>
              <div className="rz-doll-line">{bubble.text}</div>
              {(() => {
                const q = bubble.quota ? list.find((x) => x.id === bubble.quota) : undefined;
                return q?.windows?.length ? <WindowRows windows={q.windows} compact={false} /> : null;
              })()}
              {bubble.action && (
                <button type="button" className="rz-doll-action" onClick={() => { bubble.action?.run(); closeBubble(); }}>
                  {bubble.action.label} →
                </button>
              )}
            </>
          )}
        </div>
      )}
      <div className="rz-doll-enter">
      <div className="rz-doll-breath">
        <div className={`rz-doll-squish${boing ? " boing" : ""}`} onAnimationEnd={(e) => e.target === e.currentTarget && setBoing(false)}>
          <div className="rz-doll-art">
            {EXPRESSIONS.map((name) => (
              <img key={name} src={art.images[name]} alt="" draggable={false} className={name === expression ? "on" : ""} />
            ))}
            <div
              className="rz-doll-hit"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onLostPointerCapture={onLostPointerCapture}
              onPointerEnter={() => { hovering.current = true; }}
              onPointerLeave={() => { hovering.current = false; }}
              onContextMenu={(e) => {
                e.preventDefault();
                endPress();
                setPressed(false);
                setMenu({ x: e.clientX, y: e.clientY });
              }}
            />
          </div>
          {waiting.length > 0 && !pressed && (
            <div className="rz-doll-alert" style={headStyle}>!</div>
          )}
          {expression === "sleep" && (
            <div className="rz-doll-zzz" style={headStyle}>
              <span>z</span><span>z</span><span>z</span>
            </div>
          )}
        </div>
      </div>
      </div>
      <Menu
        open={Boolean(menu)}
        onClose={() => setMenu(null)}
        anchorReference="anchorPosition"
        anchorPosition={menu ? { top: menu.y, left: menu.x } : undefined}
        slotProps={{ paper: { className: "rz-doll-menu" } }}
      >
        <MenuItem dense onClick={() => { update({ sound: !sound }); setMenu(null); }}>
          <ListItemIcon>{sound ? <Volume2 size={15} /> : <VolumeX size={15} />}</ListItemIcon>
          <ListItemText>{sound ? "关闭声音" : "打开声音"}</ListItemText>
        </MenuItem>
        <MenuItem dense onClick={() => { setMenu(null); setOut(true); openStatus(statusText); }}>
          <ListItemIcon><MessageSquareText size={15} /></ListItemIcon>
          <ListItemText>快捷短语</ListItemText>
        </MenuItem>
        {(Object.keys(SIZE_LABELS) as DollSize[]).map(sizeItem)}
        <MenuItem dense onClick={() => { setMenu(null); void reload(true); void reloadBalances(true); openStatus("刚看了一眼。"); }}>
          <ListItemIcon><RefreshCw size={15} /></ListItemIcon>
          <ListItemText>刷新用量</ListItemText>
        </MenuItem>
        <MenuItem dense onClick={() => { setMenu(null); update({ enabled: false }); toast("莉思已收起，可以在 设置 → 通用 里重新打开"); }}>
          <ListItemIcon><EyeOff size={15} /></ListItemIcon>
          <ListItemText>收起莉思</ListItemText>
        </MenuItem>
      </Menu>
      <PhrasesDialog open={editingPhrases} onClose={() => setEditingPhrases(false)} />
    </div>
  );
}

const VIEWPORT_MARGIN = 12;
const BUBBLE_CHROME = 24;     // the bubble's padding and border around the panel

/**
 * Keeps the status panel on screen wherever she stands: its height is limited to the room there is
 * (above the bubble on desktop, the whole viewport on phones), and on phones the bubble, centred on
 * her, is moved up or down as far as needed. Re-measured when its content or the window changes size.
 */
function useFitInViewport(
  bubble: RefObject<HTMLDivElement | null>,
  doll: RefObject<HTMLDivElement | null>,
  openId: number | null,
  mobile: boolean,
): Record<string, string> | undefined {
  const [fit, setFit] = useState<{ dy: number; max: number } | null>(null);
  useLayoutEffect(() => {
    const el = bubble.current;
    const anchor = doll.current;
    if (openId === null || !el || !anchor) {
      setFit(null);
      return;
    }
    const measure = () => {
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const box = el.getBoundingClientRect();
      let max: number;
      let dy = 0;
      if (mobile) {
        max = vh - 2 * VIEWPORT_MARGIN - BUBBLE_CHROME;
        // Layout sizes: the opening animation scales the bubble, which getBoundingClientRect would include.
        const centre = anchor.getBoundingClientRect().top + anchor.offsetHeight / 2;
        const height = Math.min(el.offsetHeight, vh - 2 * VIEWPORT_MARGIN);
        const natural = centre - height / 2;
        dy = Math.min(Math.max(natural, VIEWPORT_MARGIN), vh - VIEWPORT_MARGIN - height) - natural;
      } else {
        max = box.bottom - VIEWPORT_MARGIN - BUBBLE_CHROME;
      }
      max = Math.max(120, Math.min(680, Math.floor(max)));
      dy = Math.round(dy);
      setFit((cur) => (cur && cur.dy === dy && cur.max === max ? cur : { dy, max }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, [bubble, doll, openId, mobile]);
  return fit ? { "--bubble-dy": `${fit.dy}px`, "--panel-max": `${fit.max}px` } : undefined;
}

