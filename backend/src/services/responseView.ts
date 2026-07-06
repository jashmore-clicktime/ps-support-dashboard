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

export function extractViewData(
  bodyText: string,
  responseView?: ResponseViewConfig
): unknown {
  const parsed = parseFlowResponseBody(bodyText);
  if (!responseView) return parsed;
  const data = valueAtPath(parsed, responseView.dataPath);
  return data ?? parsed;
}
