/**
 * Rich previews and parsed rendering for files an agent opens with the Read tool:
 * - Images and audio preview inline directly under the tool card (even when the harness omits base64 data).
 * - HTML and PDF files show a one-click preview button opening in FileViewer.
 * - Text, Markdown, and code files strip harness line-number prefixes and render as Markdown or highlighted code.
 */
import { Code2, ExternalLink, Eye, FileText, Globe } from "lucide-react";
import { useState } from "react";
import { api, imageUrl, readPreviewUrl } from "@/api/client";
import type { ToolBlock, ToolResult } from "@/api/types";
import { CodeBlock } from "@/components/CodeBlock";
import { Markdown } from "@/components/Markdown";
import { languageFor } from "@/lib/language";
import { toast, useUi } from "@/store/ui";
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

interface ParsedRead {
  content: string;
  startLine: number;
  rangeLabel: string | null;
  isBinaryNotice: boolean;
}

const NUMBERED_LINE = /^\s*(\d+)(?:→|: |\t)(.*)$/;

export function parseReadOutput(raw: string, offsetHint?: unknown): ParsedRead {
  let text = raw.replace(/\r\n/g, "\n");
  // Strip Claude Code's appended <system-reminder> metadata block if present.
  text = text.replace(/\n*<system-reminder>[\s\S]*?<\/system-reminder>\s*$/g, "");
  // Strip Antigravity timestamps / range header lines.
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

  // Strip leading line numbers only when lines consistently match numbered output.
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

async function openReadFile(sessionId: string, absPath: string, openFile: (t: { project: string; path: string }) => void) {
  try {
    const res = await api<{ project: string; path: string }>(`sessions/${sessionId}/open-file`, { body: { path: absPath } });
    openFile(res);
  } catch (err) {
    toast((err as Error).message || "无法打开文件", "error");
  }
}

/** Compact button on a Read tool header row to open the file in FileViewer. */
export function ReadOpenButton({ tool }: { tool: ToolBlock }) {
  const { sessionId, cwd } = useSessionContext();
  const openFile = useUi((s) => s.openFile);
  const absPath = resolveReadPath((tool.input ?? {}) as Record<string, unknown>, cwd);
  if (!sessionId || !absPath.startsWith("/") || tool.result?.isError) return null;
  return (
    <button
      type="button"
      className="rz-tool-head-action"
      title="在文件查看器中打开"
      onClick={() => void openReadFile(sessionId, absPath, openFile)}
    >
      <ExternalLink size={12} />
      <span>查看</span>
    </button>
  );
}

/** Inline preview rendered directly under a Read card (visible without expanding). */
export function ReadInlinePreview({ tool }: { tool: ToolBlock }) {
  const { sessionId, cwd } = useSessionContext();
  const openGallery = useUi((s) => s.openGallery);
  const openFile = useUi((s) => s.openFile);
  const [broken, setBroken] = useState(false);

  const result = tool.result;
  if (!result || result.isError) return null;

  const absPath = resolveReadPath((tool.input ?? {}) as Record<string, unknown>, cwd);
  const fileName = absPath.split("/").pop() || "文件";

  // 1. Images embedded directly in the tool result (e.g. Claude Code / ACP).
  if (result.images?.length) {
    const urls = result.images.map((m) => imageUrl(sessionId, m.ref));
    return (
      <div className="rz-sent rz-read-inline">
        {result.images.map((img, i) => (
          <button
            key={img.ref}
            type="button"
            className="rz-sent-image"
            title={fileName}
            aria-label={`查看大图：${fileName}`}
            onClick={() => openGallery({ urls, index: i })}
          >
            <img src={urls[i]} alt={fileName} loading="lazy" />
          </button>
        ))}
      </div>
    );
  }

  if (!absPath.startsWith("/") || !sessionId) return null;

  // 2. Image file read by harnesses that don't embed base64 in tool_result (Antigravity, Codex, dsh).
  if (IMAGE_EXT.test(absPath) && !broken) {
    const url = readPreviewUrl(sessionId, absPath, tool.id);
    return (
      <div className="rz-sent rz-read-inline">
        <button
          type="button"
          className="rz-sent-image"
          title={fileName}
          aria-label={`查看大图：${fileName}`}
          onClick={() => openGallery({ urls: [url], index: 0 })}
        >
          <img src={url} alt={fileName} loading="lazy" onError={() => setBroken(true)} />
        </button>
      </div>
    );
  }

  // 3. Audio file read by the agent.
  if (AUDIO_EXT.test(absPath) && !broken) {
    const url = readPreviewUrl(sessionId, absPath, tool.id);
    return (
      <div className="rz-read-audio">
        <audio controls preload="metadata" src={url} onError={() => setBroken(true)} />
      </div>
    );
  }

  // 4. HTML or PDF file: compact one-click preview bar into FileViewer.
  if (HTML_EXT.test(absPath) || PDF_EXT.test(absPath)) {
    const isHtml = HTML_EXT.test(absPath);
    return (
      <button type="button" className="rz-child-link" onClick={() => void openReadFile(sessionId, absPath, openFile)}>
        {isHtml ? <Globe size={13} /> : <FileText size={13} />}
        <span>{isHtml ? "打开网页预览" : "打开 PDF 预览"} · {fileName}</span>
      </button>
    );
  }

  return null;
}

/** Parsed body shown when the user expands a Read tool card. */
export function ReadBody({ input, result }: { input: Record<string, unknown>; result: ToolResult | null }) {
  const { sessionId, cwd } = useSessionContext();
  const openFile = useUi((s) => s.openFile);
  const [showSource, setShowSource] = useState(false);

  if (!result) return null;
  if (result.isError) {
    return <pre className="rz-tool-output error" style={{ maxHeight: 360 }}>{result.text || "（读取失败）"}</pre>;
  }

  const absPath = resolveReadPath(input, cwd);
  const parsed = parseReadOutput(result.text ?? "", input.offset ?? input.StartLine);
  const isMedia = Boolean(result.images?.length) || IMAGE_EXT.test(absPath) || AUDIO_EXT.test(absPath);

  if (parsed.isBinaryNotice || !parsed.content.trim()) {
    if (isMedia) {
      return absPath.startsWith("/") ? (
        <div className="rz-read-bar">
          <span className="rz-tool-note">{absPath}</span>
          <span className="rz-spacer" />
          <button type="button" className="rz-subagent-btn" onClick={() => void openReadFile(sessionId, absPath, openFile)}>
            在查看器中打开
          </button>
        </div>
      ) : null;
    }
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
