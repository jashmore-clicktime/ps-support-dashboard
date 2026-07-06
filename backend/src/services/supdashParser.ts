import type { LogNode } from "../prismatic/executions.js";
import type { IssueDetail } from "../types/dashboard.js";
import type { ActiveIssue } from "./types.js";
import { asEntityType } from "./types.js";

const SUPDASH_PREFIX = "[SUPDASH]";
const MAX_DETAILS = 25;

export interface SupdashEvent {
  sev: "info" | "warn" | "error";
  entityType: string;
  code: string;
  entityId?: string;
  entityDesc?: string;
  msg?: string;
  details?: IssueDetail[];
  timestamp?: string;
}

function parseDetails(raw: unknown): IssueDetail[] | undefined {
  if (!Array.isArray(raw)) return undefined;

  const details: IssueDetail[] = [];
  for (const item of raw.slice(0, MAX_DETAILS)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const detail: IssueDetail = {
      type: stringOrUndefined(row.type ?? row.notificationType),
      date: stringOrUndefined(row.date),
      atoType: stringOrUndefined(row.atoType),
      hours: typeof row.hours === "number" ? row.hours : undefined,
      entityId: stringOrUndefined(row.entityId ?? row.entityID),
      message: stringOrUndefined(row.message ?? row.Message),
      field: stringOrUndefined(row.field ?? row.Field),
    };
    if (Object.values(detail).some((v) => v !== undefined)) {
      details.push(detail);
    }
  }
  return details.length ? details : undefined;
}

function stringOrUndefined(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

export function parseSupdashLine(message: string, timestamp?: string): SupdashEvent | null {
  const idx = message.indexOf(SUPDASH_PREFIX);
  if (idx < 0) return null;

  const jsonPart = message.slice(idx + SUPDASH_PREFIX.length).trim();
  try {
    const parsed = JSON.parse(jsonPart) as Record<string, unknown>;
    const entityId = (parsed.entityId ?? parsed.entityID) as string | undefined;
    const sev = parsed.sev as string | undefined;
    const entityType = parsed.entityType as string | undefined;
    const code = parsed.code as string | undefined;

    if (!sev || !entityType || !code) return null;
    if (sev !== "info" && sev !== "warn" && sev !== "error") return null;

    return {
      sev,
      entityType,
      code,
      entityId,
      entityDesc: parsed.entityDesc as string | undefined,
      msg: parsed.msg as string | undefined,
      details: parseDetails(parsed.details),
      timestamp,
    };
  } catch {
    return null;
  }
}

export function extractSupdashFromLogs(logs: LogNode[]): SupdashEvent[] {
  const events: SupdashEvent[] = [];
  for (const log of logs) {
    const ev = parseSupdashLine(log.message, log.timestamp);
    if (ev) events.push(ev);
  }
  return events;
}

/** Latest [SUPDASH] event per entityId; info clears warn/error for that entity. */
export function activeIssuesFromSupdashEvents(
  events: SupdashEvent[],
  maxIssues = 50
): ActiveIssue[] {
  const byEntity = new Map<string, SupdashEvent>();
  const sorted = [...events].sort(
    (a, b) =>
      new Date(a.timestamp ?? 0).getTime() - new Date(b.timestamp ?? 0).getTime()
  );

  for (const ev of sorted) {
    const id = ev.entityId ?? `${ev.entityType}:${ev.code}`;
    byEntity.set(id, ev);
  }

  const issues: ActiveIssue[] = [];
  for (const [, ev] of byEntity) {
    if (ev.sev === "info") continue;

    const entityId = ev.entityId ?? `${ev.entityType}:${ev.code}`;
    issues.push({
      entityId,
      entityDesc: ev.entityDesc ?? entityId,
      entityType: asEntityType(ev.entityType),
      severity: ev.sev,
      code: ev.code,
      message: ev.msg ?? ev.code,
      failingSince: ev.timestamp ?? new Date().toISOString(),
      details: ev.details,
    });
  }

  return issues
    .sort(
      (a, b) =>
        new Date(b.failingSince).getTime() - new Date(a.failingSince).getTime()
    )
    .slice(0, maxIssues);
}

export function issuesFromSupdashLogs(logs: LogNode[], maxIssues = 50): ActiveIssue[] {
  return activeIssuesFromSupdashEvents(extractSupdashFromLogs(logs), maxIssues);
}
