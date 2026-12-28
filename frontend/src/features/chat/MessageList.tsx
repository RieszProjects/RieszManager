import { ArrowDown, LoaderCircle } from "lucide-react";
import { Component, forwardRef, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import type { Item } from "@/api/types";
import { useUi } from "@/store/ui";
import { ItemView, MessageFoldContext } from "./MessageItems";
import { TurnFoldRowView } from "./TurnFoldRow";
import { replayAnchor, rowsRelocated, type ReadingAnchor } from "./readingPosition";
import { buildTranscriptRows, isTurnFoldRow, type TranscriptRow } from "./turnGroups";

/** Large starting index so prepending older items (even across negative handoff seqs) never hits 0. */
const START_INDEX = 1_000_000;

interface Props {
  sessionKey: string;
  items: Item[];
  /** Whether the newest turn is still running (or waiting for permission): kept expanded by default. */
  turnActive?: boolean;
  hasMore: boolean;
  loadingOlder: boolean;
  resetSeq?: number;
  onLoadOlder: () => void;
  footer: ReactNode;
  emptyState?: ReactNode;
}

const List = forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(function List(props, ref) {
  return <div {...props} ref={ref} className="rz-msg-list" />;
});

interface ListContext {
  footer: ReactNode;
  hasMore: boolean;
  loadingOlder: boolean;
  onFooterResize: () => void;
}

function HeaderSlot({ context }: { context?: ListContext }) {
  return (
    <div className="rz-msg-header">
      {context?.loadingOlder ? <LoaderCircle size={16} className="spin" /> : null}
    </div>
  );
}

function FooterSlot({ context }: { context?: ListContext }) {
  const el = useRef<HTMLDivElement>(null);
  const cb = useRef(context?.onFooterResize);
  cb.current = context?.onFooterResize;
  useEffect(() => {
    if (!el.current) return;
    const ro = new ResizeObserver(() => cb.current?.());
    ro.observe(el.current);
    return () => ro.disconnect();
  }, []);
  return <div ref={el} className="rz-msg-footer">{context?.footer}</div>;
}

const COMPONENTS = { List, Header: HeaderSlot, Footer: FooterSlot };

interface ReplayProps {
  rows: TranscriptRow[];
  revision: number;
  scroller: () => HTMLElement | null;
  pending: () => ReadingAnchor | null;
  restore: (anchor: ReadingAnchor) => void;
  children: ReactNode;
}

// React runs this before the old virtual rows are removed, even for a batched update.
// Reading the DOM in an effect would already see the replacement transcript.
class ReplayPosition extends Component<ReplayProps> {
  getSnapshotBeforeUpdate(prev: ReplayProps): ReadingAnchor | null {
    const next = this.props.rows;
    if (!next.length || !prev.rows.length) return null;
    const pending = this.props.pending();
    if (prev.revision === this.props.revision && !rowsRelocated(prev.rows, next)
      && !(pending && prev.rows[0].key !== next[0].key)) return null;
    // A second replay may arrive before Virtuoso has rendered the first target.
    // Carry the requested position forward instead of sampling the intermediate DOM.
    if (pending) return pending === "tail" ? pending : replayAnchor(prev.rows, next, [pending]);
    const el = this.props.scroller();
    if (!el) return null;
    if (el.scrollHeight - el.clientHeight - el.scrollTop <= 2) return "tail";
    const { top, bottom } = el.getBoundingClientRect();
    const visible = [];
    for (const row of el.querySelectorAll<HTMLElement>("[data-index]")) {
      const rect = row.getBoundingClientRect();
      if (rect.top >= bottom) break;
      if (rect.bottom <= top || rect.height === 0) continue;
      visible.push({ index: Number(row.dataset.index), offset: rect.top - top });
    }
    return replayAnchor(prev.rows, next, visible);
  }

  componentDidUpdate(_prev: ReplayProps, _state: unknown, anchor: ReadingAnchor | null) {
    if (anchor) this.props.restore(anchor);
  }

  render() { return this.props.children; }
}

interface IndexTracker {
  sessionKey: string;
  itemsRef: readonly { key: string }[] | null;
  keys: string[];
  firstIndex: number;
}

/**
 * Compute Virtuoso's `firstItemIndex` by exact item count delta anchored on `item.key`,
 * rather than `Math.max(0, items[0].seq)`. Clamping negative handoff seqs to 0 or having
 * seq gaps violates Virtuoso's prepend/shift invariant and jumps scroll to the top.
 */
function nextFirstIndex(tracker: IndexTracker, sessionKey: string, items: readonly { key: string }[]): number {
  if (tracker.sessionKey === sessionKey && tracker.itemsRef === items) {
    return tracker.firstIndex;
  }
  let idx = tracker.firstIndex;
  if (tracker.sessionKey !== sessionKey || !tracker.keys.length || !items.length) {
    idx = START_INDEX;
  } else if (items[0].key !== tracker.keys[0]) {
    // Align on the first item both lists share: it keeps its index, whatever was added in front of it
    // or dropped from the head (both at once included).
    const oldAt = new Map(tracker.keys.map((k, i) => [k, i]));
    for (let j = 0; j < items.length; j++) {
      const i = oldAt.get(items[j].key);
      if (i !== undefined) {
        idx = Math.max(0, tracker.firstIndex + i - j);
        break;
      }
    }
    // No shared item (e.g. session/load regenerated keys): keep firstIndex unchanged
    // so Virtuoso does not emit a negative shiftWithOffset yank.
  }
  tracker.sessionKey = sessionKey;
  tracker.itemsRef = items;
  tracker.keys = items.map((it) => it.key);
  tracker.firstIndex = idx;
  return idx;
}

export function MessageList({ sessionKey, items, turnActive = false, hasMore, loadingOlder, resetSeq = 0, onLoadOlder, footer, emptyState }: Props) {
  const ref = useRef<VirtuosoHandle>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const foldTurns = useUi((s) => s.foldTurns);
  const tracker = useRef<IndexTracker>({ sessionKey, itemsRef: null, keys: [], firstIndex: START_INDEX });
  const layoutEpoch = useRef(0);
  const rows = useMemo(() => buildTranscriptRows(items, turnActive, foldTurns), [items, turnActive, foldTurns]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // Manual fold choices live above Virtuoso's recycled rows (per session) so neither streaming updates
  // nor scrolling a fold out of the virtual viewport overrides what the user chose.
  const [foldChoices, setFoldChoices] = useState<{ sessionKey: string; map: ReadonlyMap<string, boolean> }>(() => ({
    sessionKey,
    map: new Map(),
  }));
  if (foldChoices.sessionKey !== sessionKey) {
    setFoldChoices({ sessionKey, map: new Map() });
  }

  const scrollToBottom = () => {
    cancelAnchorRestore();
    pinnedUntil.current = Date.now() + 1200;
    ref.current?.scrollToIndex({ index: "LAST", align: "end", behavior: "smooth" });
  };
  const toEnd = useCallback(() => ref.current?.scrollTo({ top: Number.MAX_SAFE_INTEGER }), []);

  // We position the list at the end ourselves (Virtuoso's initialTopMostItemIndex can
  // leave the list hidden forever). The list stays transparent until it has settled.
  const [settled, setSettled] = useState(false);
  const empty = rows.length === 0;
  const settledRef = useRef(false);
  settledRef.current = settled;
  const ready = useRef(false);
  const settleTimer = useRef<number | undefined>(undefined);
  const pinnedUntil = useRef(Date.now() + 2500);
  const atBottomRef = useRef(true);
  const endFrame = useRef<number | undefined>(undefined);
  const updateBottom = useCallback((bottom: boolean) => {
    // Resize callbacks can run before React commits the scroll state.
    atBottomRef.current = bottom;
    setAtBottom(bottom);
  }, []);

  // While a finger or the wheel is moving the list (including the momentum after
  // the finger lifts), never pull it back to the bottom: on phones that made the
  // first swipes of a running session snap back, as if the list were stuck.
  const touching = useRef(false);
  const handsOffUntil = useRef(0);
  const userScrolling = () => touching.current || Date.now() < handsOffUntil.current;
  const handsOff = (ms: number) => {
    handsOffUntil.current = Math.max(handsOffUntil.current, Date.now() + ms);
  };

  const restoring = useRef<ReadingAnchor | null>(null);
  const anchorTimers = useRef<number[]>([]);
  const foldOpenedAtBottom = useRef(false);
  const foldUserScrolled = useRef(false);
  const cancelAnchorRestore = () => {
    if (endFrame.current !== undefined) cancelAnimationFrame(endFrame.current);
    endFrame.current = undefined;
    for (const timer of anchorTimers.current) window.clearTimeout(timer);
    anchorTimers.current = [];
    restoring.current = null;
    pinnedUntil.current = 0;
  };
  const noteFoldScrollInput = (movesList: boolean) => {
    cancelAnchorRestore();
    if (movesList) foldUserScrolled.current = true;
  };

  // Both native message folds and turn folds are user-driven geometry changes. Collapsing near
  // the tail (or collapsing a fold opened from the tail that the user never scrolled away from)
  // must return to and keep following the *current* tail: Virtuoso's upward compensation otherwise
  // pulls the viewport into older rows. Reading-history collapses instead hold the click-time offset.
  const guardManualFold = (open: boolean, anchorKey?: string) => {
    cancelAnchorRestore();
    const scroller = wrapRef.current?.querySelector<HTMLElement>(".rz-msg-scroller");
    const nearBottom = scroller
      ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 80
      : atBottomRef.current;

    // Expanding already leaves the click-time offset and the content below it intact. In particular
    // do not pin the old tail while a running turn appends new rows: followOutput must keep the
    // newest rows rendered. Only a collapse needs protection from Virtuoso's upward compensation.
    if (open) {
      handsOffUntil.current = Math.max(handsOffUntil.current, Date.now() + 350);
      foldOpenedAtBottom.current = nearBottom;
      foldUserScrolled.current = false;
      return;
    }

    const followTail = nearBottom || (foldOpenedAtBottom.current && !foldUserScrolled.current);
    foldOpenedAtBottom.current = false;
    foldUserScrolled.current = false;

    if (followTail) {
      // Re-apply Virtuoso's end scroll, never a stale numeric scrollTop: if a tall streamed reply
      // arrives inside this window, every pass targets the new tail. Leave handsOffUntil clear so
      // totalListHeightChanged -> settle and followOutput are not suppressed and keep following.
      if (!touching.current) handsOffUntil.current = 0;
      pinnedUntil.current = Date.now() + 350;
      anchorTimers.current = [0, 80, 160, 280].map((delay) =>
        window.setTimeout(() => {
          if (!userScrolling()) toEnd();
        }, delay),
      );
      return;
    }

    // Reading history: keep the clicked fold's row at its screen position, never force the tail.
    // After a tall collapse Virtuoso's size compensation and re-measurement change which rows live
    // at a numeric scrollTop, so anchor on the row itself rather than rewriting a stale number.
    handsOffUntil.current = Math.max(handsOffUntil.current, Date.now() + 350);
    if (!scroller) return;
    const rowIndex = anchorKey ? rowsRef.current.findIndex((r) => r.key === anchorKey) : -1;
    if (rowIndex < 0) return;
    const clickedRow = wrapRef.current?.querySelector<HTMLElement>(`[data-index="${rowIndex}"]`);
    if (!clickedRow) return;
    const anchorOffset = clickedRow.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    restoreRow({ index: rowIndex, offset: anchorOffset });
  };

  const scrollerElement = () => wrapRef.current?.querySelector<HTMLElement>(".rz-msg-scroller") ?? null;
  const restoreRow = (anchor: ReadingAnchor) => {
    cancelAnchorRestore();
    restoring.current = anchor;
    if (anchor === "tail") pinnedUntil.current = Date.now() + 1200;
    else handsOff(350);

    // A busy browser may take several frames to render and measure the requested
    // row. Keep checking until its position settles. Bound retries for a row that
    // cannot reach the requested offset (e.g. the new last row).
    const align = () => {
      const current = scrollerElement();
      if (!current) return false;
      if (anchor === "tail") {
        if (current.scrollHeight - current.clientHeight - current.scrollTop <= 1) return true;
        toEnd();
        return false;
      }
      const row = current.querySelector<HTMLElement>(`[data-index="${anchor.index}"]`);
      if (!row) {
        ref.current?.scrollToIndex({ index: anchor.index, align: "start", offset: -Math.round(anchor.offset) });
        return false;
      }
      const delta = row.getBoundingClientRect().top - current.getBoundingClientRect().top - anchor.offset;
      if (Math.abs(delta) <= 1) return true;
      current.scrollTop += delta;
      return false;
    };
    let steady = 0;
    let attempts = 0;
    const check = () => {
      steady = align() ? steady + 1 : 0;
      if (steady >= 4 || ++attempts >= 24) {
        restoring.current = null;
        anchorTimers.current = [];
        return;
      }
      anchorTimers.current = [window.setTimeout(check, 50)];
    };
    check();
  };

  const toggleFold = useCallback((turnKey: string, open: boolean) => {
    guardManualFold(open, turnKey);
    setFoldChoices((cur) => {
      const next = new Map(cur.map);
      next.set(turnKey, open);
      return { ...cur, map: next };
    });
  }, []);

  const folds = useMemo(() => {
    const opened = new Set<string>();
    return {
      opened,
      toggle(key: string, open: boolean) {
        if (open) opened.add(key);
        else opened.delete(key);
        guardManualFold(open, key);
      },
    };
  }, [sessionKey]);

  useEffect(() => () => {
    cancelAnchorRestore();
    foldOpenedAtBottom.current = false;
    foldUserScrolled.current = false;
  }, [sessionKey]);

  // Capture whether we were at the bottom *before* Virtuoso commits a server-driven reset
  // (e.g. an idle Antigravity/Codex/dsh driver waking up and replaying history with new keys).
  const prevResetSeq = useRef(resetSeq);
  if (resetSeq !== prevResetSeq.current) {
    prevResetSeq.current = resetSeq;
    if (ready.current && (restoring.current === "tail" || (!restoring.current && atBottomRef.current))) {
      // A replacement can remove the head and append rows in the same commit.
      // Virtuoso's prepend compensation would then leave blank space below the last row.
      // Discard stale measurements only when following the tail, never while reading history.
      if (tracker.current.keys[0] !== rows[0]?.key) layoutEpoch.current++;
      pinnedUntil.current = Math.max(pinnedUntil.current, Date.now() + 1200);
    }
  }

  const listKey = `${sessionKey}:${layoutEpoch.current}`;
  const firstIndex = nextFirstIndex(tracker.current, listKey, rows);

  useEffect(() => {
    ready.current = false;
    settledRef.current = false;
    setSettled(false);
    window.clearTimeout(settleTimer.current);
    pinnedUntil.current = Date.now() + 2500;
    const release = () => {
      pinnedUntil.current = 0;
    };
    window.addEventListener("wheel", release, { once: true, passive: true });
    window.addEventListener("touchstart", release, { once: true, passive: true });
    return () => {
      window.clearTimeout(settleTimer.current);
      if (endFrame.current !== undefined) cancelAnimationFrame(endFrame.current);
      endFrame.current = undefined;
      window.removeEventListener("wheel", release);
      window.removeEventListener("touchstart", release);
    };
  }, [sessionKey, empty]);

  const settle = useCallback(() => {
    const followsTail = () => atBottomRef.current || Date.now() < pinnedUntil.current;
    if (!ready.current || userScrolling() || !followsTail() || endFrame.current !== undefined) return;
    endFrame.current = requestAnimationFrame(() => {
      endFrame.current = undefined;
      if (followsTail() && !userScrolling() && !restoring.current) toEnd();
    });
  }, [toEnd]);

  const onItemsRendered = useCallback(
    (rendered: unknown[]) => {
      if (!rendered.length || ready.current) return;
      ready.current = true;
      toEnd();
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(() => {
        toEnd();
        settledRef.current = true;
        setSettled(true);
      }, 60);
    },
    [toEnd],
  );

  // Virtuoso reports top during a remount before it has measured a single row.
  const canLoadOlder = () => settledRef.current && ready.current && hasMore && !loadingOlder
    && !restoring.current && Date.now() >= pinnedUntil.current;

  const context = useMemo<ListContext>(
    () => ({ footer, hasMore, loadingOlder, onFooterResize: settle }),
    [footer, hasMore, loadingOlder, settle],
  );

  if (!rows.length && emptyState) {
    return (
      <div className="rz-msg-scroll-empty">
        {emptyState}
        <div className="rz-msg-footer">{footer}</div>
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      className={`rz-msg-wrap${settled ? "" : " settling"}`}
      onPointerDownCapture={() => noteFoldScrollInput(false)}
      onTouchStart={() => { noteFoldScrollInput(false); touching.current = true; }}
      onTouchMove={() => noteFoldScrollInput(true)}
      onTouchEnd={() => { touching.current = false; handsOff(700); }}
      onTouchCancel={() => { touching.current = false; handsOff(700); }}
      onWheel={() => { noteFoldScrollInput(true); handsOff(350); }}
      onKeyDownCapture={(e) => noteFoldScrollInput(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key))}
      onScrollCapture={(e) => {
        if (Date.now() < handsOffUntil.current) handsOff(150);
        const el = e.target;
        // Reaching the end can render taller rows and undo the scroll before
        // Virtuoso reports atBottom. Remember that intent until the next input.
        if (el instanceof HTMLElement && el.classList.contains("rz-msg-scroller")
          && !restoring.current && !userScrolling() && el.scrollTop > 0
          && el.scrollHeight - el.scrollTop - el.clientHeight <= 2) {
          pinnedUntil.current = Math.max(pinnedUntil.current, Date.now() + 400);
        }
      }}
    >
      <ReplayPosition key={sessionKey} revision={resetSeq} rows={rows} scroller={scrollerElement}
        pending={() => restoring.current} restore={restoreRow}>
        <Virtuoso
          key={listKey}
          ref={ref}
          className="rz-msg-scroller"
          data={rows}
          firstItemIndex={firstIndex}
          computeItemKey={(_, row) => row.key}
          itemContent={(_, row) => (
            <div className="rz-msg-row">
              <MessageFoldContext.Provider value={folds}>
                {isTurnFoldRow(row) ? (
                  <TurnFoldRowView row={row} manualOpen={foldChoices.map.get(row.turnKey) ?? null} onToggle={toggleFold} />
                ) : (
                  <ItemView item={row} />
                )}
              </MessageFoldContext.Provider>
            </div>
          )}
          followOutput={(bottom) => (bottom && !restoring.current && !userScrolling() ? "auto" : false)}
          atBottomStateChange={updateBottom}
          atBottomThreshold={80}
          startReached={() => {
            if (canLoadOlder()) onLoadOlder();
          }}
          // startReached fires once per first item: after a load that failed (or one it skipped while
          // settling), getting back to the top is what asks again.
          atTopStateChange={(atTop) => {
            if (atTop && canLoadOlder()) onLoadOlder();
          }}
          increaseViewportBy={{ top: 800, bottom: 400 }}
          context={context}
          itemsRendered={onItemsRendered}
          totalListHeightChanged={settle}
          components={COMPONENTS}
        />
      </ReplayPosition>
      {!atBottom && (
        <button type="button" className="rz-jump" onClick={scrollToBottom} aria-label="回到底部">
          <ArrowDown size={16} />
        </button>
      )}
    </div>
  );
}
