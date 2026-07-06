import type {
  ActiveIssue,
  AdditionalAction,
  ConfigGroup,
  EntityType,
  FlowInvokeParam,
  FlowStatus,
  FlowViewResult,
  InstanceDetail,
  IssueDetail,
} from "../types/dashboard.js";

export type {
  ActiveIssue,
  AdditionalAction,
  ConfigGroup,
  EntityType,
  FlowInvokeParam,
  FlowStatus,
  FlowViewResult,
  InstanceDetail,
  IssueDetail,
};

export interface ExecutionSnapshot {
  id: string;
  flowName: string;
  startedAt: string;
  endedAt: string | null;
  error: string | null;
}

export interface InstanceSnapshot {
  instanceId: string;
  customerId: string;
  customerName: string;
  customerExternalId: string;
  system: string;
  integrationId: string;
  lastExecutedAt: string | null;
  flows: FlowStatus[];
  activeIssues: ActiveIssue[];
  executions: ExecutionSnapshot[];
  refreshedAt: string;
  lookbackDays: number;
}

export function asEntityType(raw: string): EntityType {
  const upper = raw.toUpperCase();
  if (upper.includes("TIMEOFF")) return "TIMEOFF";
  if (upper.includes("TIMESHEET")) return "TIMESHEET";
  if (upper.includes("USER")) return "USER";
  const allowed: EntityType[] = ["USER", "TIMEOFF", "CLIENT", "JOB", "TASK", "TIMESHEET"];
  return allowed.includes(upper as EntityType) ? (upper as EntityType) : "CLIENT";
}

/** Issues whose failingSince falls within the trailing window. */
export function issuesWithinWindow(
  issues: ActiveIssue[],
  windowMs = 24 * 60 * 60 * 1000,
  now = Date.now()
): ActiveIssue[] {
  const since = now - windowMs;
  return issues.filter((i) => new Date(i.failingSince).getTime() >= since);
}

export function issuesWithinDays(issues: ActiveIssue[], days: number, now = Date.now()): ActiveIssue[] {
  return issuesWithinWindow(issues, days * 24 * 60 * 60 * 1000, now);
}
