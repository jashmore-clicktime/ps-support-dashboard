export interface FieldMapping {
  source: string;
  target: string;
}

export type ConfigValueDisplay =
  | { kind: "empty" }
  | { kind: "mappings"; mappings: FieldMapping[] }
  | { kind: "json"; text: string }
  | { kind: "text"; text: string };

function looksLikeJson(value: string): boolean {
  const t = value.trim();
  return t.startsWith("[") || t.startsWith("{");
}

/**
 * Detect JSON array of two-key field mapping objects, e.g. `[{ "BambooHR": "x", "ClickTime": "y" }]`.
 * Applies to any config var — not tied to a specific key or integration.
 */
export function parseFieldMappings(value: string): FieldMapping[] | null {
  if (!looksLikeJson(value)) return null;
  try {
    const parsed: unknown = JSON.parse(value.trim());
    if (!Array.isArray(parsed)) return null;
    const pairs: FieldMapping[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) return null;
      const entries = Object.entries(item as Record<string, unknown>).filter(
        ([, v]) => typeof v === "string"
      );
      if (entries.length !== 2) return null;
      pairs.push({
        source: String(entries[0][1]),
        target: String(entries[1][1]),
      });
    }
    return pairs;
  } catch {
    return null;
  }
}

/** Choose display mode for any config value string from the API. */
export function getConfigValueDisplay(value: string): ConfigValueDisplay {
  if (value === "—" || value.trim() === "") {
    return { kind: "text", text: value || "—" };
  }

  const mappings = parseFieldMappings(value);
  if (mappings !== null) {
    if (mappings.length === 0) return { kind: "empty" };
    return { kind: "mappings", mappings };
  }

  if (looksLikeJson(value)) {
    try {
      const parsed = JSON.parse(value.trim());
      return { kind: "json", text: JSON.stringify(parsed) };
    } catch {
      return { kind: "text", text: value };
    }
  }

  return { kind: "text", text: value };
}
