import type { InvokeParamDef } from "../integrations/types.js";

export interface ResolvedInvokeParam {
  key: string;
  label: string;
  type: InvokeParamDef["type"];
  required: boolean;
  placeholder?: string;
}

const EMAIL_HINT =
  /\b(email|e-mail|work email|employee email|useremail|user email|by email)\b/i;

/** Infer invoke payload fields from flow name / label when not explicitly configured. */
export function inferInvokeParams(
  flowName: string,
  label: string,
  description?: string,
  explicit?: InvokeParamDef[]
): ResolvedInvokeParam[] {
  const fromConfig = (explicit ?? []).map(normalizeParam);
  if (fromConfig.length > 0) return dedupeParams(fromConfig);

  const text = `${flowName} ${label} ${description ?? ""}`;
  const inferred: ResolvedInvokeParam[] = [];

  if (EMAIL_HINT.test(text)) {
    inferred.push({
      key: inferEmailPayloadKey(text),
      label: "Work email",
      type: "email",
      required: true,
      placeholder: "user@company.com",
    });
  }

  if (/\badjust\b.*\btime\s*off\b/i.test(text) || /\balternative timeoff\b/i.test(text)) {
    return dedupeParams([
      {
        key: "userEmail",
        label: "Work email",
        type: "email",
        required: true,
        placeholder: "user@company.com",
      },
      { key: "timeOffType", label: "Time off type", type: "text", required: true },
      { key: "date", label: "Date", type: "date", required: true },
      { key: "hours", label: "Hours", type: "number", required: true },
      { key: "reason", label: "Reason", type: "text", required: false },
    ]);
  }

  return dedupeParams(inferred);
}

function inferEmailPayloadKey(text: string): string {
  const lower = text.toLowerCase();
  if (lower.includes("useremail") || lower.includes("user email")) return "userEmail";
  if (lower.includes("work email")) return "workEmail";
  return "email";
}

function normalizeParam(p: InvokeParamDef): ResolvedInvokeParam {
  return {
    key: p.key,
    label: p.label,
    type: p.type,
    required: p.required !== false,
    placeholder: p.placeholder,
  };
}

function dedupeParams(params: ResolvedInvokeParam[]): ResolvedInvokeParam[] {
  const seen = new Set<string>();
  const out: ResolvedInvokeParam[] = [];
  for (const p of params) {
    if (seen.has(p.key)) continue;
    seen.add(p.key);
    out.push(p);
  }
  return out;
}

export function validateInvokeParams(
  defs: ResolvedInvokeParam[],
  values: Record<string, string>
): string | null {
  for (const def of defs) {
    const raw = values[def.key]?.trim() ?? "";
    if (def.required && !raw) {
      return `${def.label} is required`;
    }
    if (def.type === "email" && raw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
      return `${def.label} must be a valid email address`;
    }
    if (def.type === "number" && raw && Number.isNaN(Number(raw))) {
      return `${def.label} must be a number`;
    }
  }
  return null;
}

export function buildInvokePayload(
  defs: ResolvedInvokeParam[],
  values: Record<string, string>
): Record<string, string | number> {
  const payload: Record<string, string | number> = {};
  for (const def of defs) {
    const raw = values[def.key]?.trim();
    if (!raw) continue;
    payload[def.key] = def.type === "number" ? Number(raw) : raw;
  }
  return payload;
}
