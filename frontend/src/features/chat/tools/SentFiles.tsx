/**
 * Files an agent sent to the user with Riesz Manager's send_file tool (runner: tools.py, shares.py),
 * shown under the tool call: images inline, other files as cards that open in the file viewer.
 * They are looked up in the runner's record of the session (not in the tool result, which some
 * harnesses, such as Antigravity, do not pass on).
 */
import { Download, FileText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, fileRawUrl } from "@/api/client";
import type { ToolBlock } from "@/api/types";
import { useUi } from "@/store/ui";
import { useSessionContext } from "../SessionContext";

export interface SentFile {
  ref: string;
  name: string;
  path: string;
  requestedPath?: string;
  size: number;
  mime: string | null;
  caption: string | null;
  project: string;
  ts?: number;
  v?: string;
  workspaceProject?: string;
  workspacePath?: string;
}

interface SharedData {
  files: SentFile[];
  history: SentFile[];
}

interface CacheEntry {
  at: number;
  epoch: number;
  fetchedEpoch: number;
  data: SharedData;
  loading?: Promise<SharedData>;
}

const EMPTY_SHARED: SharedData = { files: [], history: [] };

/** A send_file call under any harness's naming (mcp__riesz__send_file, "Run mcp_riesz_send_file", "send_file(...)"). */
export function isSendFile(name: string): boolean {
  const n = name.replace(/^Run /, "");
  return /^mcp_+riesz_+send_file$/i.test(n) || /^send_file\b/.test(n);
}

const cache = new Map<string, CacheEntry>();
const listeners = new Map<string, Set<(data: SharedData) => void>>();

function notify(sessionId: string, data: SharedData): void {
  const set = listeners.get(sessionId);
  if (!set) return;
  for (const fn of set) fn(data);
}

function subscribe(sessionId: string, fn: (data: SharedData) => void): () => void {
  let set = listeners.get(sessionId);
  if (!set) {
    set = new Set();
    listeners.set(sessionId, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
    if (set && set.size === 0) listeners.delete(sessionId);
  };
}

async function fetchShared(sessionId: string, fresh: boolean): Promise<SharedData> {
  const hit = cache.get(sessionId);
  const now = Date.now();
  if (hit && !fresh && hit.fetchedEpoch === hit.epoch) return hit.loading ?? hit.data;
  if (hit?.loading) return hit.loading;
  if (hit && fresh && hit.fetchedEpoch === hit.epoch && now - hit.at < 250) return hit.data;
  const epoch = hit?.epoch ?? 0;
  const loading = api<{ files?: SentFile[]; history?: SentFile[] }>(`sessions/${sessionId}/shared`)
    .then((r) => {
      const files = r.files ?? [];
      const history = r.history?.length ? r.history : files;
      return { files, history };
    })
    .catch(() => hit?.data ?? EMPTY_SHARED);
  cache.set(sessionId, { at: now, epoch, fetchedEpoch: hit?.fetchedEpoch ?? -1, data: hit?.data ?? EMPTY_SHARED, loading });
  const data = await loading;
  const cur = cache.get(sessionId);
  const nextEpoch = cur?.epoch ?? epoch;
  cache.set(sessionId, { at: Date.now(), epoch: nextEpoch, fetchedEpoch: epoch, data });
  notify(sessionId, data);
  // If another invalidation arrived while this request was in flight, re-fetch once more.
  if (nextEpoch > epoch) return fetchShared(sessionId, true);
  return data;
}

/** Called when the WebSocket pushes `ev: "shared"` after an agent sends files. */
export function invalidateSentFiles(sessionId: string): void {
  const hit = cache.get(sessionId);
  if (hit) {
    cache.set(sessionId, { ...hit, at: 0, epoch: hit.epoch + 1 });
  } else {
    cache.set(sessionId, { at: 0, epoch: 1, fetchedEpoch: -1, data: EMPTY_SHARED });
  }
  if (listeners.get(sessionId)?.size) {
    void fetchShared(sessionId, true);
  }
}

export function normalizePath(raw: string): string {
  let p = raw.trim();
  if (p.startsWith("file://")) {
    try {
      p = decodeURIComponent(new URL(p).pathname);
    } catch {
      p = p.slice(7);
    }
  }
  const abs = p.startsWith("/");
  const parts: string[] = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length && parts[parts.length - 1] !== "..") parts.pop();
      else if (!abs) parts.push("..");
    } else {
      parts.push(seg);
    }
  }
  return (abs ? "/" : "") + parts.join("/");
}

function wanted(input: Record<string, unknown>, cwd: string | null): string[] {
  const raw = input.paths ?? input.path;
  const list = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? [raw] : [];
  return list
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (p.startsWith("/") || p.startsWith("file://") || p.startsWith("~/") || !cwd) return normalizePath(p);
      return normalizePath(`${cwd.replace(/\/$/, "")}/${p}`);
    });
}

function matchesPath(file: SentFile, target: string, hasCwd: boolean): boolean {
  const fp = normalizePath(file.path);
  const fr = file.requestedPath ? normalizePath(file.requestedPath) : "";
  if (fp === target || (fr && fr === target)) return true;
  if (target.startsWith("~/")) {
    const suffix = target.slice(1);
    return fp.endsWith(suffix) || (fr ? fr.endsWith(suffix) : false);
  }
  if (!hasCwd && !target.startsWith("/")) {
    const suffix = `/${target}`;
    return fp.endsWith(suffix) || (fr ? fr.endsWith(suffix) : false);
  }
  return false;
}

function pickMatch(data: SharedData, target: string, hasCwd: boolean, toolTs: number | null): SentFile | undefined {
  const candidates = data.history.filter((f) => matchesPath(f, target, hasCwd));
  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1) {
    if (toolTs !== null) {
      const before = candidates.filter((f) => (f.ts ?? 0) <= toolTs + 5);
      if (before.length) return before[before.length - 1];
      let best = candidates[0];
      let bestDiff = Math.abs((best.ts ?? 0) - toolTs);
      for (const c of candidates.slice(1)) {
        const diff = Math.abs((c.ts ?? 0) - toolTs);
        if (diff < bestDiff) {
          best = c;
          bestDiff = diff;
        }
      }
      return best;
    }
    return candidates[candidates.length - 1];
  }
  return data.files.find((f) => matchesPath(f, target, hasCwd));
}

function size(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function SentFiles({ tool }: { tool: ToolBlock }) {
  const { sessionId, cwd } = useSessionContext();
  const openFile = useUi((s) => s.openFile);
  const paths = wanted((tool.input ?? {}) as Record<string, unknown>, cwd);
  const [data, setData] = useState<SharedData>(() => cache.get(sessionId)?.data ?? EMPTY_SHARED);
  const toolTs = tool.result?.ts ? Date.parse(tool.result.ts) / 1000 : NaN;
  const resolvedToolTs = Number.isFinite(toolTs) ? toolTs : null;
  const found = paths.map((p) => pickMatch(data, p, Boolean(cwd), resolvedToolTs));
  const missing = found.some((f) => !f);
  const done = Boolean(tool.result);
  const refreshedOnDone = useRef(false);

  useEffect(() => {
    if (!sessionId) return;
    setData(cache.get(sessionId)?.data ?? EMPTY_SHARED);
    refreshedOnDone.current = false;
    return subscribe(sessionId, setData);
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    // Always fetch fresh once when the tool finishes so an overwritten re-sent path picks up its new snapshot.
    const needDoneRefresh = done && !refreshedOnDone.current;
    if (!missing && !needDoneRefresh && cache.has(sessionId)) return;
    if (needDoneRefresh) refreshedOnDone.current = true;
    let cancelled = false;
    let tries = 0;
    const look = () => {
      void fetchShared(sessionId, tries > 0 || needDoneRefresh || !cache.has(sessionId)).then((next) => {
        if (cancelled) return;
        setData(next);
        const stillMissing = paths.some((p) => !pickMatch(next, p, Boolean(cwd), resolvedToolTs));
        if (tries++ < 8 && stillMissing) {
          timer = window.setTimeout(look, 1500);
        }
      });
    };
    let timer = window.setTimeout(look, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // re-run when the call finishes or the session changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, missing, done]);

  const shown = found.filter((f): f is SentFile => Boolean(f));
  if (!shown.length) return null;
  const caption = shown.find((f) => f.caption)?.caption;
  return (
    <div className="rz-sent">
      {caption && <div className="rz-sent-caption">{caption}</div>}
      {shown.map((f, idx) => {
        const version = f.v ?? f.ts;
        const key = `${f.ref}:${version ?? idx}`;
        return f.mime?.startsWith("image/") && f.mime !== "image/svg+xml" ? (
          <button key={key} type="button" className="rz-sent-image" title={f.name}
            onClick={() => openFile({ project: f.project, path: f.ref })}>
            <img src={fileRawUrl(f.project, f.ref, false, version)} alt={f.name} loading="lazy" />
          </button>
        ) : (
          <div key={key} className="rz-sent-file">
            <button type="button" className="rz-sent-open" onClick={() => {
              const isHtml = /\.html?$/i.test(f.name) || f.mime === "text/html";
              openFile(isHtml && f.workspaceProject && f.workspacePath
                ? { project: f.workspaceProject, path: f.workspacePath }
                : { project: f.project, path: f.ref });
            }}>
              <FileText size={16} />
              <span className="rz-sent-name">{f.name}</span>
              <span className="rz-sent-size dim">{size(f.size)}</span>
            </button>
            <a className="rz-sent-download" href={fileRawUrl(f.project, f.ref, true, version)} download={f.name} title="下载">
              <Download size={15} />
            </a>
          </div>
        );
      })}
    </div>
  );
}
