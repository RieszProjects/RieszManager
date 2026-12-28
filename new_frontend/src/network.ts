import { api } from "@/api/client";
import type { Item } from "@/api/types";
import { useAuth } from "@/store/auth";
import type { Person } from "./feed";

export async function campus<T>(path: "profile" | "ask", body?: unknown, signal?: AbortSignal): Promise<T> {
  const csrf = document.cookie.match(/(?:^|;\s*)riesz_csrf=([^;]+)/)?.[1] ?? "";
  const response = await fetch("/campus/" + path, {
    method: body ? "POST" : "GET",
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(26000)]) : AbortSignal.timeout(26000),
    headers: body ? { "Content-Type": "application/json", "X-CSRFToken": csrf } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) useAuth.getState().markLoggedOut();
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "事务所连接中断，请重试");
  return data;
}
export const questions = { doing: "你在做什么？", progress: "进展怎么样？", help: "需要我帮忙吗？" };
export const activity = (p: Person) => (p.waiting ? "等待确认" : p.busy ? "工作中" : "休息中");
function excerpt(text: string) {
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, "[代码]")
    .replace(/(?:https?:\/\/|\/|[A-Z]:\\)\S+/gi, "[地址]")
    .replace(/\S+@\S+|[A-Za-z0-9_=-]{20,}/g, "[隐去]")
    .replace(/(?:密钥|口令|密码|secret|token|password|api.?key|authorization).*$/gim, "[隐去]")
    .slice(0, 430);
}
export async function ask(p: Person, name: string, question: keyof typeof questions, signal: AbortSignal) {
  const path =
    "sessions/" +
    encodeURIComponent(p.sessionId) +
    (p.agentId ? "/subagents/" + encodeURIComponent(p.agentId) : "") +
    "/items";
  const page = await api<{ items: Item[] }>(path, { query: { limit: 14 }, signal });
  // Exclude tool inputs/results, hidden reasoning, and the user's raw messages.
  const lines = page.items
    .flatMap((i) =>
      i.kind === "assistant" ? i.blocks.flatMap((b) => (b.type === "text" ? [excerpt(b.text)] : [])) : [],
    )
    .slice(-3);
  const context = [activity(p), "任务 " + excerpt(p.title), ...lines].join("\n");
  return campus<{ reply: string }>("ask", { name: excerpt(name).slice(0, 60), question, context }, signal);
}
