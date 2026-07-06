import type { IntegrationModule } from "../integrations/types.js";

export interface RawConfigVariable {
  key: string;
  value: string | null;
  dataType?: string | null;
  description?: string | null;
}

export interface ConfigVariableRow {
  key: string;
  value: string;
}

export interface ConfigGroup {
  /** Entity slug, e.g. "users", "timeoff", "accrual", or "general". */
  id: string;
  label: string;
  variables: ConfigVariableRow[];
}

/** Canonical slug for a prefix entity token (USERS, TIMEOFF, ACCRUAL, …). */
export function normalizeEntityToken(token: string): string {
  const t = token.toUpperCase();
  const aliases: Record<string, string> = {
    USER: "users",
    USERS: "users",
    TIMEOFF: "timeoff",
    ACCRUAL: "accrual",
    ACCRUALS: "accrual",
    CLIENT: "clients",
    CLIENTS: "clients",
    JOB: "jobs",
    JOBS: "jobs",
    TASK: "tasks",
    TASKS: "tasks",
    TIMESHEET: "timesheets",
    TIMESHEETS: "timesheets",
  };
  return aliases[t] ?? token.toLowerCase();
}

/** Leading config prefix in descriptions, e.g. `USERS-ADVANCED:` or `ACCRUAL-INTERNAL`. */
export function parseConfigPrefix(description: string | null | undefined): {
  entity: string | null;
  variant: string | null;
  raw: string | null;
} {
  const d = (description ?? "").trim();
  const m = d.match(/^([A-Z0-9_-]+)-([A-Z0-9_-]+)(?::|\s|$)/i);
  if (!m) return { entity: null, variant: null, raw: null };
  const entity = m[1].toUpperCase();
  const variant = m[2].toUpperCase();
  return { entity, variant, raw: `${entity}-${variant}` };
}

function isInternal(description: string | null | undefined): boolean {
  const { raw } = parseConfigPrefix(description);
  if (raw?.includes("INTERNAL")) return true;
  const d = (description ?? "").trim().toUpperCase();
  return d.startsWith("INTERNAL");
}

/** Connection / credential pages — vars are excluded from support config view. */
function isExcludedConfigPage(pageName: string): boolean {
  return /^(configuration|connections?|credentials?|setup|authentication)$/i.test(
    pageName.trim()
  );
}

/** Split camelCase / snake_case for keyword matching, e.g. `TimeOffSync` → `time off sync`. */
function normalizeForEntityMatch(text: string): string {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase();
}

/**
 * Infer entity slug from any label — config page title, variable key, etc.
 * Integration-agnostic keyword heuristics; more specific patterns first.
 */
export function inferEntityFromText(text: string): string | null {
  const n = normalizeForEntityMatch(text);
  if (/\btime\s*off|\btimeoff|\bpto\b|\bleave\b/.test(n)) return "timeoff";
  if (/\baccrual/.test(n)) return "accrual";
  if (
    /\buser|\bpeople|\bemployee|\bprovision|\bapprover|\bdivision|\bemployment|\bdeactiv|\bactiv|\brole\b/.test(
      n
    )
  ) {
    return "users";
  }
  if (/\bclient/.test(n)) return "clients";
  if (/\bjob\b/.test(n)) return "jobs";
  if (/\btask/.test(n)) return "tasks";
  if (/\btimesheet/.test(n)) return "timesheets";
  return null;
}

function slugifyPageName(pageName: string): string {
  return pageName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function titleCase(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

function labelForEntitySlug(slug: string): string {
  const labels: Record<string, string> = {
    users: "User Provisioning",
    timeoff: "Time Off",
    accrual: "Accrual",
    clients: "Clients",
    jobs: "Jobs",
    tasks: "Tasks",
    timesheets: "Timesheets",
    general: "General",
  };
  return labels[slug] ?? titleCase(slug.replace(/-/g, " "));
}

/**
 * Resolve entity group for a config variable:
 * 1. Config page title (entity keywords in page name)
 * 2. Description prefix entity token (ENTITY-VARIANT)
 * 3. Variable key (entity keywords in var name)
 * 4. Config page slug for cross-cutting pages (e.g. Notifications)
 * 5. General
 */
function resolveGroup(
  varKey: string,
  description: string | null | undefined,
  pageName: string | undefined
): { groupId: string; label: string } | null {
  if (pageName && isExcludedConfigPage(pageName)) return null;

  if (pageName) {
    const entityFromPage = inferEntityFromText(pageName);
    if (entityFromPage) {
      return { groupId: entityFromPage, label: pageName.trim() };
    }
  }

  const { entity } = parseConfigPrefix(description);
  if (entity) {
    const groupId = normalizeEntityToken(entity);
    return { groupId, label: labelForEntitySlug(groupId) };
  }

  const entityFromKey = inferEntityFromText(varKey);
  if (entityFromKey) {
    return { groupId: entityFromKey, label: labelForEntitySlug(entityFromKey) };
  }

  if (pageName) {
    const slug = slugifyPageName(pageName);
    return { groupId: slug, label: pageName.trim() };
  }

  return { groupId: "general", label: "General" };
}

/** Build config-var key → config page name from integration `configPages` JSON. */
export function parseConfigPageKeyMap(
  configPagesJson: string | unknown
): Record<string, string> {
  const pages = (
    typeof configPagesJson === "string"
      ? JSON.parse(configPagesJson)
      : configPagesJson
  ) as Array<{
    name: string;
    elements?: Array<{ type: string; value: string }>;
  }>;
  const map: Record<string, string> = {};
  for (const page of pages ?? []) {
    for (const el of page.elements ?? []) {
      if (el.type === "configVar" && el.value) {
        map[el.value] = page.name;
      }
    }
  }
  return map;
}

function isConnection(dataType: string | null | undefined): boolean {
  return (dataType ?? "").toLowerCase() === "connection";
}

export function formatConfigValue(
  value: string | null,
  dataType?: string | null
): string {
  if (value == null || value.trim() === "") return "—";
  if (isConnection(dataType)) return "Connected";
  const lower = value.trim().toLowerCase();
  if (lower === "true") return "Yes";
  if (lower === "false") return "No";
  const trimmed = value.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      JSON.parse(trimmed);
      return trimmed;
    } catch {
      return value;
    }
  }
  return value;
}

export function buildConfigGroups(
  mod: IntegrationModule,
  vars: RawConfigVariable[],
  configPageByKey: Record<string, string> = {}
): ConfigGroup[] {
  const excludedKeys = new Set(mod.excludedConfigKeys);
  const buckets = new Map<
    string,
    { label: string; variables: ConfigVariableRow[] }
  >();
  const seen = new Set<string>();

  for (const v of vars) {
    if (seen.has(v.key)) continue;
    if (excludedKeys.has(v.key)) continue;
    if (isInternal(v.description)) continue;
    if (isConnection(v.dataType)) continue;

    const pageName = configPageByKey[v.key];
    const resolved = resolveGroup(v.key, v.description, pageName);
    if (!resolved) continue;

    const { groupId, label } = resolved;

    if (!buckets.has(groupId)) {
      buckets.set(groupId, { label, variables: [] });
    }
    buckets.get(groupId)!.variables.push({
      key: v.key,
      value: formatConfigValue(v.value, v.dataType),
    });
    seen.add(v.key);
  }

  const sortVars = (a: ConfigVariableRow, b: ConfigVariableRow) =>
    a.key.localeCompare(b.key);

  return [...buckets.entries()]
    .map(([id, { label, variables }]) => ({
      id,
      label,
      variables: variables.sort(sortVars),
    }))
    .sort((a, b) => {
      if (a.id === "general") return 1;
      if (b.id === "general") return -1;
      return a.label.localeCompare(b.label);
    });
}
