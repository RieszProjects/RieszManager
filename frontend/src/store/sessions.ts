/** Per-session live data: transcript items, process state and the streaming overlay. */
import { create } from "zustand";
import { api } from "@/api/client";
import type { AssistantItem, Item, PartialBlock, ServerEvent, SessionState } from "@/api/types";
import { invalidateSentFiles } from "@/features/chat/tools/SentFiles";
import {
  emptyTps,
  onBlockStart,
  onJoinMidway,
  onStepReset,
  onTurnEnd,
  onTurnStart,
  recordChunk,
  recordUsage,
  type TpsState,
} from "@/lib/tps";

export interface OverlayBlock extends PartialBlock {
  index: number;
  done: boolean;
}

export interface StreamOverlay {
  msgId: string | null;
  blocks: OverlayBlock[];
}

export interface EphemeralNotice {
  id: number;
  level: string;
  text: string;
  ts: number;
}

export interface SessionData {
  items: Item[];
  hasMore: boolean;
  loaded: boolean;
  loadingOlder: boolean;
  /** Incremented whenever the server replaces the item list (reset or disjoint snapshot). */
  resetSeq: number;
  state: SessionState | null;
  stream: StreamOverlay | null;
  notices: EphemeralNotice[];
  turnStartedAt: number | null;
  exited: { code: number; stderr: string[] } | null;
  tps: TpsState;
}

const empty = (): SessionData => ({
  items: [],
  hasMore: false,
  loaded: false,
  loadingOlder: false,
  resetSeq: 0,
  state: null,
  stream: null,
  notices: [],
  turnStartedAt: null,
  exited: null,
  tps: emptyTps(),
});

/**
 * Reconcile a fresh `snapshot` with already-loaded items (e.g. after a WebSocket reconnect).
 * Preserves older items the user already had loaded before the snapshot window so the list's
 * front never shifts forward unexpectedly and yanks scroll upward.
 */
export function mergeSnapshot(
  current: Item[],
  incoming: Item[],
  curHasMore: boolean,
  inHasMore: boolean,
): { items: Item[]; hasMore: boolean; replaced: boolean } {
  if (!current.length) return { items: incoming, hasMore: inHasMore, replaced: false };
  if (!incoming.length) return { items: incoming, hasMore: inHasMore, replaced: true };
  const incomingKeys = new Set(incoming.map((it) => it.key));
  const overlaps = current.some((it) => incomingKeys.has(it.key));
  if (!overlaps) return { items: incoming, hasMore: inHasMore, replaced: true };
  const firstInSeq = incoming[0].seq;
  if (current[0].seq < firstInSeq) {
    const older = current.filter((it) => it.seq < firstInSeq && !incomingKeys.has(it.key));
    if (older.length) {
      return { items: [...older, ...incoming], hasMore: curHasMore, replaced: false };
    }
  }
  return { items: incoming, hasMore: inHasMore, replaced: false };
}

function mergeItems(current: Item[], incoming: Item[]): Item[] {
  if (incoming.length === 0) return current;
  const byKey = new Map<string, Item>();
  for (const it of current) byKey.set(it.key, it);
  let needsSort = false;
  const last = current.length ? current[current.length - 1].seq : -Infinity;
  for (const it of incoming) {
    if (!byKey.has(it.key) && it.seq < last) needsSort = true;
    byKey.set(it.key, it);
  }
  const merged = Array.from(byKey.values());
  if (needsSort || merged.length !== current.length + incoming.length) merged.sort((a, b) => a.seq - b.seq);
  return merged;
}

function overlayFromPartial(state: SessionState | null): StreamOverlay | null {
  const partial = state?.partial;
  if (!partial) return null;
  const blocks = Object.entries(partial.blocks)
    .map(([index, b]) => ({ ...b, index: Number(index), done: false }))
    .sort((a, b) => a.index - b.index);
  return { msgId: partial.msgId, blocks };
}

let noticeId = 0;

/** True if a streamed block is already present in the persisted assistant item. */
function represented(item: Item | undefined, block: OverlayBlock): boolean {
  if (!item || item.kind !== "assistant") return false;
  if (block.type === "tool_use" || block.type === "server_tool_use") {
    return item.blocks.some((b) => b.type === "tool" && b.id === block.id);
  }
  if (block.type === "text") {
    const t = block.text.trim();
    return item.blocks.some((b) => b.type === "text" && t.length > 0 && b.text.trim().startsWith(t.slice(0, 200)));
  }
  if (block.type === "thinking") return block.done && item.blocks.some((b) => b.type === "thinking");
  return block.done;
}

function pruneOverlay(stream: StreamOverlay | null, items: Item[]): StreamOverlay | null {
  if (!stream?.msgId) return stream;
  const key = `a:${stream.msgId}`;
  const item = items.find((it) => it.key === key);
  if (!item) return stream;
  const blocks = stream.blocks.filter((b) => !represented(item, b));
  if (blocks.length === stream.blocks.length) return stream;
  return blocks.length ? { ...stream, blocks } : null;
}

function assistantText(item: AssistantItem): string {
  let out = "";
  for (const b of item.blocks) {
    if (b.type === "text" || b.type === "thinking") out += b.text;
  }
  return out;
}

function toolResultCount(item: AssistantItem): number {
  let count = 0;
  for (const b of item.blocks) {
    if (b.type === "tool" && b.result !== null) count++;
  }
  return count;
}

function updateTpsFromItems(d: SessionData, incoming: Item[], now: number): TpsState {
  if (!d.loaded || incoming.length === 0) return d.tps;
  const active = Boolean(d.state?.busy || d.stream || d.turnStartedAt);
  const prevByKey = new Map<string, Item>();
  for (const it of d.items) prevByKey.set(it.key, it);
  let tps = d.tps;
  for (const inc of incoming) {
    if (inc.kind === "user") {
      tps = onStepReset(tps, now);
      continue;
    }
    if (inc.kind !== "assistant" || inc.synthetic) continue;
    const prev = prevByKey.get(inc.key);
    const prevAssistant = prev?.kind === "assistant" ? prev : undefined;
    if (toolResultCount(inc) > (prevAssistant ? toolResultCount(prevAssistant) : 0)) {
      tps = onStepReset(tps, now);
    }
    // Claude Code streams its output (stream events); counting the transcript too would count it twice.
    if (active && (d.state?.harness ?? "claude") !== "claude") {
      const incText = assistantText(inc);
      const prevText = prevAssistant ? assistantText(prevAssistant) : "";
      if (incText.length > prevText.length && (!inc.usage?.output_tokens || prevAssistant !== undefined)) {
        tps = recordChunk(tps, incText.slice(prevText.length), now);
      }
    }
    const outTokens = inc.usage?.output_tokens;
    const prevOut = prevAssistant?.usage?.output_tokens ?? 0;
    if (active && typeof outTokens === "number" && outTokens > 0 && outTokens !== prevOut) {
      tps = recordUsage(tps, outTokens, now);
    }
  }
  return tps;
}

interface SessionsStore {
  data: Record<string, SessionData>;
  get: (sid: string) => SessionData;
  handleEvent: (event: ServerEvent) => void;
  loadOlder: (sid: string) => Promise<void>;
  setState: (sid: string, state: SessionState) => void;
  dismissNotice: (sid: string, id: number) => void;
}

export const useSessions = create<SessionsStore>((set, get) => {
  const update = (sid: string, fn: (d: SessionData) => Partial<SessionData>) =>
    set((s) => {
      const current = s.data[sid] ?? empty();
      return { data: { ...s.data, [sid]: { ...current, ...fn(current) } } };
    });

  return {
    data: {},
    get: (sid) => get().data[sid] ?? empty(),

    setState: (sid, state) =>
      update(sid, (d) => {
        const wasBusy = Boolean(d.state?.busy);
        const now = Date.now();
        const tps = state.busy && !wasBusy ? onTurnStart(d.tps, now) : !state.busy && wasBusy ? onTurnEnd(d.tps) : d.tps;
        return {
          state,
          turnStartedAt: state.busy ? d.turnStartedAt ?? now : null,
          stream: state.busy ? d.stream : null,
          tps,
        };
      }),

    dismissNotice: (sid, id) => update(sid, (d) => ({ notices: d.notices.filter((n) => n.id !== id) })),

    loadOlder: async (sid) => {
      const d = get().get(sid);
      if (!d.hasMore || d.loadingOlder || d.items.length === 0) return;
      update(sid, () => ({ loadingOlder: true }));
      try {
        const res = await api<{ items: Item[]; hasMore: boolean }>(`sessions/${sid}/items`, {
          query: { before: d.items[0].seq, limit: 160 },
        });
        // The list was replaced meanwhile (a reset): this page belongs to the old one.
        update(sid, (cur) => (cur.resetSeq !== d.resetSeq
          ? { loadingOlder: false }
          : { items: mergeItems(cur.items, res.items), hasMore: res.hasMore, loadingOlder: false }));
      } catch {
        update(sid, () => ({ loadingOlder: false }));
      }
    },

    handleEvent: (event) => {
      if (!("sessionId" in event) || !event.sessionId) return;
      const sid = event.sessionId;
      switch (event.ev) {
        case "snapshot":
          update(sid, (d) => {
            const merged = mergeSnapshot(d.items, event.items, d.hasMore, event.hasMore);
            return {
              items: merged.items,
              hasMore: merged.hasMore,
              loaded: true,
              resetSeq: merged.replaced ? d.resetSeq + 1 : d.resetSeq,
              state: event.state,
              stream: overlayFromPartial(event.state),
              turnStartedAt: event.state.busy ? d.turnStartedAt ?? Date.now() : null,
              notices: event.state.busy ? d.notices : [],
              // Busy: what is being produced began before this snapshot. Idle: whatever was live has ended
              // (the result may have come while the page was not subscribed).
              tps: event.state.busy ? onJoinMidway(d.tps, Date.now()) : onTurnEnd(d.tps),
            };
          });
          break;
        case "reset":
          update(sid, (d) => {
            // Claude sends only the last page on a transcript rebuild. Keep already loaded
            // pages only if the boundary still belongs to the same history at the same position.
            const first = event.items[0];
            const contiguous = event.hasMore && first && d.items.some((it) => it.key === first.key && it.seq === first.seq);
            const page = contiguous ? mergeSnapshot(d.items, event.items, d.hasMore, true) : event;
            return { items: page.items, hasMore: page.hasMore, loaded: true, resetSeq: d.resetSeq + 1 };
          });
          break;
        case "items":
          update(sid, (d) => {
            const now = Date.now();
            const tps = updateTpsFromItems(d, event.items, now);
            const items = mergeItems(d.items, event.items);
            // A reply (or its error) arrived: the request a retry notice was about is over.
            const answered = event.items.some((it) => it.kind === "assistant" || it.kind === "notice" || it.kind === "interrupted");
            return { items, tps, stream: pruneOverlay(d.stream, items), ...(answered && d.notices.length ? { notices: [] } : {}) };
          });
          break;
        case "state":
          get().setState(sid, event.state);
          if (event.state.alive) update(sid, () => ({ exited: null }));
          break;
        case "stream":
          update(sid, (d) => {
            const now = Date.now();
            if (event.op === "start") {
              return { stream: { msgId: event.msgId, blocks: [] }, notices: [], tps: onTurnStart(d.tps, now) };
            }
            const stream: StreamOverlay = d.stream && d.stream.msgId === event.msgId
              ? { ...d.stream, blocks: [...d.stream.blocks] }
              : { msgId: event.msgId, blocks: [] };
            const idx = stream.blocks.findIndex((b) => b.index === event.index);
            let tps = d.tps;
            if (event.op === "block") {
              tps = onBlockStart(tps, now);
              const block: OverlayBlock = {
                index: event.index ?? 0, type: event.blockType ?? "text", text: "", name: event.name, id: event.id, done: false,
              };
              if (idx >= 0) stream.blocks[idx] = block;
              else stream.blocks.push(block);
            } else if (event.op === "delta" && idx >= 0) {
              const chunk = event.text ?? "";
              stream.blocks[idx] = { ...stream.blocks[idx], text: stream.blocks[idx].text + chunk };
              if (chunk) tps = recordChunk(tps, chunk, now);
            } else if (event.op === "block_stop" && idx >= 0) {
              stream.blocks[idx] = { ...stream.blocks[idx], done: true };
              return { stream: pruneOverlay(stream, d.items), turnStartedAt: d.turnStartedAt ?? now, notices: [], tps };
            }
            // Output is arriving, so the retry worked.
            return { stream, turnStartedAt: d.turnStartedAt ?? now, notices: [], tps };
          });
          break;
        case "result":
          update(sid, (d) => ({
            stream: null,
            turnStartedAt: null,
            notices: [],
            tps: onTurnEnd(d.tps),
            state: d.state ? { ...d.state, lastResult: event.result } : d.state,
          }));
          break;
        case "notice":
          // What the request in progress is going through ("overloaded, retrying (2/7)"): only the latest counts,
          // and it goes away when output arrives or the turn ends (above and below).
          update(sid, () => ({ notices: [{ id: ++noticeId, level: event.level, text: event.text, ts: Date.now() }] }));
          break;
        case "shared":
          invalidateSentFiles(sid);
          break;
        case "exit":
          update(sid, (d) => ({
            exited: { code: event.code, stderr: event.stderr },
            stream: null,
            turnStartedAt: null,
            notices: [],
            tps: onTurnEnd(d.tps),
          }));
          break;
        default:
          break;
      }
    },
  };
});
