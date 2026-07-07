import type { IntegrationModule, MonitoredFlowRef, ResponseViewConfig } from "../integrations/types.js";
import type { DetailSection, FlowActionKind } from "../integrations/types.js";

export type FlowDisplayType = "scheduled" | "event-driven" | "on-demand";

export interface MonitoredFlowDef {
  key: string;
  label: string;
  flowNameMatch: string;
  type: FlowDisplayType;
  runMatch: string;
  runDescription?: string;
  runParams?: import("../integrations/types.js").InvokeParamDef[];
  /** Expected interval between successful runs (ms); scheduled flows only. */
  expectedIntervalMs?: number;
  /** Cron schedule — populated from the instance's deployed integration, not module config. */
  cron?: string;
  monitorHealth: boolean;
  allowManualRun: boolean;
  /** Flow name patterns used to infer last / next run from execution history. */
  activityFlows: string[];
  actionKind: FlowActionKind;
  responseView?: ResponseViewConfig;
  detailSection: DetailSection;
}

function resolveActivityFlows(
  f: MonitoredFlowRef,
  type: FlowDisplayType,
  flowNameMatch: string,
  runMatch: string
): string[] {
  if (f.activityFlows?.length) return f.activityFlows;
  if (type === "on-demand") return [runMatch];
  return [flowNameMatch];
}

function defaultDetailSection(type: FlowDisplayType): DetailSection {
  return type === "on-demand" ? "support" : "primary";
}

function refToDef(
  f: MonitoredFlowRef,
  type: FlowDisplayType,
  monitorHealthDefault: boolean,
  allowManualRunDefault: boolean
): MonitoredFlowDef {
  const monitorHealth = f.monitorHealth ?? monitorHealthDefault;
  const flowNameMatch = f.match;
  const runMatch = f.runMatch ?? f.match;
  return {
    key: f.key,
    label: f.label,
    flowNameMatch,
    runMatch,
    runDescription: f.runDescription,
    runParams: f.runParams,
    type,
    monitorHealth,
    allowManualRun: f.allowManualRun ?? allowManualRunDefault,
    activityFlows: resolveActivityFlows(f, type, flowNameMatch, runMatch),
    actionKind: f.actionKind ?? "run",
    responseView: f.responseView,
    detailSection: f.detailSection ?? defaultDetailSection(type),
  };
}

/** All flows shown on the instance detail page with Run Now. */
export function triggerableFlowsForModule(mod: IntegrationModule): MonitoredFlowDef[] {
  const flows: MonitoredFlowDef[] = [];
  for (const f of mod.scheduledFlows) {
    flows.push(refToDef(f, "scheduled", true, true));
  }
  for (const f of mod.appWebhookFlows) {
    flows.push(refToDef(f, "event-driven", true, false));
  }
  for (const f of mod.onDemandFlows ?? []) {
    flows.push(refToDef(f, "on-demand", false, true));
  }
  return flows;
}

/** Headwaters used for overview health and flow failure/overdue issues. */
export function monitoredFlowsForModule(mod: IntegrationModule): MonitoredFlowDef[] {
  return triggerableFlowsForModule(mod).filter((f) => f.monitorHealth);
}

export function flowMatches(flowName: string, match: string): boolean {
  if (flowName === match) return true;
  if (!flowName.includes(match)) return false;

  // Reject prefix collisions like "…Employee" matching "…Employees".
  if (flowName.startsWith(match)) {
    const rest = flowName.slice(match.length);
    if (!rest) return true;
    if (/[A-Za-z]$/.test(match) && /^[a-z]/.test(rest)) return false;
    return true;
  }

  return true;
}

export function executionFlowName(ex: {
  flowName?: string;
  flow?: { name: string };
}): string {
  return ex.flowName ?? ex.flow?.name ?? "";
}

/** Executions for a dashboard flow, newest first. */
export function relevantExecutionsForDef<
  T extends { startedAt: string; flowName?: string; flow?: { name: string } },
>(def: MonitoredFlowDef, executions: T[]): T[] {
  return executions
    .filter((e) =>
      def.activityFlows.some((pattern) => flowMatches(executionFlowName(e), pattern))
    )
    .sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
}

/**
 * Executions used for last/next run — headwater only, not child flows.
 * Child flows (e.g. Map External Employee) run from many triggers and would
 * misreport webhook / timer last-run times.
 */
export function headwaterTimingExecutionsForDef<
  T extends { startedAt: string; flowName?: string; flow?: { name: string } },
>(def: MonitoredFlowDef, executions: T[]): T[] {
  return executions
    .filter((e) => flowMatches(executionFlowName(e), def.flowNameMatch))
    .sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
}

/** @deprecated use headwaterTimingExecutionsForDef */
export const scheduleTimingExecutionsForDef = headwaterTimingExecutionsForDef;

/** Pick execution list for last/next run display and overdue checks. */
export function timingExecutionsForDef<
  T extends { startedAt: string; flowName?: string; flow?: { name: string } },
>(def: MonitoredFlowDef, executions: T[]): T[] {
  if (def.type === "scheduled" || def.type === "event-driven") {
    return headwaterTimingExecutionsForDef(def, executions);
  }
  return relevantExecutionsForDef(def, executions);
}

/** Rough interval from common cron patterns. */
export function cronToIntervalMs(cron: string): number {
  const parts = cron.trim().split(/\s+/);
  if (parts.length < 5) return 3 * 60 * 60 * 1000;
  const hourField = parts[1];
  const stepMatch = hourField.match(/^\*\/(\d+)$/);
  if (stepMatch) return Number(stepMatch[1]) * 60 * 60 * 1000;
  if (hourField.includes(",")) {
    const hours = hourField
      .split(",")
      .map(Number)
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
    if (hours.length >= 2) {
      let minGap = 24;
      for (let i = 1; i < hours.length; i++) minGap = Math.min(minGap, hours[i] - hours[i - 1]);
      minGap = Math.min(minGap, 24 - hours[hours.length - 1] + hours[0]);
      return minGap * 60 * 60 * 1000;
    }
  }
  const single = Number(hourField);
  if (Number.isFinite(single)) return 24 * 60 * 60 * 1000;
  return 3 * 60 * 60 * 1000;
}

/** Next scheduled run for common 5-field cron (minute hour dom month dow). UTC. */
export function nextCronRun(cron: string, after = new Date()): Date | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length < 5) return null;

  const minute = parts[0] === "*" ? 0 : Number(parts[0]);
  if (!Number.isFinite(minute)) return null;

  const hourField = parts[1];
  let validHours: number[] = [];

  const stepMatch = hourField.match(/^\*\/(\d+)$/);
  if (stepMatch) {
    const step = Number(stepMatch[1]);
    if (!Number.isFinite(step) || step <= 0) return null;
    for (let h = 0; h < 24; h += step) validHours.push(h);
  } else if (hourField.includes(",")) {
    validHours = hourField
      .split(",")
      .map(Number)
      .filter((n) => Number.isFinite(n) && n >= 0 && n < 24);
  } else if (hourField === "*") {
    validHours = Array.from({ length: 24 }, (_, i) => i);
  } else {
    const h = Number(hourField);
    if (!Number.isFinite(h) || h < 0 || h >= 24) return null;
    validHours = [h];
  }

  if (validHours.length === 0) return null;
  validHours.sort((a, b) => a - b);

  const afterMs = after.getTime();
  for (let dayOffset = 0; dayOffset < 3; dayOffset++) {
    for (const h of validHours) {
      const d = new Date(after);
      d.setUTCDate(after.getUTCDate() + dayOffset);
      d.setUTCHours(h, minute, 0, 0);
      if (d.getTime() > afterMs) return d;
    }
  }
  return null;
}
