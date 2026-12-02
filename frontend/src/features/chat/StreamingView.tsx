/** Live rendering of the message currently being generated, plus the activity line and idle background-task card. */
import { Brain, ChevronDown, ChevronRight, LoaderCircle } from "lucide-react";
import { memo, useEffect, useState } from "react";
import type { TaskInfo } from "@/api/types";
import { Markdown } from "@/components/Markdown";
import { Mascot } from "@/components/Mascot";
import { duration } from "@/lib/format";
import type { StreamOverlay } from "@/store/sessions";
import { toolMeta } from "./tools/toolMeta";

const VERBS = ["思索中", "推敲中", "琢磨中", "斟酌中", "构思中", "整理思路", "翻阅资料", "演算中", "落笔中", "打磨中"];

function useTicker(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [active]);
  return now;
}

export const StreamingView = memo(function StreamingView({ stream }: { stream: StreamOverlay | null }) {
  if (!stream || stream.blocks.length === 0) return null;
  return (
    <div className="rz-assistant rz-streaming">
      {stream.blocks.map((b) => {
        if (b.type === "text") return <Markdown key={b.index} text={b.text} className={b.done ? "" : "rz-caret-host"} />;
        if (b.type === "thinking") {
          return (
            <div key={b.index} className="rz-thinking muted live">
              <Brain size={14} /> 思考中…
              {b.text && <div className="rz-thinking-live">{b.text.slice(-400)}</div>}
            </div>
          );
        }
        if (b.type === "tool_use" || b.type === "server_tool_use") {
          let input: Record<string, unknown> = {};
          try {
            input = JSON.parse(b.text || "{}");
          } catch {
            /* still streaming */
          }
          const meta = toolMeta(b.name ?? "tool", input);
          const Icon = meta.icon;
          return (
            <div key={b.index} className="rz-tool pending">
              <div className="rz-tool-head static">
                <span className="rz-tool-icon"><Icon size={15} /></span>
                <span className="rz-tool-label">{meta.label}</span>
                <span className="rz-tool-summary mono">{meta.summary || (b.text ? `${b.text.length} 字符…` : "")}</span>
                <LoaderCircle size={14} className="spin" />
              </div>
            </div>
          );
        }
        return null;
      })}
    </div>
  );
});

interface ActivityProps {
  busy: boolean;
  since: number | null;
  status?: string | null;
  /** Waiting for the user to answer a prompt. */
  waiting: boolean;
  /** Overrides the wording, e.g. while a command runs. */
  label?: string | null;
  /** Whether Esc can interrupt (only for sessions hosted here). */
  interruptible?: boolean;
  /** Show a concise badge indicating new user messages will queue behind the current turn. */
  willQueue?: boolean;
  compact?: boolean;
}

export function ActivityLine({ busy, since, status, waiting, label: override, interruptible = true, willQueue = false, compact }: ActivityProps) {
  const now = useTicker(busy);
  const [verb] = useState(() => VERBS[Math.floor(Math.random() * VERBS.length)]);
  if (!busy) return null;
  const elapsed = since ? duration(Math.max(0, now - since)) : "";
  const label = waiting ? "等待你的确认" : status === "compacting" ? "正在压缩上下文" : override ?? verb;
  return (
    <div className="rz-activity">
      {compact ? <LoaderCircle size={14} className="spin" /> : <Mascot pose="working" size={50} className="rz-activity-mascot" />}
      <span className="rz-activity-verb" title={label}>{label}…</span>
      {elapsed && <span className="dim rz-activity-elapsed">{elapsed}</span>}
      {!waiting && willQueue && <span className="rz-activity-queue-badge">新消息将排队</span>}
      {!waiting && interruptible && <span className="dim rz-activity-hint"><kbd>Esc</kbd> 中断</span>}
    </div>
  );
}

/** Shown when the main session is idle (new messages execute immediately) while background tasks run concurrently. */
export function BackgroundTasksCard({ tasks }: { tasks: TaskInfo[] }) {
  const [open, setOpen] = useState(false);
  const active = tasks.length > 0;
  const now = useTicker(active);
  if (!active) return null;
  const earliest = Math.min(...tasks.map((t) => t.startedAt)) * 1000;
  const elapsed = earliest > 0 ? duration(Math.max(0, now - earliest)) : "";
  const firstDesc = (tasks[0].description || tasks[0].type).replace(/\s+/g, " ").trim();
  const expandable = tasks.length > 1;
  const summaryTitle = tasks.map((t) => (t.description || t.type).replace(/\s+/g, " ").trim()).join("\n");
  return (
    <div className="rz-bg-card">
      <div
        className={`rz-bg-card-head${expandable ? " clickable" : ""}`}
        onClick={expandable ? () => setOpen((v) => !v) : undefined}
        role={expandable ? "button" : undefined}
        tabIndex={expandable ? 0 : undefined}
        onKeyDown={expandable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen((v) => !v); } } : undefined}
        title={summaryTitle}
      >
        <span className="rz-bg-dot" aria-hidden="true" />
        <span className="rz-bg-badge">主会话空闲 · 可直接发送</span>
        <span className="rz-bg-summary">
          后台任务{tasks.length > 1 ? `（${tasks.length} 个）` : ""}：{firstDesc}
        </span>
        {elapsed && <span className="dim rz-bg-elapsed">{elapsed}</span>}
        {expandable && (open ? <ChevronDown size={14} className="rz-bg-chev" /> : <ChevronRight size={14} className="rz-bg-chev" />)}
      </div>
      {open && expandable && (
        <ul className="rz-bg-list">
          {tasks.map((t) => (
            <li key={t.id}>
              <span className="clamp-1">{(t.description || t.type).replace(/\s+/g, " ").trim()}</span>
              {t.startedAt > 0 && <span className="dim">{duration(Math.max(0, now - t.startedAt * 1000))}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
