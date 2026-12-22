import { ArrowDown, LoaderCircle } from "lucide-react";
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import type { Item } from "@/api/types";
import { ItemView, MessageFoldContext } from "./MessageItems";

/** Large starting index so prepending older items (even across negative handoff seqs) never hits 0. */
const START_INDEX = 1_000_000;

interface Props {
  sessionKey: string;
  items: Item[];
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

interface IndexTracker {
  sessionKey: string;
  itemsRef: Item[] | null;
  keys: string[];
  firstIndex: number;
}

/**
 * Compute Virtuoso's `firstItemIndex` by exact item count delta anchored on `item.key`,
 * rather than `Math.max(0, items[0].seq)`. Clamping negative handoff seqs to 0 or having
 * seq gaps violates Virtuoso's prepend/shift invariant and jumps scroll to the top.
 */
function nextFirstIndex(tracker: IndexTracker, sessionKey: string, items: Item[]): number {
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

export function MessageList({ sessionKey, items, hasMore, loadingOlder, resetSeq = 0, onLoadOlder, footer, emptyState }: Props) {
  const ref = useRef<VirtuosoHandle>(null);
  const [atBottom, setAtBottom] = useState(true);
  const tracker = useRef<IndexTracker>({ sessionKey, itemsRef: null, keys: [], firstIndex: START_INDEX });
  const layoutEpoch = useRef(0);

  const scrollToBottom = useCallback(() => {
    ref.current?.scrollToIndex({ index: "LAST", align: "end", behavior: "smooth" });
  }, []);

  // We position the list at the end ourselves (Virtuoso's initialTopMostItemIndex can
  // leave the list hidden forever). The list stays transparent until it has settled.
  const [settled, setSettled] = useState(false);
  const settledRef = useRef(false);
  settledRef.current = settled;
  const ready = useRef(false);
  const settleTimer = useRef<number | undefined>(undefined);
  const pinnedUntil = useRef(Date.now() + 2500);
  const atBottomRef = useRef(true);
  atBottomRef.current = atBottom;

  // While a finger or the wheel is moving the list (including the momentum after
  // the finger lifts), never pull it back to the bottom: on phones that made the
  // first swipes of a running session snap back, as if the list were stuck.
  const touching = useRef(false);
  const handsOffUntil = useRef(0);
  const userScrolling = () => touching.current || Date.now() < handsOffUntil.current;
  const handsOff = (ms: number) => {
    handsOffUntil.current = Math.max(handsOffUntil.current, Date.now() + ms);
  };

  const folds = useMemo(() => {
    const opened = new Set<string>();
    return {
      opened,
      toggle(key: string, open: boolean) {
        if (open) opened.add(key);
        else opened.delete(key);
        // Let a manually expanded row grow downwards instead of following its tail.
        pinnedUntil.current = 0;
        handsOffUntil.current = Math.max(handsOffUntil.current, Date.now() + 350);
      },
    };
  }, [sessionKey]);

  // Capture whether we were at the bottom *before* Virtuoso commits a server-driven reset
  // (e.g. an idle Antigravity/Codex/dsh driver waking up and replaying history with new keys).
  const prevResetSeq = useRef(resetSeq);
  const pinAfterReset = useRef(false);
  if (resetSeq !== prevResetSeq.current) {
    prevResetSeq.current = resetSeq;
    if (ready.current && atBottomRef.current && !userScrolling()) {
      // A replacement can remove the head and append rows in the same commit.
      // Virtuoso's prepend compensation would then leave blank space below the last row.
      // Discard stale measurements only when following the tail, never while reading history.
      if (tracker.current.keys[0] !== items[0]?.key) layoutEpoch.current++;
      pinAfterReset.current = true;
      pinnedUntil.current = Math.max(pinnedUntil.current, Date.now() + 1200);
    }
  }

  const listKey = `${sessionKey}:${layoutEpoch.current}`;
  const firstIndex = nextFirstIndex(tracker.current, listKey, items);

  useEffect(() => {
    ready.current = false;
    settledRef.current = false;
    setSettled(false);
    pinAfterReset.current = false;
    window.clearTimeout(settleTimer.current);
    pinnedUntil.current = Date.now() + 2500;
    const release = () => {
      pinnedUntil.current = 0;
    };
    window.addEventListener("wheel", release, { once: true, passive: true });
    window.addEventListener("touchstart", release, { once: true, passive: true });
    return () => {
      window.clearTimeout(settleTimer.current);
      window.removeEventListener("wheel", release);
      window.removeEventListener("touchstart", release);
    };
  }, [sessionKey]);

  const toEnd = useCallback(() => ref.current?.scrollTo({ top: Number.MAX_SAFE_INTEGER }), []);

  useEffect(() => {
    if (!pinAfterReset.current) return;
    pinAfterReset.current = false;
    const raf = requestAnimationFrame(toEnd);
    const t = window.setTimeout(() => {
      if (!userScrolling()) toEnd();
    }, 60);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [resetSeq, toEnd]);

  const settle = useCallback(() => {
    if (!ready.current || userScrolling()) return;
    if (atBottomRef.current || Date.now() < pinnedUntil.current) requestAnimationFrame(toEnd);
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

  const context = useMemo<ListContext>(
    () => ({ footer, hasMore, loadingOlder, onFooterResize: settle }),
    [footer, hasMore, loadingOlder, settle],
  );

  if (!items.length && emptyState) {
    return (
      <div className="rz-msg-scroll-empty">
        {emptyState}
        <div className="rz-msg-footer">{footer}</div>
      </div>
    );
  }

  return (
    <div
      className={`rz-msg-wrap${settled ? "" : " settling"}`}
      onTouchStart={() => { touching.current = true; }}
      onTouchEnd={() => { touching.current = false; handsOff(700); }}
      onTouchCancel={() => { touching.current = false; handsOff(700); }}
      onWheel={() => handsOff(350)}
      onScrollCapture={() => Date.now() < handsOffUntil.current && handsOff(150)}
    >
      <Virtuoso
        key={listKey}
        ref={ref}
        className="rz-msg-scroller"
        data={items}
        firstItemIndex={firstIndex}
        computeItemKey={(_, item) => item.key}
        itemContent={(_, item) => (
          <div className="rz-msg-row">
            <MessageFoldContext.Provider value={folds}>
              <ItemView item={item} />
            </MessageFoldContext.Provider>
          </div>
        )}
        followOutput={(bottom) => (bottom && !userScrolling() ? "auto" : false)}
        atBottomStateChange={setAtBottom}
        atBottomThreshold={80}
        startReached={() => {
          if (settledRef.current && ready.current && hasMore) onLoadOlder();
        }}
        // startReached fires once per first item: after a load that failed (or one it skipped while
        // settling), getting back to the top is what asks again.
        atTopStateChange={(atTop) => {
          if (atTop && settledRef.current && ready.current && hasMore) onLoadOlder();
        }}
        increaseViewportBy={{ top: 800, bottom: 400 }}
        context={context}
        itemsRendered={onItemsRendered}
        totalListHeightChanged={settle}
        components={COMPONENTS}
      />
      {!atBottom && (
        <button type="button" className="rz-jump" onClick={scrollToBottom} aria-label="回到底部">
          <ArrowDown size={16} />
        </button>
      )}
    </div>
  );
}
