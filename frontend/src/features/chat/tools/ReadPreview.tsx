/**
 * Parsed, inline rendering inside an expanded Read tool card:
 * - Images render directly in the expanded body (clickable to zoom in Gallery), resolving workspace
 *   paths synchronously via /api/files/raw and non-workspace artifact files via open-file.
 * - Audio renders an inline <audio> player; HTML and PDF render directly in an inline preview frame.
 * - Markdown renders formatted content (with source toggle); code renders syntax-highlighted with real startLine.
 */
import { Code2, Eye } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, fileRawUrl, imageUrl, readPreviewUrl } from "@/api/client";
import type { ToolResult } from "@/api/types";
import { CodeBlock } from "@/components/CodeBlock";
import { Markdown } from "@/components/Markdown";
import { languageFor } from "@/lib/language";
import { PREVIEW_SANDBOX, viewUrl } from "@/lib/viewLink";
import { useApp } from "@/store/app";
import { useUi } from "@/store/ui";
import { useSessionContext } from "../SessionContext";
import { normalizePath } from "./SentFiles";

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|weba)$/i;
const HTML_EXT = /\.html?$/i;
const PDF_EXT = /\.pdf$/i;
const MD_EXT = /\.(md|markdown|mdx)$/i;

export function readInputPath(input: Record<string, unknown>): string {
  const raw = input.file_path ?? input.path ?? input.Path ?? input.filePath;
  return typeof raw === "string" ? raw.trim() : "";
}

export function resolveReadPath(input: Record<string, unknown>, cwd: string | null): string {
  const raw = readInputPath(input);
  if (!raw) return "";
  if (raw.startsWith("/") || raw.startsWith("file://")) return normalizePath(raw);
  if (raw.startsWith("~/")) return raw;
  if (cwd) return normalizePath(`${cwd.replace(/\/$/, "")}/${raw}`);
  return normalizePath(raw);
}

/** Map an absolute path inside workspaceRoot directly to `{ project, path }` for /api/files/raw. */
function workspaceTarget(absPath: string, workspaceRoot: string | null | undefined): { project: string; path: string } | null {
  if (!workspaceRoot || !absPath.startsWith("/")) return null;
  const root = normalizePath(workspaceRoot).replace(/\/$/, "");
  if (!root || !absPath.startsWith(`${root}/`)) return null;
  const rel = absPath.slice(root.length + 1);
  if (!rel) return null;
  const slash = rel.indexOf("/");
  if (slash < 0) return { project: "__root__", path: rel };
  return { project: rel.slice(0, slash), path: rel.slice(slash + 1) };
}

interface ParsedRead {
  content: string;
  startLine: number;
  rangeLabel: string | null;
  isBinaryNotice: boolean;
}

const NUMBERED_LINE = /^\s*(\d+)(?:→|: |\t)(.*)$/;

export function parseReadOutput(raw: string, offsetHint?: unknown): ParsedRead {
  let text = raw.replace(/\r\n/g, "\n");
  text = text.replace(/\n*<system-reminder>[\s\S]*?<\/system-reminder>\s*$/g, "");

  let rangeLabel: string | null = null;
  let startLine = typeof offsetHint === "number" && Number.isFinite(offsetHint) && offsetHint > 0 ? Math.floor(offsetHint) : 1;

  const lines = text.split("\n");
  let cursor = 0;
  while (cursor < lines.length && /^(?:Created At|Completed At):\s/.test(lines[cursor])) cursor++;
  if (cursor < lines.length) {
    const m = /^Showing lines\s+(\d+)-(\d+)\s+of\s+(\d+)/i.exec(lines[cursor]);
    if (m) {
      startLine = Number(m[1]) || startLine;
      rangeLabel = `第 ${m[1]}–${m[2]} 行 / 共 ${m[3]} 行`;
      cursor++;
    }
  }
  const bodyLines = lines.slice(cursor);
  const bodyText = bodyLines.join("\n");
  const trimmed = bodyText.trim();
  if (/^Showing binary file of type /i.test(trimmed)) {
    return { content: "", startLine, rangeLabel, isBinaryNotice: true };
  }

  const nonEmpty = bodyLines.filter((l) => l.length > 0);
  if (nonEmpty.length > 0) {
    const parsed: { num: number; rest: string }[] = [];
    let matched = 0;
    for (const l of bodyLines) {
      if (!l) {
        parsed.push({ num: -1, rest: "" });
        continue;
      }
      const m = NUMBERED_LINE.exec(l);
      if (m) {
        matched++;
        parsed.push({ num: Number(m[1]), rest: m[2] });
      } else {
        parsed.push({ num: -1, rest: l });
      }
    }
    const firstNum = parsed.find((p) => p.num >= 0)?.num;
    let monotonic = firstNum !== undefined;
    let prev = -1;
    for (const p of parsed) {
      if (p.num < 0) continue;
      if (p.num < prev) {
        monotonic = false;
        break;
      }
      prev = p.num;
    }
    if (monotonic && firstNum !== undefined && matched / nonEmpty.length >= 0.85) {
      startLine = firstNum;
      return {
        content: parsed.map((p) => p.rest).join("\n"),
        startLine,
        rangeLabel,
        isBinaryNotice: false,
      };
    }
  }

  return { content: bodyText, startLine, rangeLabel, isBinaryNotice: false };
}

/** Resolve `{ project, path }` for a Read file path: workspace files synchronously, artifacts via open-file. */
function useResolvedTarget(sessionId: string, absPath: string, enabled: boolean): { target: { project: string; path: string } | null; failed: boolean } {
  const workspaceRoot = useApp((s) => s.config?.workspaceRoot);
  // Kept as the same object while it names the same file: effects that depend on the target run once per file.
  const directFresh = enabled ? workspaceTarget(absPath, workspaceRoot) : null;
  const direct = useMemo(
    () => directFresh,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [directFresh?.project, directFresh?.path],
  );
  const [resolved, setResolved] = useState<{ project: string; path: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled || direct || !sessionId || !absPath.startsWith("/")) {
      setResolved(null);
      setFailed(false);
      return;
    }
    let active = true;
    setResolved(null);
    setFailed(false);
    api<{ project: string; path: string }>(`sessions/${sessionId}/open-file`, { body: { path: absPath } })
      .then((res) => { if (active) setResolved(res); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [sessionId, absPath, enabled, direct]);

  return { target: direct ?? resolved, failed };
}

function ReadImageBody({ sessionId, absPath, toolId, result }: { sessionId: string; absPath: string; toolId: string; result: ToolResult }) {
  const openGallery = useUi((s) => s.openGallery);
  const hasEmbedded = Boolean(result.images?.length);
  const { target, failed } = useResolvedTarget(sessionId, absPath, !hasEmbedded);
  const [imgError, setImgError] = useState(false);
  const fileName = absPath.split("/").pop() || "图片";

  useEffect(() => {
    setImgError(false);
  }, [absPath, toolId, target?.project, target?.path]);

  if (hasEmbedded) {
    const urls = result.images.map((m) => imageUrl(sessionId, m.ref));
    return (
      <div className="rz-tool-images">
        {result.images.map((img, i) => (
          <button
            key={img.ref}
            type="button"
            className="rz-image-thumb"
            aria-label={`查看大图：${fileName}`}
            onClick={() => openGallery({ urls, index: i })}
          >
            <img src={urls[i]} alt={fileName} loading="lazy" />
          </button>
        ))}
      </div>
    );
  }

  const url = target
    ? fileRawUrl(target.project, target.path, false, toolId)
    : failed && sessionId && absPath.startsWith("/")
      ? readPreviewUrl(sessionId, absPath, toolId)
      : null;

  if (!url || imgError) {
    return <div className="rz-tool-empty">{imgError || failed ? "图片文件不存在或无法预览" : "加载图片中…"}</div>;
  }

  return (
    <div className="rz-tool-images">
      <button
        type="button"
        className="rz-image-thumb"
        aria-label={`查看大图：${fileName}`}
        onClick={() => openGallery({ urls: [url], index: 0 })}
      >
        <img src={url} alt={fileName} loading="lazy" onError={() => setImgError(true)} />
      </button>
    </div>
  );
}

function ReadAudioBody({ sessionId, absPath, toolId }: { sessionId: string; absPath: string; toolId: string }) {
  const { target, failed } = useResolvedTarget(sessionId, absPath, true);
  const [broken, setBroken] = useState(false);
  const url = target
    ? fileRawUrl(target.project, target.path, false, toolId)
    : failed && sessionId && absPath.startsWith("/")
      ? readPreviewUrl(sessionId, absPath, toolId)
      : null;

  if (!url || broken) {
    return <div className="rz-tool-empty">{broken || failed ? "音频文件不存在或无法播放" : "加载音频中…"}</div>;
  }
  return (
    <div className="rz-read-audio">
      <audio controls preload="metadata" src={url} onError={() => setBroken(true)} />
    </div>
  );
}

function ReadPdfBody({ sessionId, absPath, toolId }: { sessionId: string; absPath: string; toolId: string }) {
  const { target, failed } = useResolvedTarget(sessionId, absPath, true);
  if (failed) return <div className="rz-tool-empty">PDF 文件不存在或无法预览</div>;
  if (!target) return <div className="rz-tool-empty">加载 PDF 中…</div>;
  return (
    <iframe
      className="rz-read-iframe"
      src={fileRawUrl(target.project, target.path, false, toolId)}
      title={absPath.split("/").pop() || "PDF"}
    />
  );
}

function ReadHtmlBody({
  sessionId,
  absPath,
  parsed,
}: {
  sessionId: string;
  absPath: string;
  parsed: ParsedRead;
}) {
  const { target, failed } = useResolvedTarget(sessionId, absPath, true);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    if (!target) {
      setPageUrl(null);
      return;
    }
    let active = true;
    viewUrl(target.project, target.path)
      .then((u) => { if (active) setPageUrl(u); })
      .catch(() => { if (active) setPageUrl(null); });
    return () => { active = false; };
  }, [target]);

  const canRender = Boolean(pageUrl && !failed);
  return (
    <>
      {canRender && (
        <div className="rz-read-bar">
          {parsed.rangeLabel && <span className="rz-tool-note">{parsed.rangeLabel}</span>}
          <span className="rz-spacer" />
          <button type="button" className="rz-subagent-btn" onClick={() => setShowSource((v) => !v)}>
            {showSource ? <><Eye size={12} /> 渲染网页</> : <><Code2 size={12} /> 查看源码</>}
          </button>
        </div>
      )}
      {canRender && !showSource && pageUrl ? (
        <iframe
          className="rz-read-iframe"
          src={pageUrl}
          sandbox={PREVIEW_SANDBOX}
          title={absPath.split("/").pop() || "HTML"}
          referrerPolicy="no-referrer"
        />
      ) : (
        <CodeBlock code={parsed.content} language="xml" lineNumbers startLine={parsed.startLine} maxHeight={420} />
      )}
    </>
  );
}

/** Parsed body shown directly inside an expanded Read tool card. */
export function ReadBody({ toolId, input, result }: { toolId: string; input: Record<string, unknown>; result: ToolResult | null }) {
  const { sessionId, cwd } = useSessionContext();
  const [showSource, setShowSource] = useState(false);

  if (!result) return null;
  if (result.isError) {
    return <pre className="rz-tool-output error" style={{ maxHeight: 360 }}>{result.text || "（读取失败）"}</pre>;
  }

  const absPath = resolveReadPath(input, cwd);
  const parsed = parseReadOutput(result.text ?? "", input.offset ?? input.StartLine);

  if (result.images?.length || IMAGE_EXT.test(absPath)) {
    return <ReadImageBody sessionId={sessionId} absPath={absPath} toolId={toolId} result={result} />;
  }
  if (AUDIO_EXT.test(absPath)) {
    return <ReadAudioBody sessionId={sessionId} absPath={absPath} toolId={toolId} />;
  }
  if (PDF_EXT.test(absPath) && (parsed.isBinaryNotice || !parsed.content.trim())) {
    return <ReadPdfBody sessionId={sessionId} absPath={absPath} toolId={toolId} />;
  }
  if (HTML_EXT.test(absPath)) {
    return <ReadHtmlBody sessionId={sessionId} absPath={absPath} parsed={parsed} />;
  }

  if (parsed.isBinaryNotice || !parsed.content.trim()) {
    return <div className="rz-tool-empty">（无输出）</div>;
  }

  const isMarkdown = MD_EXT.test(absPath);
  const lang = languageFor(absPath);

  return (
    <>
      {(parsed.rangeLabel || isMarkdown) && (
        <div className="rz-read-bar">
          {parsed.rangeLabel && <span className="rz-tool-note">{parsed.rangeLabel}</span>}
          <span className="rz-spacer" />
          {isMarkdown && (
            <button type="button" className="rz-subagent-btn" onClick={() => setShowSource((v) => !v)}>
              {showSource ? <><Eye size={12} /> 渲染预览</> : <><Code2 size={12} /> 查看源码</>}
            </button>
          )}
        </div>
      )}
      {isMarkdown && !showSource ? (
        <div className="rz-tool-md"><Markdown text={parsed.content} sans /></div>
      ) : (
        <CodeBlock
          code={parsed.content}
          language={lang}
          lineNumbers
          startLine={parsed.startLine}
          maxHeight={420}
          wrap={lang === "plaintext"}
        />
      )}
    </>
  );
}
