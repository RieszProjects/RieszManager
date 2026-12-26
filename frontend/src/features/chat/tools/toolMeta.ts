/** Display metadata for tool calls: icon, label and a one-line argument summary. */
import {
  Bot, BookOpen, CircleHelp, ClipboardList, FilePen, FilePlus2, FileSearch, FileText, Globe, Hammer,
  ListChecks, type LucideIcon, Map as MapIcon, MonitorSmartphone, Plug, Search, Sparkles, SquareTerminal, StickyNote, Timer, Wrench,
} from "lucide-react";
import { shortPath } from "@/lib/format";

export interface ToolMeta {
  icon: LucideIcon;
  label: string;
  summary: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v));

function firstLine(s: string, max = 140): string {
  const line = s.split("\n")[0];
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

export function mcpParts(name: string): { server: string; tool: string } | null {
  if (!name.startsWith("mcp__")) return null;
  const rest = name.slice(5);
  const idx = rest.lastIndexOf("__");
  if (idx < 0) return { server: rest, tool: rest };
  return { server: rest.slice(0, idx).replace(/_/g, " "), tool: rest.slice(idx + 2) };
}

/** Riesz Manager's own tools (runner/riesz_runner/tools.py), the same under every harness. */
const RIESZ_LABELS: Record<string, string> = {
  subagent_start: "子代理", subagent_send: "发给子代理", model_list: "查看模型", browser_task: "浏览器任务", send_file: "发送文件",
  note_write: "写便签", note_list: "查看便签", note_delete: "删除便签",
  task_status_set: "任务状态", task_status_get: "查看任务状态",
  task_checklist_list: "查看验收清单", task_checklist_add: "添加验收项", task_checklist_update: "修改验收项", task_checklist_remove: "删除验收项",
  schedule_add: "定时唤醒", schedule_list: "查看定时", schedule_change: "修改定时",
  session_list: "查看会话", session_new: "新建会话", session_send: "发给会话", session_reply: "查看会话回复",
  node_info: "本地电脑", node_exec: "在本地电脑运行", node_push: "传到本地电脑", node_pull: "从本地电脑取回",
};

/** The Riesz tool a call is, under any harness's naming (mcp__riesz__x, "Run mcp_riesz_x", "x(...)"). */
export function rieszTool(name: string): string | null {
  const n = name.replace(/^Run /, "");
  const m = /^mcp_+riesz_+([a-z_]+)$/i.exec(n) ?? /^([a-z_]+)\b/.exec(n);
  return m && RIESZ_LABELS[m[1]] ? m[1] : null;
}

/** What a Riesz tool call is about, in one line. */
function rieszSummary(tool: string, input: Record<string, unknown>): string {
  if (tool.startsWith("note_")) return firstLine(str(input.title ?? input.content ?? input.id ?? ""));
  if (tool === "task_status_set") return firstLine(str(input.reason ?? input.status));
  if (tool.startsWith("task_checklist_")) return firstLine(str(input.title ?? input.id ?? ""));
  if (tool === "send_file") return shortPath(str(input.path ?? input.file_path ?? ""));
  return firstLine(str(input.description ?? input.prompt ?? input.message ?? input.text ?? input.command ?? input.title ?? ""));
}

export function toolMeta(name: string, input: Record<string, unknown>, cwd?: string | null): ToolMeta {
  const path = (key = "file_path") => shortPath(str(input[key]), cwd);
  const riesz = rieszTool(name);
  if (riesz) {
    const icon = riesz.startsWith("note_") ? StickyNote : riesz.startsWith("task_") ? ListChecks
      : riesz.startsWith("schedule_") ? Timer : riesz.startsWith("subagent_") || riesz.startsWith("session_") ? Bot : Plug;
    return { icon, label: RIESZ_LABELS[riesz], summary: rieszSummary(riesz, input) };
  }
  switch (name) {
    case "Bash":
      return { icon: SquareTerminal, label: "命令", summary: firstLine(str(input.command)) };
    case "BashOutput":
    case "TaskOutput":
      return { icon: SquareTerminal, label: "读取输出", summary: str(input.bash_id ?? input.task_id) };
    case "KillShell":
    case "TaskStop":
      return { icon: SquareTerminal, label: "停止任务", summary: str(input.shell_id ?? input.task_id) };
    case "Read":
      return { icon: FileText, label: "读取", summary: shortPath(str(input.file_path ?? input.path ?? input.Path ?? input.filePath), cwd) };
    case "Write":
      return { icon: FilePlus2, label: "写入", summary: path() };
    case "Edit":
    case "MultiEdit":
      return { icon: FilePen, label: "编辑", summary: path() };
    case "ApplyPatch": {
      const changes = (input.changes as { path?: string }[] | undefined) ?? [];
      const first = changes[0]?.path ? shortPath(changes[0].path, cwd) : "";
      return { icon: FilePen, label: "修改文件", summary: changes.length > 1 ? `${first} 等 ${changes.length} 个文件` : first };
    }
    case "NotebookEdit":
      return { icon: FilePen, label: "编辑笔记本", summary: path("notebook_path") };
    case "Grep":
      return { icon: Search, label: "搜索", summary: `${str(input.pattern)}${input.path ? `  · ${shortPath(str(input.path), cwd)}` : ""}` };
    case "Glob":
      return { icon: FileSearch, label: "查找文件", summary: str(input.pattern) };
    case "TodoWrite":
      return { icon: ListChecks, label: "任务清单", summary: "" };
    case "subAgentActivity": {
      const label = input.kind === "started" ? "启动子代理" : input.kind === "completed" ? "子代理完成"
        : input.kind === "interacted" ? "子代理交互" : "子代理动态";
      const path = str(input.agentPath).replace(/^\/root\//, "") || str(input.agentThreadId);
      return { icon: Bot, label, summary: [path, str(input.model)].filter(Boolean).join(" · ") };
    }
    case "Task":
    case "Agent":
      return { icon: Bot, label: "子代理", summary: str(input.description) };
    case "WebFetch":
      return { icon: Globe, label: "抓取网页", summary: str(input.url) };
    case "WebSearch":
      return { icon: Search, label: "网页搜索", summary: str(input.query) };
    case "AskUserQuestion":
      return { icon: CircleHelp, label: "提问", summary: firstLine(str((input.questions as { question?: string }[] | undefined)?.[0]?.question)) };
    case "ExitPlanMode":
      return { icon: MapIcon, label: "计划", summary: "" };
    case "EnterPlanMode":
      return { icon: MapIcon, label: "进入计划模式", summary: "" };
    case "Skill":
      return { icon: Sparkles, label: "技能", summary: str(input.skill ?? input.command) };
    case "ToolSearch":
      return { icon: Wrench, label: "加载工具", summary: str(input.query) };
    case "ScheduleWakeup":
    case "CronCreate":
      return { icon: Timer, label: "定时", summary: str(input.reason ?? input.schedule) };
    case "sleep":
    case "Sleep": {
      const ms = Number(input.durationMs);
      return { icon: Timer, label: "等待", summary: Number.isFinite(ms) ? `${Math.round(ms / 1000)} 秒` : "" };
    }
    case "Monitor":
      return { icon: Timer, label: "监视", summary: str(input.description ?? input.command) };
    case "SendMessage":
      return { icon: Bot, label: "发送消息", summary: str(input.to) };
    case "ListAgents":
      return { icon: Bot, label: "列出会话", summary: "" };
    case "Workflow":
      return { icon: ClipboardList, label: "工作流", summary: str((input as { meta?: { name?: string } }).meta?.name ?? input.name) };
    case "Artifact":
      return { icon: BookOpen, label: "发布页面", summary: str(input.file_path ?? input.action) };
    default: {
      const mcp = mcpParts(name);
      if (mcp) {
        const icon = mcp.server.includes("chrome") ? MonitorSmartphone : Plug;
        const action = str(input.action);
        return { icon, label: mcp.tool, summary: action || firstLine(str(input.url ?? input.query ?? input.text ?? "")) };
      }
      return { icon: Hammer, label: name, summary: firstLine(str(Object.values(input)[0] ?? "")) };
    }
  }
}
