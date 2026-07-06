import type { IntegrationModule, MonitoredFlowRef, ResponseViewConfig } from "../integrations/types.js";
import type { FlowActionKind } from "../integrations/types.js";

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
  monitorHealth: boolean;
  allowManualRun: boolean;
  /** Flow name patterns used to infer last / next run from execution history. */
  activityFlows: string[];
  actionKind: FlowActionKind;
  responseView?: ResponseViewConfig;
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

/** Rough interval from common cron patterns (BambooHR TimeOff: every 3h). */
function cronToIntervalMs(cron: string): number {
  const parts = cron.trim().split(/\s+/);
  if (parts.length < 5) return 3 * 60 * 60 * 1000;
  const hourField = parts[1];
  const m = hourField.match(/^\*\/(\d+)$/);
  if (m) return Number(m[1]) * 60 * 60 * 1000;
  return 3 * 60 * 60 * 1000;
}
