import type { FlowStatus } from "./types.js";
import { relevantExecutionsForDef, type MonitoredFlowDef } from "./monitoredFlows.js";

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
  const relevant = relevantExecutionsForDef(def, executions);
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

  return {
    key: def.key,
    label: def.label,
    type: def.type,
    lastSuccessAt: lastSuccess?.startedAt ?? null,
    lastRunAt: lastRun?.startedAt ?? null,
    nextRunAt:
      def.type === "scheduled" && def.expectedIntervalMs && lastRun
        ? new Date(
            new Date(lastRun.startedAt).getTime() + def.expectedIntervalMs
          ).toISOString()
        : null,
    status,
  };
}
