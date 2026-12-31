import { ApiError } from "@/api/client";

export type Identity = { name: string; look: string };
export type Profile = {
  player?: Identity;
  people?: Record<string, Identity>;
  stamps?: string[];
  askEnabled: boolean;
};

const failures: Record<number, string> = {
  400: "请检查提交的内容",
  401: "登录已过期，请重新登录",
  403: "验证失败，请刷新页面",
  413: "提交的内容过长",
  429: "提问太频繁，请稍后再试",
  502: "服务暂时不可用",
  503: "服务暂时不可用",
  504: "连接超时，请重试",
};

// The campus service shares the login cookie but lives outside /api/.
async function campus(path: "profile" | "ask", body?: object, signal?: AbortSignal) {
  const request: RequestInit = {
    cache: "no-store",
    signal: signal ?? AbortSignal.timeout(15000),
  };
  if (body) {
    const token = document.cookie.match(/(?:^|;\s*)riesz_csrf=([^;]+)/)?.[1] ?? "";
    request.method = "POST";
    request.headers = { "Content-Type": "application/json", "X-CSRFToken": decodeURIComponent(token) };
    request.body = JSON.stringify(body);
  }
  try {
    const response = await fetch("/campus/" + path, request);
    if (!response.ok) {
      throw new ApiError(response.status, failures[response.status] ?? `请求失败（${response.status}）`);
    }
    return await response.json();
  } catch (error) {
    if (error instanceof ApiError || signal?.aborted) throw error;
    if (error instanceof SyntaxError) throw new Error("服务返回的数据异常");
    throw new Error(request.signal?.aborted ? "连接超时，请重试" : "网络连接失败，请重试");
  }
}

export async function profile(patch?: Partial<Profile>): Promise<Profile> {
  const data = await campus("profile", patch);
  if (typeof data?.askEnabled !== "boolean") throw new Error("无法读取个人档案");
  return data;
}

// Remove common secrets and paths before sending short text to the external model.
function redact(text: string, limit: number) {
  const clean = text
    .replace(/```[\s\S]*?(?:```|$)/g, "[代码]")
    .replace(/(?:https?:\/\/|[A-Z]:\\|(?<![\p{L}\p{N}])\/|\/(?=[^\s/]+\/))\S+/giu, "[地址]")
    .replace(/\S+@\S+|[A-Za-z0-9_=-]{20,}/g, "[隐去]")
    .replace(/(?:密钥|口令|密码|secret|token|password|api.?key|authorization).*$/gim, "[隐去]");
  return Array.from(clean).slice(0, limit).join("");
}

type Question = { question: string; name: string; title: string; status: string; excerpt: string };

export async function ask(
  { question, name, title, status, excerpt }: Question,
  signal: AbortSignal,
): Promise<string> {
  const data = await campus(
    "ask",
    {
      question: redact(question, 2000),
      status,
      name: redact(name, 256),
      title: redact(title, 1024),
      excerpt: redact(excerpt, 160),
    },
    AbortSignal.any([signal, AbortSignal.timeout(25000)]),
  );
  if (typeof data?.reply !== "string" || !data.reply.trim()) throw new Error("没有收到回复，请重试");
  return data.reply;
}
