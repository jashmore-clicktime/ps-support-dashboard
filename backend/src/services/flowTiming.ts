import type { FlowStatus } from "./types.js";
import {
  nextCronRun,
  timingExecutionsForDef,
  type MonitoredFlowDef,
} from "./monitoredFlows.js";

export function buildFlowStatus(
  def: MonitoredFlowDef,
  executions: Array<{
    startedAt: string;
    error: string | null;
    flowName?: string;
    flow?: { name: string };
  }>,
  now = Date.now()
): FlowStatus {
  const relevant = timingExecutionsForDef(def, executions);
  const lastRun = relevant[0] ?? null;
  const lastSuccess = relevant.find((e) => !e.error) ?? null;

  let status: FlowStatus["status"] = "unknown";
  if (lastRun) {
    if (lastRun.error && !lastSuccess) status = "error";
    else if (
      lastRun.error &&
      lastSuccess &&
      new Date(lastSuccess.startedAt).getTime() < new Date(lastRun.startedAt).getTime()
    ) {
      status = "error";
    } else if (def.type === "scheduled" && def.expectedIntervalMs && lastRun) {
      const age = now - new Date(lastRun.startedAt).getTime();
      status = age > def.expectedIntervalMs * 1.25 ? "overdue" : "ok";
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
    if (def.cron) {
      const next = nextCronRun(def.cron, lastRunAt);
      nextRunAt = next?.toISOString() ?? null;
    } else if (def.expectedIntervalMs) {
      nextRunAt = new Date(lastRunAt.getTime() + def.expectedIntervalMs).toISOString();
    }
  } else if (def.type === "scheduled" && def.cron) {
    const next = nextCronRun(def.cron, new Date(now));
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
