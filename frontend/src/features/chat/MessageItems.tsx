/** Renderers for each transcript item kind. */
import { Brain, ChevronRight, CircleSlash, Command, Copy, Radio, ScrollText, SquareTerminal, Users } from "lucide-react";
import { createContext, memo, useContext, useState } from "react";
import { imageUrl } from "@/api/client";
import type { AssistantBlock, AssistantItem, BashItem, CommandItem, CompactItem, Item, NoticeItem, OutputItem, TaskItem, UserItem } from "@/api/types";
import { Collapsible } from "@/components/Collapsible";
import { Markdown } from "@/components/Markdown";
import { copyText } from "@/lib/clipboard";
import { clockTime, duration, modelLabel } from "@/lib/format";
import { toast, useUi } from "@/store/ui";
import { useSessionContext } from "./SessionContext";
import { messageFold } from "./messageFold";
import { ToolBlock } from "./tools/ToolBlock";

const MENTION_RE = /(^|\s)(@[^\s]+)/g;

/** How an `@path` mention is shown: its last named part (`@frontend/src/` → src). */
function mentionName(mention: string): string {
  const parts = mention.slice(1).split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : mention;
}

function UserText({ text }: { text: string }) {
  const parts: (string | { mention: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION_RE)) {
    const start = (m.index ?? 0) + m[1].length;
    if (start > last) parts.push(text.slice(last, start));
    parts.push({ mention: m[2] });
    last = start + m[2].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <div className="rz-user-text">
      {parts.map((p, i) => (typeof p === "string" ? p : <span key={i} className="rz-mention" title={p.mention}>{mentionName(p.mention)}</span>))}
    </div>
  );
}

const UserBubble = memo(function UserBubble({ item, inFold }: { item: UserItem; inFold?: boolean }) {
  const { sessionId } = useSessionContext();
  const [expanded, setExpanded] = useState(false);
  const openGallery = useUi((s) => s.openGallery);
  const long = !inFold && item.text.length > 1600;
  const text = long && !expanded ? `${item.text.slice(0, 1600)}…` : item.text;
  const system = inFold || item.origin === "system";
  if (item.origin === "peer" && !inFold) {
    return (
      <div className="rz-peer">
        <div className="rz-peer-head"><Users size={13} /> 来自会话 {item.peerName || "其他会话"}</div>
        <Markdown text={item.text} sans />
      </div>
    );
  }
  return (
    <div className={inFold ? undefined : system ? "rz-peer rz-system-message" : "rz-user"}>
      {system && !inFold && <div className="rz-peer-head"><Radio size={13} /> 系统消息</div>}
      <div className={system ? undefined : "rz-user-bubble"}>
        {item.images.length > 0 && (
          <div className="rz-user-images">
            {item.images.map((img, i) => (
              <button
                key={img.ref}
                type="button"
                className="rz-image-thumb"
                aria-label="查看大图"
                onClick={() => openGallery({ urls: item.images.map((m) => imageUrl(sessionId, m.ref)), index: i })}
              >
                <img src={imageUrl(sessionId, img.ref)} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}
        {item.origin === "peer" ? (
          <Markdown text={item.text} sans />
        ) : system ? (
          <div className="rz-user-text">{item.text}</div>
        ) : text && <UserText text={text} />}
        {!system && long && (
          <button type="button" className="rz-linklike" onClick={() => setExpanded(!expanded)}>
            {expanded ? "收起" : "展开全部"}
          </button>
        )}
      </div>
      <div className="rz-user-meta">
        {item.queued && <span className="rz-tag">运行中插入</span>}
        {!inFold && <span>{clockTime(item.ts)}</span>}
        <button type="button" aria-label="复制" onClick={async () => (await copyText(item.text)) && toast("已复制", "success")}>
          <Copy size={12} />
        </button>
      </div>
    </div>
  );
});

function ThinkingBlock({ block }: { block: Extract<AssistantBlock, { type: "thinking" }> }) {
  const label = block.durationMs && block.durationMs >= 1000 ? `已思考 ${duration(block.durationMs)}` : "已思考";
  if (block.redacted || !block.text.trim()) {
    return <div className="rz-thinking muted"><Brain size={14} /> {label}</div>;
  }
  return (
    <Collapsible className="rz-thinking" summary={<><Brain size={14} /> {label}</>}>
      <div className="rz-thinking-body"><Markdown text={block.text} sans /></div>
    </Collapsible>
  );
}

const AssistantMessage = memo(function AssistantMessage({ item }: { item: AssistantItem }) {
  if (item.synthetic) {
    const text = item.blocks.map((b) => (b.type === "text" ? b.text : "")).join("\n");
    if (!text.trim()) return null;
    return <div className={`rz-synthetic${item.isError ? " error" : ""}`}><Markdown text={text} sans /></div>;
  }
  return (
    <div className="rz-assistant">
      {item.modelNote && <div className="rz-model-note">{modelLabel(item.modelNote)}</div>}
      {item.blocks.map((block, i) => {
        if (block.type === "text") return <Markdown key={i} text={block.text} />;
        if (block.type === "thinking") return <ThinkingBlock key={i} block={block} />;
        return <ToolBlock key={block.id ?? i} tool={block} />;
      })}
    </div>
  );
});

function CommandLine({ item }: { item: CommandItem }) {
  return (
    <div className="rz-command">
      <Command size={13} />
      <span className="mono">{item.name}{item.args ? ` ${item.args}` : ""}</span>
    </div>
  );
}

function OutputBlock({ item }: { item: OutputItem }) {
  if (!item.text.trim()) return null;
  const looksMarkdown = /(^|\n)(#{1,4} |\|.*\||[-*] )/.test(item.text);
  return (
    <div className={`rz-output${item.isError ? " error" : ""}`}>
      {looksMarkdown ? <Markdown text={item.text} sans /> : <pre>{stripAnsi(item.text)}</pre>}
    </div>
  );
}

function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
}

function BashBlock({ item }: { item: BashItem }) {
  return (
    <div className="rz-bashmode">
      <div className="rz-bashmode-cmd"><SquareTerminal size={13} /> <span className="mono">! {item.command}</span></div>
      {(item.stdout || item.stderr) && <pre className={item.stderr && !item.stdout ? "error" : ""}>{stripAnsi(item.stdout || item.stderr)}</pre>}
    </div>
  );
}

function NoticeLine({ item }: { item: NoticeItem }) {
  if (item.subtype === "system") {
    return (
      <div className="rz-peer rz-system-message">
        <div className="rz-peer-head"><Radio size={13} /> 系统通知 <span>{clockTime(item.ts)}</span></div>
        <div className={`rz-user-text level-${item.level}`}>{item.text}</div>
      </div>
    );
  }
  return <div className={`rz-notice level-${item.level}`}>{item.text}</div>;
}

function CompactDivider({ item }: { item: CompactItem }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rz-compact">
      <button type="button" onClick={() => item.summary && setOpen(!open)} disabled={!item.summary}>
        <ScrollText size={13} />
        <span>{item.summary ? "上下文摘要" : "对话已压缩"}</span>
        {item.preTokens ? <span className="dim">· 压缩前 {Math.round(item.preTokens / 1000)}k tokens</span> : null}
        {item.summary && <ChevronRight size={13} className={open ? "rot" : ""} />}
      </button>
      {open && item.summary && <div className="rz-compact-body"><Markdown text={item.summary} sans /></div>}
    </div>
  );
}

const TASK_STATUS: Record<string, string> = { completed: "已完成", failed: "失败", killed: "已停止", stopped: "已停止", running: "运行中" };

function TaskNotice({ item }: { item: TaskItem }) {
  return (
    <div className={`rz-task status-${item.status}`}>
      <Radio size={13} />
      <span>{item.text || item.summary || `后台任务${TASK_STATUS[item.status] ?? ""}`}</span>
    </div>
  );
}

// Keep disclosure choices above virtualized rows, scoped to the open conversation.
export const MessageFoldContext = createContext<{
  opened: Set<string>;
  toggle: (key: string, open: boolean) => void;
} | null>(null);

export const ItemView = memo(function ItemView({ item }: { item: Item }) {
  const folds = useContext(MessageFoldContext);
  const fold = messageFold(item);
  if (fold) {
    return (
      <Collapsible
        className={`rz-tool rz-system-message rz-message-fold${fold.warning ? " error" : ""}`}
        defaultOpen={folds?.opened.has(item.key)}
        onOpenChange={(open) => folds?.toggle(item.key, open)}
        summary={<>
          <span className="rz-tool-icon"><Radio size={14} /></span>
          <span className="rz-tool-label">{fold.label}</span>
          <span className="rz-tool-summary">{fold.preview}</span>
          <span className="rz-tool-stats">{clockTime(item.ts)}</span>
        </>}
      >
        {() => {
          if (item.kind === "user") return <UserBubble item={item} inFold />;
          if (item.kind === "notice") return <div className={`rz-user-text level-${item.level}`}>{item.text}</div>;
          return renderItem(item);
        }}
      </Collapsible>
    );
  }
  return renderItem(item);
});

function renderItem(item: Item) {
  switch (item.kind) {
    case "user":
      return <UserBubble item={item} />;
    case "assistant":
      return <AssistantMessage item={item} />;
    case "command":
      return <CommandLine item={item} />;
    case "output":
      return <OutputBlock item={item} />;
    case "bash":
      return <BashBlock item={item} />;
    case "notice":
      return <NoticeLine item={item} />;
    case "compact":
      return <CompactDivider item={item} />;
    case "interrupted":
      return <div className="rz-interrupted"><CircleSlash size={13} /> 已中断</div>;
    case "task":
      return <TaskNotice item={item} />;
    default:
      return null;
  }
}

export function modelBadge(model: string | null | undefined): string {
  return modelLabel(model);
}
