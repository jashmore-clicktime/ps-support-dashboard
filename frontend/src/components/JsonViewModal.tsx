import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { FlowViewResult, ResponseRenderer } from "../types.ts";

interface DataViewModalProps {
  view: FlowViewResult;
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

function normalizeTableRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) {
    return data.filter(
      (row): row is Record<string, unknown> =>
        row != null && typeof row === "object" && !Array.isArray(row)
    );
  }
  if (data != null && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    for (const key of ["recordset", "rows", "items", "data", "results"]) {
      if (Array.isArray(obj[key])) return normalizeTableRows(obj[key]);
    }
  }
  return [];
}

function resolveColumns(rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  const cols: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        cols.push(key);
      }
    }
  }
  return cols;
}

function compareSortValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function sortRows(
  rows: Record<string, unknown>[],
  sortColumn: string | null,
  direction: "asc" | "desc"
): Record<string, unknown>[] {
  if (!sortColumn) return rows;
  const sorted = [...rows].sort((a, b) =>
    compareSortValues(a[sortColumn], b[sortColumn])
  );
  return direction === "desc" ? sorted.reverse() : sorted;
}

function cellText(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "string") return value || "—";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function TableView({ data }: { data: unknown }) {
  const baseRows = useMemo(() => normalizeTableRows(data), [data]);
  const cols = useMemo(() => resolveColumns(baseRows), [baseRows]);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  useEffect(() => {
    setSortColumn(null);
    setSortDir("asc");
  }, [data]);

  const rows = useMemo(
    () => sortRows(baseRows, sortColumn, sortDir),
    [baseRows, sortColumn, sortDir]
  );

  function onSort(col: string) {
    if (sortColumn === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortColumn(col);
    setSortDir("asc");
  }

  if (baseRows.length === 0) {
    return <p className="table-view__empty muted">No rows returned.</p>;
  }

  return (
    <div className="table-view__frame">
      <div className="table-view__scroll">
        <table className="table-view">
          <thead>
            <tr>
              {cols.map((col) => {
                const active = sortColumn === col;
                return (
                  <th key={col}>
                    <button
                      type="button"
                      className={`table-view__sort${active ? " table-view__sort--active" : ""}`}
                      onClick={() => onSort(col)}
                    >
                      <span>{col}</span>
                      <span className="table-view__sort-icon" aria-hidden>
                        {active ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {cols.map((col) => (
                  <td key={col}>{cellText(row[col])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="table-view__count muted">{rows.length} rows</p>
    </div>
  );
}

export function DataViewModal({ view, onClose }: DataViewModalProps) {
  const renderer: ResponseRenderer = view.renderer ?? "json";
  const text = useMemo(() => formatJson(view.data), [view.data]);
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
        className={`modal modal--json${renderer === "table" ? " modal--table" : ""}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-view-title"
      >
        <div className="modal__header">
          <h2 id="data-view-title" className="modal__title">
            {view.title}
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
        <div className={`json-view__body${renderer === "table" ? " json-view__body--table" : ""}`}>
          {renderer === "table" ? (
            <TableView data={view.data} />
          ) : (
            <pre className="json-view">
              <JsonHighlight text={text} />
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
