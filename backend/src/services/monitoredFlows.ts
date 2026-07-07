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
  /** Cron schedule for scheduled flows (used to compute next run). */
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
    expectedIntervalMs:
      type === "scheduled" && f.cron ? cronToIntervalMs(f.cron) : undefined,
    cron: type === "scheduled" ? f.cron : undefined,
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
  return flowName.includes(match) || flowName === match;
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
 * Executions used for scheduled last/next run — headwater timer only, not child flows.
 * Child activity can continue for hours after the timer fires.
 */
export function scheduleTimingExecutionsForDef<
  T extends { startedAt: string; flowName?: string; flow?: { name: string } },
>(def: MonitoredFlowDef, executions: T[]): T[] {
  return executions
    .filter((e) => flowMatches(executionFlowName(e), def.flowNameMatch))
    .sort(
      (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
}

/** Pick execution list for last/next run display and overdue checks. */
export function timingExecutionsForDef<
  T extends { startedAt: string; flowName?: string; flow?: { name: string } },
>(def: MonitoredFlowDef, executions: T[]): T[] {
  if (def.type === "scheduled") {
    return scheduleTimingExecutionsForDef(def, executions);
  }
  return relevantExecutionsForDef(def, executions);
}

/** Rough interval from common cron patterns (BambooHR TimeOff: every 3h). */
export function cronToIntervalMs(cron: string): number {
  const parts = cron.trim().split(/\s+/);
  if (parts.length < 5) return 3 * 60 * 60 * 1000;
  const hourField = parts[1];
  const m = hourField.match(/^\*\/(\d+)$/);
  if (m) return Number(m[1]) * 60 * 60 * 1000;
  return 3 * 60 * 60 * 1000;
}

/** Next scheduled run for common 5-field cron (minute hour dom month dow). UTC. */
export function nextCronRun(cron: string, after = new Date()): Date | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length < 5) return null;

  const minute = parts[0] === "*" ? 0 : Number(parts[0]);
  if (!Number.isFinite(minute)) return null;

  const hourField = parts[1];
  const stepMatch = hourField.match(/^\*\/(\d+)$/);
  if (!stepMatch) return null;

  const step = Number(stepMatch[1]);
  if (!Number.isFinite(step) || step <= 0 || step > 24 || 24 % step !== 0) return null;

  const validHours: number[] = [];
  for (let h = 0; h < 24; h += step) validHours.push(h);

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
