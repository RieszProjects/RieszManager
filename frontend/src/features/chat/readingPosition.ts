import type { TranscriptRow } from "./turnGroups";

/** Replayed ACP history can regenerate both row keys and turn numbers. */
function identity(row: TranscriptRow): string | null {
  const item = row.kind === "turn-fold" ? row.details[0] : row;
  if (!item) return null;
  if (item.uuid) return "uuid:" + item.uuid;
  if (item.kind === "assistant" && item.msgId) return "message:" + item.msgId;
  return null;
}

function content(row: TranscriptRow): string | null {
  const item = row.kind === "turn-fold" ? row.details[0] : row;
  if (!item) return null;
  if (item.kind === "assistant") {
    const block = item.blocks.find((b) => b.type === "text" && b.text);
    if (block?.type === "text") return "assistant:" + block.text;
    const tool = item.blocks.find((b) => b.type === "tool");
    if (tool) return "tool:" + tool.id;
  }
  return "text" in item && item.text ? item.kind + ":" + item.text : null;
}

/** Match a visible row after history replacement. Prefer the same occurrence from the
 * end for repeated prompts: snapshots contain the tail, replays add older rows above it. */
export function replayIndex(before: readonly TranscriptRow[], after: readonly TranscriptRow[], index: number): number {
  const anchor = before[index];
  if (!anchor || !after.length) return -1;
  const expected = after.length - (before.length - index);
  const exact = after.findIndex((r) => r.key === anchor.key);
  if (exact >= 0) return exact;
  for (const identify of [identity, content]) {
    const value = identify(anchor);
    if (!value) continue;
    let best = -1;
    for (let i = 0; i < after.length; i++) {
      if (identify(after[i]) === value && (best < 0 || Math.abs(i - expected) < Math.abs(best - expected))) best = i;
    }
    if (best >= 0) return best;
  }
  return Math.max(0, expected);
}
