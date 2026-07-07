import type { IntegrationModule } from "../integrations/types.js";
import type { ExecutionResultNode } from "../prismatic/executions.js";
import {
  fetchInstanceExecutionsForSnapshot,
  fetchRecentLogsForInstance,
} from "../prismatic/executions.js";
import type { FlowSchedule, InstanceFlowConfig } from "../prismatic/flowInvoke.js";
import { monitoredFlowsForModule } from "./monitoredFlows.js";
import { buildFlowStatus, resolveFlowTimingContext } from "./flowTiming.js";
import { issuesFromSupdashLogs } from "./supdashParser.js";
import type { ActiveIssue, ExecutionSnapshot, FlowStatus, InstanceSnapshot } from "./types.js";
import type { PrismaticInstanceRow } from "../prismatic/queries.js";

export interface SnapshotBuildOptions {
  /** Pages of execution history (default from caller). */
  maxExecPages?: number;
  /** Pages of instance logs to scan for [SUPDASH] lines. */
  maxSupdashLogPages?: number;
  /** How far back to query Prismatic (days). */
  lookbackDays?: number;
  /** Pre-fetched logs (skips fetch when provided, including empty array). */
  logs?: import("../prismatic/executions.js").LogNode[];
  flowConfigs?: InstanceFlowConfig[];
  schedulesByFlowName?: Map<string, FlowSchedule>;
}

function buildFlowStatuses(
  defs: ReturnType<typeof monitoredFlowsForModule>,
  executions: ExecutionResultNode[],
  flowConfigs: InstanceFlowConfig[] = [],
  schedulesByFlowName: Map<string, FlowSchedule> = new Map()
): FlowStatus[] {
  return defs.map((def) => {
    const timing = resolveFlowTimingContext(def, flowConfigs, schedulesByFlowName);
    return buildFlowStatus(def, executions, timing);
  });
}

function instanceLevelIssues(flows: FlowStatus[]): ActiveIssue[] {
  const issues: ActiveIssue[] = [];
  const now = new Date().toISOString();
  for (const f of flows) {
    if (f.status === "error") {
      issues.push({
        entityId: `flow:${f.key}`,
        entityDesc: f.label,
        entityType: "CLIENT",
        severity: "error",
        code: "FLOW_FAILURE",
        message: `Monitored flow "${f.label}" last run failed`,
        failingSince: f.lastRunAt ?? now,
      });
    } else if (f.status === "overdue") {
      issues.push({
        entityId: `flow:${f.key}`,
        entityDesc: f.label,
        entityType: "CLIENT",
        severity: "warn",
        code: "FLOW_OVERDUE",
        message: `Scheduled flow "${f.label}" has not succeeded within expected interval`,
        failingSince: f.lastSuccessAt ?? now,
      });
    }
  }
  return issues;
}

function mergeIssues(a: ActiveIssue[], b: ActiveIssue[]): ActiveIssue[] {
  const map = new Map<string, ActiveIssue>();
  for (const i of [...a, ...b]) map.set(i.entityId, i);
  return [...map.values()];
}

export async function buildSnapshotFromExecutions(
  row: PrismaticInstanceRow,
  mod: IntegrationModule,
  allExecutions: ExecutionResultNode[],
  options?: SnapshotBuildOptions
): Promise<InstanceSnapshot> {
  const headwaterDefs = monitoredFlowsForModule(mod);
  const lookbackDays = options?.lookbackDays ?? 1;
  let instanceExecutions = allExecutions.filter((e) => e.instance.id === row.id);

  if (
    options?.maxExecPages &&
    instanceExecutions.length > 0 &&
    allExecutions.length < options.maxExecPages * 50
  ) {
    const deeper = await fetchInstanceExecutionsForSnapshot(
      row.id,
      options.maxExecPages,
      lookbackDays
    );
    instanceExecutions = deeper.filter((e) => e.instance.id === row.id);
  }

  const flows = buildFlowStatuses(
    headwaterDefs,
    instanceExecutions,
    options?.flowConfigs ?? [],
    options?.schedulesByFlowName ?? new Map()
  );
  const flowIssues = instanceLevelIssues(flows);

  let supdashIssues: ActiveIssue[] = [];
  const logPages = options?.maxSupdashLogPages ?? 10;
  if (options?.logs) {
    supdashIssues = issuesFromSupdashLogs(options.logs);
  } else if (logPages > 0) {
    const logs = await fetchRecentLogsForInstance(row.id, logPages, lookbackDays);
    supdashIssues = issuesFromSupdashLogs(logs);
  }

  const activeIssues = mergeIssues(flowIssues, supdashIssues);

  const executions: ExecutionSnapshot[] = instanceExecutions.slice(0, 50).map((e) => ({
    id: e.id,
    flowName: e.flow.name,
    startedAt: e.startedAt,
    endedAt: e.endedAt,
    error: e.error,
  }));

  return {
    instanceId: row.id,
    customerId: row.customer.id,
    customerName: row.customer.name,
    customerExternalId: row.customer.externalId ?? "",
    system: row.integration.name,
    integrationId: row.integration.id,
    lastExecutedAt: row.lastExecutedAt,
    flows,
    activeIssues,
    executions,
    refreshedAt: new Date().toISOString(),
    lookbackDays,
  };
}
