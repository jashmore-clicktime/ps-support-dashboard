import type { ResponseViewConfig } from "../integrations/types.js";

/** Read a value from a parsed JSON object using a dot path (e.g. `data.employee`). */
export function valueAtPath(obj: unknown, path?: string): unknown {
  if (!path?.trim()) return obj;
  let cur: unknown = obj;
  for (const seg of path.split(".")) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

export function parseFlowResponseBody(bodyText: string): unknown {
  const trimmed = bodyText.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return trimmed;
  }
}

const DEFAULT_VIEW_PATHS = [
  "results",
  "recordset",
  "results.recordset",
  "data",
  "data.results",
  "body.data",
];

function hasViewContent(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") {
    const keys = Object.keys(value as object);
    // Async webhook ack — not real view data.
    if (keys.length === 1 && keys[0] === "executionId") return false;
    if (keys.length === 0) return false;
    return true;
  }
  return true;
}

/** Prismatic async webhook response: `{ "executionId": "..." }`. */
export function parseExecutionIdFromWebhookBody(bodyText: string): string | null {
  const parsed = parseFlowResponseBody(bodyText);
  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const id = (parsed as { executionId?: unknown }).executionId;
  return typeof id === "string" && id.length > 0 ? id : null;
}

/** Normalize view payloads into a row array for table rendering. */
export function normalizeTableRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) {
    return data.filter(
      (row): row is Record<string, unknown> =>
        row != null && typeof row === "object" && !Array.isArray(row)
    );
  }
  if (data != null && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    for (const key of ["recordset", "rows", "items", "data", "results"]) {
      const nested = obj[key];
      if (Array.isArray(nested)) return normalizeTableRows(nested);
    }
  }
  return [];
}

export function resolveTableColumns(
  rows: Record<string, unknown>[],
  preferred?: string[]
): string[] {
  const seen = new Set<string>();
  const cols: string[] = [];
  for (const key of preferred ?? []) {
    if (!seen.has(key)) {
      seen.add(key);
      cols.push(key);
    }
  }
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

export function extractViewData(
  bodyText: string,
  responseView?: ResponseViewConfig
): unknown {
  const parsed = parseFlowResponseBody(bodyText);
  if (parsed == null) return null;

  const paths = [
    ...(responseView?.dataPath ? [responseView.dataPath] : []),
    ...DEFAULT_VIEW_PATHS.filter((p) => p !== responseView?.dataPath),
  ];

  for (const path of paths) {
    const value = valueAtPath(parsed, path);
    if (hasViewContent(value)) return value;
  }

  return hasViewContent(parsed) ? parsed : null;
}

/** Unwrap Prismatic step result payloads (`{ results: ... }`, `{ recordset: ... }`, `{ data: ... }`). */
export function unwrapStepResults(parsed: unknown): unknown {
  let cur = parsed;
  for (let i = 0; i < 4; i++) {
    if (cur == null || typeof cur !== "object" || Array.isArray(cur)) break;
    const obj = cur as Record<string, unknown>;
    if (Array.isArray(obj.recordset)) return obj.recordset;
    if (Array.isArray(obj.results)) return obj.results;
    if ("results" in obj && obj.results != null) {
      cur = obj.results;
      continue;
    }
    if ("data" in obj && obj.data != null) {
      cur = obj.data;
      continue;
    }
    break;
  }
  return cur;
}
