import type { FlowSchedule, InstanceFlowConfig } from "../prismatic/flowInvoke.js";
import {
  cronToIntervalMs,
  flowMatches,
  nextCronRun,
  timingExecutionsForDef,
  type MonitoredFlowDef,
} from "./monitoredFlows.js";
import type { FlowStatus } from "./types.js";

export interface FlowTimingContext {
  cron?: string;
  expectedIntervalMs?: number;
  /** Prismatic instance flow config — authoritative when execution history is sparse. */
  flowConfigLastRunAt?: string | null;
}

export function resolveFlowTimingContext(
  def: MonitoredFlowDef,
  flowConfigs: InstanceFlowConfig[],
  schedulesByFlowName: Map<string, FlowSchedule>
): FlowTimingContext {
  const config = flowConfigs.find((c) => flowMatches(c.flowName, def.flowNameMatch));
  let cron: string | undefined;
  for (const sched of schedulesByFlowName.values()) {
    if (flowMatches(sched.flowName, def.flowNameMatch)) {
      cron = sched.cron;
      break;
    }
  }
  return {
    cron,
    expectedIntervalMs: cron ? cronToIntervalMs(cron) : undefined,
    flowConfigLastRunAt: config?.lastExecutedAt ?? null,
  };
}

export function buildFlowStatus(
  def: MonitoredFlowDef,
  executions: Array<{
    startedAt: string;
    error: string | null;
    flowName?: string;
    flow?: { name: string };
  }>,
  context?: FlowTimingContext,
  now = Date.now()
): FlowStatus {
  const relevant = timingExecutionsForDef(def, executions);
  let lastRun = relevant[0] ?? null;
  const lastSuccess = relevant.find((e) => !e.error) ?? null;

  if (!lastRun && context?.flowConfigLastRunAt && def.type === "scheduled") {
    lastRun = { startedAt: context.flowConfigLastRunAt, error: null };
  }

  const cron = context?.cron;
  const expectedIntervalMs = context?.expectedIntervalMs;

  let status: FlowStatus["status"] = "unknown";
  if (lastRun) {
    if (lastRun.error && !lastSuccess) status = "error";
    else if (
      lastRun.error &&
      lastSuccess &&
      new Date(lastSuccess.startedAt).getTime() < new Date(lastRun.startedAt).getTime()
    ) {
      status = "error";
    } else if (def.type === "scheduled" && expectedIntervalMs && lastRun) {
      const age = now - new Date(lastRun.startedAt).getTime();
      status = age > expectedIntervalMs * 1.25 ? "overdue" : "ok";
    } else if (lastSuccess) {
      status = "ok";
    } else if (lastRun.error) {
      status = "error";
    } else {
      status = "ok";
    }
  }

  let nextRunAt: string | null = null;
  if (def.type === "scheduled" && lastRun) {
    const lastRunAt = new Date(lastRun.startedAt);
    if (cron) {
      const next = nextCronRun(cron, lastRunAt);
      nextRunAt = next?.toISOString() ?? null;
    } else if (expectedIntervalMs) {
      nextRunAt = new Date(lastRunAt.getTime() + expectedIntervalMs).toISOString();
    }
  } else if (def.type === "scheduled" && cron) {
    const next = nextCronRun(cron, new Date(now));
    nextRunAt = next?.toISOString() ?? null;
  }

  return {
    key: def.key,
    label: def.label,
    type: def.type,
    lastSuccessAt: lastSuccess?.startedAt ?? null,
    lastRunAt: lastRun?.startedAt ?? null,
    nextRunAt,
    status,
  };
}
