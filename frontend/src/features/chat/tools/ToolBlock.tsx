import { CheckCircle2, ChevronRight, Circle, CircleDot, CircleSlash, Globe, LoaderCircle, StickyNote, TriangleAlert, Workflow } from "lucide-react";
import { memo, useEffect, useState, type ReactNode } from "react";
import { api, imageUrl } from "@/api/client";
import type { ToolBlock as ToolBlockType, ToolResult } from "@/api/types";
import { CodeBlock } from "@/components/CodeBlock";
import { DiffView, diffStats, patchHunks, type Hunk, type PatchChange } from "@/components/DiffView";
import { shortPath } from "@/lib/format";
import { useHarnessLabel } from "@/lib/harnesses";
import { useNotes } from "@/features/notes/store";
import { useSubagentLists } from "@/features/sessions/SessionSubagents";
import { Markdown } from "@/components/Markdown";
import { languageFor } from "@/lib/language";
import { toast, useUi } from "@/store/ui";
import { useSessionContext } from "../SessionContext";
import { ReadBody } from "./ReadPreview";
import { isSendFile, SentFiles } from "./SentFiles";
import { mcpParts, rieszTool, toolMeta } from "./toolMeta";

const OPEN_BY_DEFAULT = new Set(["Edit", "MultiEdit", "Write", "TodoWrite", "ExitPlanMode", "AskUserQuestion", "NotebookEdit", "ApplyPatch"]);
const str = (v: unknown): string => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v, null, 2));

function ResultImages({ result }: { result: ToolResult }) {
  const { sessionId } = useSessionContext();
  const openGallery = useUi((s) => s.openGallery);
  if (!result.images?.length) return null;
  return (
    <div className="rz-tool-images">
      {result.images.map((img, i) => (
        <button
          key={img.ref}
          type="button"
          className="rz-image-thumb"
          aria-label="查看大图"
          onClick={() => openGallery({ urls: result.images.map((m) => imageUrl(sessionId, m.ref)), index: i })}
        >
          <img src={imageUrl(sessionId, img.ref)} alt="" loading="lazy" />
        </button>
      ))}
    </div>
  );
}

function Output({ text, error, max = 360 }: { text: string; error?: boolean; max?: number }) {
  if (!text.trim()) return <div className="rz-tool-empty">（无输出）</div>;
  return <pre className={`rz-tool-output${error ? " error" : ""}`} style={{ maxHeight: max }}>{text}</pre>;
}

function Truncated({ result }: { result: ToolResult | null }) {
  return result?.truncated ? <div className="rz-tool-note">输出过长，已截断</div> : null;
}

function BashBody({ input, result }: { input: Record<string, unknown>; result: ToolResult | null }) {
  const s = result?.structured as { stdout?: string; stderr?: string; interrupted?: boolean } | undefined;
  const stdout = s?.stdout ?? result?.text ?? "";
  const stderr = s?.stderr ?? "";
  return (
    <>
      <div className="rz-tool-cmd">
        <span className="rz-prompt">$</span>
        <pre>{str(input.command)}</pre>
      </div>
      {result && (
        <>
          {(stdout || !stderr) && <Output text={stdout} error={result.isError && !stderr} />}
          {stderr && <Output text={stderr} error />}
          {s?.interrupted && <div className="rz-tool-note">已中断</div>}
          <ResultImages result={result} />
        </>
      )}
    </>
  );
}

function EditBody({ name, input, result }: { name: string; input: Record<string, unknown>; result: ToolResult | null }) {
  const patch = (result?.structured as { structuredPatch?: Hunk[] } | undefined)?.structuredPatch;
  if (result?.isError) return <Output text={result.text} error />;
  if (patch && patch.length) return <DiffView hunks={patch} maxHeight={420} />;
  if (name === "MultiEdit" && Array.isArray(input.edits)) {
    return (
      <>
        {(input.edits as { old_string?: string; new_string?: string }[]).map((e, i) => (
          <DiffView key={i} oldText={e.old_string ?? ""} newText={e.new_string ?? ""} maxHeight={300} />
        ))}
      </>
    );
  }
  return <DiffView oldText={str(input.old_string)} newText={str(input.new_string)} maxHeight={420} />;
}

const KIND_LABEL: Record<string, string> = { add: "新建", delete: "删除", update: "修改" };

/** Codex's file changes, or a patch text (DeepSeek Harness's apply_patch). */
export function PatchBody({ input, result, maxHeight = 420 }: { input: Record<string, unknown>; result?: ToolResult | null; maxHeight?: number }) {
  const { cwd } = useSessionContext();
  const changes = (input.changes as PatchChange[] | undefined) ?? [];
  if (result?.isError && result.text) return <Output text={result.text} error />;
  if (!changes.length) {
    const text = str(input.patch ?? input.input ?? "");
    return text ? <CodeBlock code={text} language="diff" maxHeight={maxHeight} wrap /> : <GenericBody input={input} result={result ?? null} />;
  }
  return (
    <>
      {changes.map((c, i) => {
        const kind = typeof c.kind === "string" ? c.kind : c.kind?.type ?? "update";
        const moved = typeof c.kind === "object" ? c.kind?.move_path : null;
        return (
          <div key={i}>
            <div className="rz-patch-file mono">
              <span className="kind">{KIND_LABEL[kind] ?? kind}</span>
              <span>{shortPath(c.path, cwd)}{moved ? ` → ${shortPath(moved, cwd)}` : ""}</span>
            </div>
            <DiffView hunks={patchHunks(c)} maxHeight={maxHeight} />
          </div>
        );
      })}
    </>
  );
}

function WriteBody({ input, result }: { input: Record<string, unknown>; result: ToolResult | null }) {
  if (result?.isError) return <Output text={result.text} error />;
  const path = str(input.file_path);
  return <CodeBlock code={str(input.content)} language={languageFor(path)} lineNumbers maxHeight={420} />;
}

function TodoBody({ input }: { input: Record<string, unknown> }) {
  const todos = (input.todos as { content?: string; status?: string; activeForm?: string }[] | undefined) ?? [];
  return (
    <ul className="rz-todos">
      {todos.map((t, i) => (
        <li key={i} className={t.status}>
          {t.status === "completed" ? <CheckCircle2 size={15} /> : t.status === "in_progress" ? <CircleDot size={15} /> : <Circle size={15} />}
          <span>{t.status === "in_progress" ? t.activeForm || t.content : t.content}</span>
        </li>
      ))}
    </ul>
  );
}

function AskBody({ input, result }: { input: Record<string, unknown>; result: ToolResult | null }) {
  const questions = (input.questions as { question: string; options?: { label: string }[] }[] | undefined) ?? [];
  const answers = ((result?.structured as { answers?: Record<string, string> } | undefined)?.answers) ?? {};
  return (
    <div className="rz-ask-summary">
      {questions.map((q, i) => (
        <div key={i}>
          <div className="q">{q.question}</div>
          <div className="a">{answers[q.question] ? `→ ${answers[q.question]}` : result ? result.text.slice(0, 300) : "等待回答…"}</div>
        </div>
      ))}
    </div>
  );
}

function TaskBody({ input, result }: { input: Record<string, unknown>; result: ToolResult | null }) {
  const [showPrompt, setShowPrompt] = useState(false);
  return (
    <>
      <button type="button" className="rz-linklike" onClick={() => setShowPrompt(!showPrompt)}>
        {showPrompt ? "收起任务说明" : "查看任务说明"}
      </button>
      {showPrompt && <div className="rz-tool-quote"><Markdown text={str(input.prompt)} sans /></div>}
      {result && (result.isError ? <Output text={result.text} error /> : <div className="rz-tool-md"><Markdown text={result.text} sans /></div>)}
    </>
  );
}

function GenericBody({ input, result, markdown }: { input: Record<string, unknown>; result: ToolResult | null; markdown?: boolean }) {
  const hasInput = Object.keys(input ?? {}).length > 0;
  return (
    <>
      {hasInput && <CodeBlock code={JSON.stringify(input, null, 2)} language="json" maxHeight={240} wrap />}
      {result && (
        <>
          {markdown && !result.isError ? (
            <div className="rz-tool-md"><Markdown text={result.text} sans /></div>
          ) : (
            (result.text || !result.images?.length) && <Output text={result.text} error={result.isError} />
          )}
          <ResultImages result={result} />
        </>
      )}
    </>
  );
}

function body(tool: ToolBlockType): ReactNode {
  const { name, input, result } = tool;
  switch (name) {
    case "Bash":
      return <BashBody input={input} result={result} />;
    case "Edit":
    case "MultiEdit":
      return <EditBody name={name} input={input} result={result} />;
    case "Write":
      return <WriteBody input={input} result={result} />;
    case "ApplyPatch":
      return <PatchBody input={input} result={result} />;
    case "TodoWrite":
      return <TodoBody input={input} />;
    case "AskUserQuestion":
      return <AskBody input={input} result={result} />;
    case "ExitPlanMode":
      return <div className="rz-tool-md"><Markdown text={str(input.plan)} sans /></div>;
    case "Task":
    case "Agent":
      return <TaskBody input={input} result={result} />;
    case "Read":
      return <ReadBody toolId={tool.id} input={input} result={result} />;
    case "Grep":
    case "Glob":
    case "WebSearch":
      return result ? <><Output text={result.text} error={result.isError} /><ResultImages result={result} /></> : null;
    case "WebFetch":
      return <GenericBody input={{ prompt: input.prompt }} result={result} markdown />;
    default:
      return <GenericBody input={input} result={result} />;
  }
}

function headExtra(tool: ToolBlockType): ReactNode {
  const { name, input, result } = tool;
  if ((name === "Edit" || name === "MultiEdit" || name === "Write") && !result?.isError) {
    const patch = (result?.structured as { structuredPatch?: Hunk[] } | undefined)?.structuredPatch;
    let stats: { add: number; del: number };
    if (name === "Write" && !(patch && patch.length)) stats = { add: str(input.content).split("\n").length, del: 0 };
    else stats = diffStats(patch, name === "Edit" ? str(input.old_string) : undefined, name === "Edit" ? str(input.new_string) : undefined);
    if (!stats.add && !stats.del) return null;
    return (
      <span className="rz-tool-stats">
        {stats.add > 0 && <span className="add">+{stats.add}</span>}
        {stats.del > 0 && <span className="del">−{stats.del}</span>}
      </span>
    );
  }
  if (name === "ApplyPatch" && !result?.isError) {
    const changes = (input.changes as PatchChange[] | undefined) ?? [];
    const stats = changes.reduce((acc, c) => {
      const s = diffStats(patchHunks(c));
      return { add: acc.add + s.add, del: acc.del + s.del };
    }, { add: 0, del: 0 });
    if (!stats.add && !stats.del) return null;
    return (
      <span className="rz-tool-stats">
        {stats.add > 0 && <span className="add">+{stats.add}</span>}
        {stats.del > 0 && <span className="del">−{stats.del}</span>}
      </span>
    );
  }
  if (name === "TodoWrite") {
    const todos = (input.todos as { status?: string }[] | undefined) ?? [];
    const done = todos.filter((t) => t.status === "completed").length;
    return <span className="rz-tool-stats">{done}/{todos.length}</span>;
  }
  return null;
}

/** Under a subagent's card: its progress while it runs, its conversation, and stop / background controls. */
function SubagentBar({ tool }: { tool: ToolBlockType }) {
  const { sessionId, cwd, projectId, tasks, hosted } = useSessionContext();
  const openSubagent = useUi((s) => s.openSubagent);
  const childId = tool.name === "subAgentActivity" ? str(tool.input?.agentThreadId) : undefined;
  const viewing = useUi((s) => s.subagent?.agentId);
  const child = useSubagentLists((s) => childId ? s.lists[sessionId]?.find((a) => a.agentId === childId) : undefined);
  const load = useSubagentLists((s) => s.load);
  useEffect(() => {
    if (childId && !child && !viewing && childId !== sessionId) void load(sessionId);
  }, [childId, child, sessionId, load, viewing]);
  const task = tasks.find((t) => t.toolUseId === tool.id);
  const [confirmStop, setConfirmStop] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!confirmStop) return;
    const timer = window.setTimeout(() => setConfirmStop(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmStop]);

  const run = async (call: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await call();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
      setConfirmStop(false);
    }
  };
  const stop = () => {
    if (!task) return;
    if (!confirmStop) {
      setConfirmStop(true);
      return;
    }
    void run(() => api(`sessions/${sessionId}/tasks/${encodeURIComponent(task.id)}/stop`, { body: {} }));
  };
  const toBackground = () => void run(() => api(`sessions/${sessionId}/background`, { body: { toolUseId: tool.id } }));

  // Codex also reports interactions with a parent or peer. Only link verified children.
  if (tool.name === "subAgentActivity" && (!child || childId === viewing)) return null;
  const p = task?.progress;
  const progress = task
    ? [task.background ? "后台运行中" : "运行中",
      p?.toolUses != null ? `${p.toolUses} 次工具调用` : null,
      p?.tokens != null ? `${Math.round(p.tokens / 1000)}k tokens` : null,
      p?.lastTool || null].filter(Boolean).join(" · ")
    : null;
  return (
    <div className="rz-subagent-bar">
      {progress && <span className="rz-subagent-progress clamp-1">{progress}</span>}
      <span className="rz-spacer" />
      <button type="button" className="rz-subagent-btn"
        onClick={() => openSubagent({ sessionId, agentId: childId, toolUseId: child?.toolUseId ?? tool.id,
          title: child?.description || str(tool.input?.description), cwd, projectId })}>
        查看过程
      </button>
      {task && hosted && !task.background && (
        <button type="button" className="rz-subagent-btn" disabled={busy} onClick={toBackground}>转到后台</button>
      )}
      {task && hosted && (
        <button type="button" className={`rz-subagent-btn danger${confirmStop ? " confirm" : ""}`} disabled={busy} onClick={stop}>
          {confirmStop ? "确认停止" : "停止"}
        </button>
      )}
    </div>
  );
}


/** Under a browser_task / subagent_start / subagent_send call: a link to the session that did the work. */
function ChildSessionLink({ tool }: { tool: ToolBlockType }) {
  const { sessionId } = useSessionContext();
  const kind = rieszTool(tool.name);
  const list = useSubagentLists((s) => s.lists[sessionId]);
  const load = useSubagentLists((s) => s.load);
  const navigate = useUi((s) => s.navigate);
  const done = Boolean(tool.result);
  useEffect(() => {
    if (sessionId) void load(sessionId).catch(() => undefined);
  }, [sessionId, load, done]);
  const input = (tool.input ?? {}) as Record<string, unknown>;
  const task = String(input.task ?? "");
  const wanted = kind === "browser_task" ? `浏览器任务：${task}`.slice(0, 200) : task.slice(0, 200);
  const agentId = String(input.agent_id ?? "");
  const found = [...(list ?? [])].reverse().find((a) => a.sessionId &&
    (kind === "subagent_send" ? agentId && a.sessionId.startsWith(agentId) : a.description === wanted));
  const harnessName = useHarnessLabel(found?.harness);
  if (!found?.sessionId) return null;
  const target = found.sessionId;
  return (
    <button type="button" className="rz-child-link" onClick={() => navigate({ view: "session", sessionId: target })}>
      {found.via === "browser" ? <Globe size={13} /> : <Workflow size={13} />}
      <span>打开{found.via === "browser" ? "浏览器任务" : "子代理"}会话</span>
      {found.via === "riesz" && found.harness && <span className={`rz-tag harness-${found.harness} rz-subagent-tag`}>{harnessName}</span>}
      <ChevronRight size={13} />
    </button>
  );
}

/** Under a note_write call: jump straight to the floating sticky-notes window. */
function NoteShortcut({ tool }: { tool: ToolBlockType }) {
  const openNote = useNotes((s) => s.openNote);
  const input = (tool.input ?? {}) as Record<string, unknown>;
  const title = String(input.title ?? "").trim();
  const explicitId = typeof input.id === "string" ? input.id.trim() : "";
  const resultMatch = tool.result?.text?.match(/便签\s+([0-9a-f]{8})\b/i);
  const noteId = explicitId || resultMatch?.[1] || null;
  if (tool.result?.isError) return null;
  return (
    <button type="button" className="rz-child-link" onClick={() => openNote(noteId)}>
      <StickyNote size={13} />
      <span>在便签窗口查看{title ? `「${title}」` : ""}</span>
      <ChevronRight size={13} />
    </button>
  );
}

interface ToolHeadProps {
  name: string;
  input: Record<string, unknown>;
  state: "running" | "terminated" | "error" | "done";
  /** Shown while the call's arguments are still arriving and say nothing yet. */
  fallbackSummary?: string;
  right?: ReactNode;
  /** Absent: the card cannot be opened (a call still being written). */
  onToggle?: () => void;
}

/** The one-line head of a tool card, the same for a call still being written and a finished one. */
export function ToolHead({ name, input, state, fallbackSummary, right, onToggle }: ToolHeadProps) {
  const { cwd } = useSessionContext();
  const meta = toolMeta(name, input, cwd);
  const Icon = meta.icon;
  const mcp = mcpParts(name);
  const inner = (
    <>
      <span className="rz-tool-icon">
        {state === "running" ? <LoaderCircle size={15} className="spin" /> : state === "terminated" ? <CircleSlash size={15} />
          : state === "error" ? <TriangleAlert size={15} /> : <Icon size={15} />}
      </span>
      <span className="rz-tool-label">{meta.label}</span>
      {mcp && !rieszTool(name) && <span className="rz-tool-server">{mcp.server}</span>}
      <span className="rz-tool-summary mono">{meta.summary || fallbackSummary}</span>
      {right}
      {onToggle && <ChevronRight size={14} className="rz-chevron" />}
    </>
  );
  return onToggle
    ? <button type="button" className="rz-tool-head" onClick={onToggle}>{inner}</button>
    : <div className="rz-tool-head static">{inner}</div>;
}

function ToolBlockImpl({ tool }: { tool: ToolBlockType }) {
  const { pendingTools, settledTools } = useSessionContext();
  const [open, setOpen] = useState(OPEN_BY_DEFAULT.has(tool.name));
  const pending = !tool.result && pendingTools.has(tool.id);
  const terminated = !tool.result && !pending && !settledTools?.has(tool.id);
  const error = tool.result?.isError;
  return (
    <div className={`rz-tool${error ? " error" : ""}${pending ? " pending" : ""}${terminated ? " terminated" : ""}${open ? " open" : ""}`}>
      <ToolHead
        name={tool.name}
        input={tool.input ?? {}}
        state={pending ? "running" : terminated ? "terminated" : error ? "error" : "done"}
        right={terminated ? <span className="rz-tool-terminated">已终止</span> : headExtra(tool)}
        onToggle={() => setOpen(!open)}
      />
      {(tool.name === "Agent" || tool.name === "Task" || tool.name === "subAgentActivity") && <SubagentBar tool={tool} />}
      {isSendFile(tool.name) && <SentFiles tool={tool} />}
      {rieszTool(tool.name) === "note_write" && <NoteShortcut tool={tool} />}
      {(rieszTool(tool.name) === "browser_task" || rieszTool(tool.name)?.startsWith("subagent_")) && <ChildSessionLink tool={tool} />}
      {open && (
        <div className="rz-tool-body">
          {body(tool)}
          <Truncated result={tool.result} />
        </div>
      )}
      {!open && error && tool.result && <div className="rz-tool-error-line">{tool.result.text.split("\n")[0].slice(0, 200)}</div>}
    </div>
  );
}

export const ToolBlock = memo(ToolBlockImpl);
