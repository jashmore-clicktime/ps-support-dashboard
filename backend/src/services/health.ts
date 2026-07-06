import type { HealthStatus } from "../types.js";
import type { ActiveIssue, FlowStatus } from "./types.js";

export function worstHealth(flows: FlowStatus[], issues: ActiveIssue[]): HealthStatus {
  const flowBad = flows.some((f) => f.status === "error" || f.status === "overdue");
  const hasErrorIssue = issues.some((i) => i.severity === "error");
  const hasWarnIssue = issues.some((i) => i.severity === "warn");

  if (flowBad || hasErrorIssue) return "red";
  if (hasWarnIssue) return "yellow";

  const allFlowsUnknown = flows.length > 0 && flows.every((f) => f.status === "unknown");
  if (allFlowsUnknown) return "grey";
  if (flows.every((f) => f.status === "ok")) return "green";
  return "green";
}

export function activeIssueCount(issues: ActiveIssue[]): number {
  return issues.length;
}
