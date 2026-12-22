import type { Item } from "@/api/types";

export interface MessageFold {
  label: string;
  preview: string;
  warning: boolean;
}

// Earlier transcripts stored the runner's callback envelope as plain user text.
// Parse only the complete, versioned-by-format header for display. Never change the sender.
function callbackHeader(header: string): string | null {
  const [kind, id, ...rest] = header.split(" ");
  if ((kind !== "[子代理" && kind !== "[浏览器任务") || id?.length !== 8) return null;
  const suffix = rest.join(" ");
  if (suffix !== "这一轮做完了，回复如下]" && suffix !== "后台任务完成后又更新了回复，最新结果如下]") return null;
  return `${kind.slice(1)} ${id}`;
}

export function messageFold(item: Item): MessageFold | null {
  if (item.kind !== "user" && item.kind !== "task" && item.kind !== "notice") return null;
  const text = item.kind === "task" ? item.text || item.summary : item.text;
  if (!text || (text.length <= 160 && text.split("\n", 5).length <= 4)) return null;

  let label: string;
  let preview = text;
  let warning = false;
  if (item.kind === "task") {
    label = "后台任务";
    preview = item.summary || text;
    warning = item.status === "failed";
  } else if (item.kind === "notice") {
    label = "系统通知";
    warning = item.level === "warning" || item.level === "error";
  } else {
    const end = text.indexOf("\n\n");
    const callback = end > 0 ? callbackHeader(text.slice(0, end)) : null;
    if (callback) {
      label = callback;
      preview = text.slice(end + 2);
    } else if (item.origin === "peer") {
      label = "来自会话";
      preview = [item.peerName, text].filter(Boolean).join(" · ");
    } else if (item.origin === "system") {
      label = "系统消息";
    } else {
      return null;
    }
  }
  return { label, preview: preview.trimStart().slice(0, 140), warning };
}
