/** Frontend-only turn grouping: fold a turn's execution details while keeping prompts, errors and the final answer visible. */
import type { AssistantBlock, AssistantItem, Item } from "@/api/types";

export interface TurnFoldRow {
  kind: "turn-fold";
  /** Stable Virtuoso key derived from the fold's first detail item. */
  key: string;
  /** Per-fold key for manual open choices: one turn may emit several folds around visible items. */
  turnKey: string;
  /** True for folds in the newest turn while the agent is still working on it or waiting for the user. */
  active: boolean;
  details: Item[];
  toolCount: number;
  /** Thinking blocks and intermediate assistant progress notes inside `details`. */
  stepCount: number;
  hasError: boolean;
}

export type TranscriptRow = Item | TurnFoldRow;

export function isTurnFoldRow(row: TranscriptRow): row is TurnFoldRow {
  return row.kind === "turn-fold";
}

/**
 * A user prompt, slash command or `!` bash command opens a new turn (peer/subagent callbacks included).
 * A `queued` user item was injected mid-turn (Claude Code `queued_command`): it stays visible inside
 * the open turn instead of splitting it. With no open turn yet (e.g. the opening prompt is on an
 * earlier unloaded page), it anchors its own segment as a fallback.
 */
export function isTurnStart(item: Item, hasOpenTurn = true): boolean {
  if (item.kind === "command" || item.kind === "bash") return true;
  if (item.kind !== "user") return false;
  return !item.queued || !hasOpenTurn;
}

interface TurnSegment {
  key: string;
  prompt: Item | null;
  rest: Item[];
}

interface ToolBoundary {
  itemIndex: number;
  blockIndex: number;
}

/**
 * Tools that render user-facing output or navigation cards under their head (see ToolBlock.tsx:
 * SentFiles, SubagentBar, ChildSessionLink, NoteShortcut). The whole tool block stays in the main
 * stream even when folding is on. Mirrors toolMeta/SentFiles naming without runtime imports so this
 * module stays dependency-free (and directly runnable under `node --test`).
 */
export function isUserOutputTool(name: string): boolean {
  if (name === "Agent" || name === "Task" || name === "subAgentActivity") return true;
  const n = name.replace(/^Run /, "");
  const m = /^mcp_+riesz_+([a-z_]+)$/i.exec(n) ?? /^([a-z_]+)\b/.exec(n);
  if (!m) return false;
  const riesz = m[1];
  return riesz === "send_file" || riesz === "note_write" || riesz === "browser_task" || riesz.startsWith("subagent_");
}

function partitionAssistant(
  item: AssistantItem,
  itemIndex: number,
  lastTool: ToolBoundary | null,
  isFinalAnswer: boolean,
): { detail: AssistantItem | null; visible: AssistantItem | null; tools: number; steps: number; hasError: boolean } {
  const detailBlocks: AssistantBlock[] = [];
  const visibleBlocks: AssistantBlock[] = [];
  const blockKinds: Array<"detail" | "visible"> = [];
  let tools = 0;
  let steps = 0;
  let hasError = false;

  item.blocks.forEach((block, blockIndex) => {
    if (block.type === "thinking") {
      detailBlocks.push(block);
      blockKinds.push("detail");
      steps++;
      return;
    }
    if (block.type === "tool") {
      if (isUserOutputTool(block.name)) {
        visibleBlocks.push(block);
        blockKinds.push("visible");
      } else {
        detailBlocks.push(block);
        blockKinds.push("detail");
        tools++;
        if (block.result?.isError) hasError = true;
      }
      return;
    }
    const beforeLastTool = lastTool !== null
      && (itemIndex < lastTool.itemIndex || (itemIndex === lastTool.itemIndex && blockIndex < lastTool.blockIndex));
    if (!isFinalAnswer && !item.isError && beforeLastTool) {
      detailBlocks.push(block);
      blockKinds.push("detail");
      steps++;
    } else {
      visibleBlocks.push(block);
      blockKinds.push("visible");
    }
  });

  // The two-bucket split below cannot represent visible -> detail within one assistant item
  // without reordering its blocks (e.g. final text -> send_file -> task_status_set). Keep such
  // items whole and visible; detail -> visible (thinking -> answer) still folds normally.
  let seenVisible = false;
  for (const kind of blockKinds) {
    if (kind === "visible") seenVisible = true;
    else if (seenVisible) return { detail: null, visible: item, tools: 0, steps: 0, hasError: false };
  }

  const hasVisible = visibleBlocks.length > 0;
  return {
    // Keep a model-switch note on the visible part (or on the details if nothing stays visible).
    detail: detailBlocks.length ? { ...item, blocks: detailBlocks, ...(hasVisible ? { modelNote: undefined } : {}) } : null,
    visible: hasVisible ? { ...item, blocks: visibleBlocks } : null,
    tools,
    steps,
    hasError,
  };
}

function segmentRows(segment: TurnSegment, active: boolean): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  if (segment.prompt) rows.push(segment.prompt);

  let lastTool: ToolBoundary | null = null;
  let finalAnswerIndex = -1;
  for (let i = segment.rest.length - 1; i >= 0; i--) {
    const it = segment.rest[i];
    if (it.kind !== "assistant") continue;
    if (finalAnswerIndex < 0 && !it.synthetic && !it.isError && it.blocks.some((b) => b.type === "text" && Boolean(b.text.trim()))) {
      finalAnswerIndex = i;
    }
    if (!lastTool) {
      for (let b = it.blocks.length - 1; b >= 0; b--) {
        if (it.blocks[b].type === "tool") {
          lastTool = { itemIndex: i, blockIndex: b };
          break;
        }
      }
    }
    if (lastTool && finalAnswerIndex >= 0) break;
  }

  let details: Item[] = [];
  let toolCount = 0;
  let stepCount = 0;
  let hasError = false;

  const flush = () => {
    if (!details.length) return;
    const key = `fold:${details[0].key}`;
    rows.push({ kind: "turn-fold", key, turnKey: key, active, details, toolCount, stepCount, hasError });
    details = [];
    toolCount = 0;
    stepCount = 0;
    hasError = false;
  };

  segment.rest.forEach((it, i) => {
    // Synthetic API errors, notices, interruptions, compactions and task notices never fold away;
    // flush pending details first so mid-turn insertions keep their chronological position.
    if (it.kind !== "assistant" || it.synthetic) {
      flush();
      rows.push(it);
      return;
    }
    const part = partitionAssistant(it, i, lastTool, i === finalAnswerIndex);
    if (part.detail) details.push(part.detail);
    toolCount += part.tools;
    stepCount += part.steps;
    hasError = hasError || part.hasError;
    if (part.visible) {
      flush();
      rows.push(part.visible);
    }
  });
  flush();
  return rows;
}

/**
 * Group a flat transcript into turns without changing item keys.
 * When `foldEnabled` is false (the default), returns the original items untouched.
 * When true, execution details collapse into `turn-fold` rows in chronological order; folds in the
 * newest turn stay expanded by default while `latestTurnActive` is true.
 */
export function buildTranscriptRows(items: Item[], latestTurnActive: boolean, foldEnabled = false): TranscriptRow[] {
  if (!foldEnabled || !items.length) return items;
  const segments: TurnSegment[] = [];
  for (const it of items) {
    const current = segments[segments.length - 1];
    if (isTurnStart(it, Boolean(current?.prompt))) {
      segments.push({ key: it.key, prompt: it, rest: [] });
    } else if (!current) {
      segments.push({ key: "prelude", prompt: null, rest: [it] });
    } else {
      current.rest.push(it);
    }
  }
  const rows: TranscriptRow[] = [];
  segments.forEach((seg, i) => {
    rows.push(...segmentRows(seg, i === segments.length - 1 && latestTurnActive));
  });
  return rows;
}
