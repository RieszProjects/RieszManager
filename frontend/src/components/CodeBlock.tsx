import hljs from "highlight.js/lib/common";
import { memo, useMemo } from "react";

const HIGHLIGHT_LIMIT = 250_000;

interface Props {
  code: string;
  language?: string | null;
  lineNumbers?: boolean;
  startLine?: number;
  maxHeight?: number | string;
  wrap?: boolean;
}

function highlight(code: string, language?: string | null): string | null {
  if (code.length > HIGHLIGHT_LIMIT) return null;
  try {
    if (language && language !== "plaintext" && hljs.getLanguage(language)) {
      return hljs.highlight(code, { language, ignoreIllegals: true }).value;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Highlighted HTML cut into lines. A span may run over several lines (block comments, multi-line strings):
 * it is closed at each line end and opened again on the next line, so every line keeps its colours.
 */
function splitLines(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let cur = "";
  let last = 0;
  for (const m of html.matchAll(/<span[^>]*>|<\/span>|\n/g)) {
    cur += html.slice(last, m.index);
    last = m.index + m[0].length;
    if (m[0] === "\n") {
      lines.push(cur + "</span>".repeat(open.length));
      cur = open.join("");
    } else if (m[0] === "</span>") {
      open.pop();
      cur += m[0];
    } else {
      open.push(m[0]);
      cur += m[0];
    }
  }
  lines.push(cur + html.slice(last));
  return lines;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function CodeBlockImpl({ code, language, lineNumbers, startLine = 1, maxHeight, wrap }: Props) {
  const html = useMemo(() => highlight(code, language) ?? escapeHtml(code), [code, language]);
  const lines = useMemo(() => (lineNumbers ? splitLines(html) : null), [html, lineNumbers]);
  return (
    <div className={`rz-code${wrap ? " rz-code-wrap" : ""}`} style={{ maxHeight }}>
      {lines ? (
        <table>
          <tbody>
            {lines.map((line, i) => (
              <tr key={i}>
                <td className="rz-ln">{startLine + i}</td>
                <td className="hljs" dangerouslySetInnerHTML={{ __html: line || " " }} />
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <pre className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  );
}

export const CodeBlock = memo(CodeBlockImpl);
