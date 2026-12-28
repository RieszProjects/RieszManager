import { memo, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import { Check, Copy } from "lucide-react";
import { api, readPreviewUrl } from "@/api/client";
import { copyText } from "@/lib/clipboard";
import { toast, useUi, type FileTarget } from "@/store/ui";
import { prepareMath } from "@/lib/mathDelimiters";
import { useSessionContext } from "@/features/chat/SessionContext";

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node) {
    return textOf((node as { props: { children?: ReactNode } }).props.children);
  }
  return "";
}

function Pre({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const child = Array.isArray(children) ? children[0] : children;
  const className: string = (child as { props?: { className?: string } })?.props?.className ?? "";
  const lang = className.match(/language-([\w+-]+)/)?.[1];
  const onCopy = async () => {
    if (await copyText(textOf(children))) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }
  };
  return (
    <div className="rz-codeblock">
      <div className="rz-codeblock-head">
        <span>{lang ?? "text"}</span>
        <button type="button" onClick={onCopy} aria-label="复制代码">
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

/** `decodeURIComponent` that keeps malformed input (a lone `%` in a path) instead of throwing. */
function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function isFileLink(url: string) {
  return url.startsWith("file://") || url.startsWith("sandbox:/");
}

function keepFileLinks(url: string): string {
  return isFileLink(url) ? url : defaultUrlTransform(url);
}

/** Only the runner resolves local links. Never hand a sandbox: URL to the browser. */
function FileLink({ href, children }: { href: string; children: ReactNode }) {
  // The conversation the link is shown in (a subagent opened over another page included); else the open session.
  const shownIn = useSessionContext().sessionId;
  const onClick = (e: MouseEvent) => {
    e.preventDefault();
    const route = useUi.getState().route;
    const sessionId = shownIn || (route.view === "session" ? route.sessionId : null);
    if (!sessionId) return;
    api<FileTarget>(`sessions/${sessionId}/open-file`, { body: { path: href } })
      .then((target) => {
        if (useUi.getState().route === route) useUi.getState().openFile(target);
      })
      .catch((err: Error) => toast(err.message, "error"));
  };
  return (
    <a href={href.startsWith("sandbox:") ? "#" : href} onClick={onClick} title={safeDecode(href.replace(/^(file:\/\/|sandbox:)/, ""))}>
      {children}
    </a>
  );
}

function LocalImage({ src, alt }: { src: string; alt?: string }) {
  const { sessionId } = useSessionContext();
  const [failed, setFailed] = useState(false);
  const label = alt || safeDecode(src.split("/").pop() || "图片");
  return (
    <FileLink href={src}>
      {sessionId && !failed
        ? <img className="rz-local-image" src={readPreviewUrl(sessionId, src)} alt={label} loading="lazy" onError={() => setFailed(true)} />
        : label}
    </FileLink>
  );
}

const components: Components = {
  pre: Pre,
  img: ({ src, alt, title }) => typeof src === "string" && isFileLink(src)
    ? <LocalImage key={src} src={src} alt={alt} />
    : <img src={src || undefined} alt={alt} title={title} />,
  a: ({ href, children }) =>
    href && isFileLink(href) ? (
      <FileLink href={href}>{children}</FileLink>
    ) : (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ),
};

interface Props {
  text: string;
  sans?: boolean;
  className?: string;
}

function MarkdownImpl({ text, sans, className }: Props) {
  // Formulas: `$…$`, `$$…$$`, `\(…\)` and `\[…\]`; dollars that are money stay text (see lib/mathDelimiters).
  const source = useMemo(() => prepareMath(text), [text]);
  return (
    <div className={`md${sans ? " md-sans" : ""}${className ? ` ${className}` : ""}`}>
      <ReactMarkdown
        urlTransform={keepFileLinks}
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }], rehypeKatex]}
        components={components}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}

export const Markdown = memo(MarkdownImpl);
