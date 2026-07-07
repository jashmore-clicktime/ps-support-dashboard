import { useMemo, useState, type ReactNode } from "react";

interface JsonViewModalProps {
  title: string;
  data: unknown;
  onClose: () => void;
}

const JSON_TOKEN =
  /"(?:\\.|[^"\\])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?|[{}\[\],]/g;

function formatJson(data: unknown): string {
  if (data === undefined) return "";
  if (typeof data === "string") {
    const trimmed = data.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        return data;
      }
    }
    return data;
  }
  return JSON.stringify(data, null, 2);
}

function tokenClass(token: string): string {
  if (token === "{" || token === "}" || token === "[" || token === "]" || token === ",") {
    return "json-token--punct";
  }
  if (token === "true" || token === "false") return "json-token--bool";
  if (token === "null") return "json-token--null";
  if (/^-?\d/.test(token)) return "json-token--number";
  if (token.startsWith('"')) {
    return token.endsWith(":") ? "json-token--key" : "json-token--string";
  }
  return "";
}

function JsonHighlight({ text }: { text: string }) {
  const nodes = useMemo(() => {
    const out: ReactNode[] = [];
    let last = 0;
    let key = 0;

    for (const match of text.matchAll(JSON_TOKEN)) {
      const index = match.index ?? 0;
      if (index > last) {
        out.push(text.slice(last, index));
      }
      const token = match[0];
      const cls = tokenClass(token);
      out.push(
        cls ? (
          <span key={key++} className={cls}>
            {token}
          </span>
        ) : (
          token
        )
      );
      last = index + token.length;
    }

    if (last < text.length) {
      out.push(text.slice(last));
    }

    return out;
  }, [text]);

  return <code className="json-view__code">{nodes}</code>;
}

export function JsonViewModal({ title, data, onClose }: JsonViewModalProps) {
  const text = useMemo(() => formatJson(data), [data]);
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="modal modal--json"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="json-view-title"
      >
        <div className="modal__header">
          <h2 id="json-view-title" className="modal__title">
            {title}
          </h2>
          <div className="modal__header-actions">
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => void onCopy()}
            >
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              className="modal__close"
              onClick={onClose}
              aria-label="Close"
            >
              ×
            </button>
          </div>
        </div>
        <div className="json-view__body">
          <pre className="json-view">
            <JsonHighlight text={text} />
          </pre>
        </div>
      </div>
    </div>
  );
}
