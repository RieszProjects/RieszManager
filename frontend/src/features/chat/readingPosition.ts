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

export type ReadingAnchor = { index: number; offset: number } | "tail";

function sameKey(a: TranscriptRow, b: TranscriptRow): boolean {
  if (a.key !== b.key) return false;
  const id = identity(a);
  return !id || !identity(b) || identity(b) === id;
}

/** Appends do not move existing rows. Virtuoso already compensates for pure prepends. */
export function rowsRelocated(before: readonly TranscriptRow[], after: readonly TranscriptRow[]): boolean {
  if (before === after || !before.length || !after.length) return false;
  if (before.length > after.length) return true;
  const shift = before[0].key === after[0].key ? 0 : after.length - before.length;
  return before.some((row, i) => !sameKey(row, after[i + shift]));
}

/** When a transient row disappears, a surviving neighbour is better than a guessed position.
 * Try stable identifiers across the viewport before relying on potentially repeated text. */
export function replayAnchor(before: readonly TranscriptRow[], after: readonly TranscriptRow[],
  visible: { index: number; offset: number }[]): ReadingAnchor | null {
  if (!after.length) return null;
  const candidates = visible.filter((row) => before[row.index]);
  for (const row of candidates) {
    const index = after.findIndex((r) => sameKey(before[row.index], r));
    if (index >= 0) return { index, offset: row.offset };
  }
  // Replays add older pages above the current window. For duplicates prefer
  // the occurrence with the closest distance from the tail.
  const shift = after.length - before.length;
  for (const identify of [identity, content]) {
    for (const row of candidates) {
      const value = identify(before[row.index]);
      if (!value) continue;
      const expected = row.index + shift;
      let best = -1;
      for (let i = 0; i < after.length; i++) {
        if (identify(after[i]) === value && (best < 0 || Math.abs(i - expected) < Math.abs(best - expected))) best = i;
      }
      if (best >= 0) return { index: best, offset: row.offset };
    }
  }
  const first = candidates[0];
  return first ? { index: Math.max(0, shift + first.index), offset: first.offset } : null;
}
