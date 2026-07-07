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

const DEFAULT_VIEW_PATHS = ["results", "data", "data.results", "body.data"];

function hasViewContent(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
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

/** Unwrap Prismatic step result payloads (`{ results: ... }`). */
export function unwrapStepResults(parsed: unknown): unknown {
  if (parsed != null && typeof parsed === "object" && "results" in parsed) {
    const inner = (parsed as { results: unknown }).results;
    if (inner != null) return inner;
  }
  return parsed;
}
