export type HealthStatus = "green" | "yellow" | "red" | "grey";

export interface InstanceHealthRow {
  instanceId: string;
  customerId: string;
  customerName: string;
  customerExternalId: string;
  system: string;
  status: HealthStatus;
  affectedCount: number;
  lastActivityAt: string | null;
  issues24h: number;
  lastRefreshedAt: string;
}

export interface FlowInvokeParam {
  key: string;
  label: string;
  type: "email" | "text" | "number" | "date";
  required: boolean;
  placeholder?: string;
}

export type FlowActionKind = "run" | "view";

export type ResponseRenderer = "json" | "table" | "object";

export interface ResponseViewConfig {
  renderer: ResponseRenderer;
  dataPath?: string;
}

export interface FlowViewResult {
  renderer: ResponseRenderer;
  title: string;
  data: unknown;
}

export interface FlowStatus {
  key: string;
  label: string;
  type: "scheduled" | "event-driven" | "on-demand";
  lastSuccessAt: string | null;
  lastRunAt: string | null;
  nextRunAt: string | null;
  status: "ok" | "error" | "overdue" | "unknown";
  runDescription?: string;
  invokeParams?: FlowInvokeParam[];
  /** Config: support may trigger Run Now (false for webhook-only headwaters). */
  allowManualRun?: boolean;
  runnable?: boolean;
  invokeFlowName?: string;
  actionKind?: FlowActionKind;
  responseView?: ResponseViewConfig;
}

export interface AdditionalAction {
  id: string;
  label: string;
  description: string;
  invokeParams: FlowInvokeParam[];
  runnable: boolean;
  invokeFlowName?: string;
  actionKind?: FlowActionKind;
  responseView?: ResponseViewConfig;
  /** When set, invoke via POST /flows/:flowKey/run instead of /actions/:id/run. */
  flowKey?: string;
}

export type EntityType =
  | "USER"
  | "TIMEOFF"
  | "CLIENT"
  | "JOB"
  | "TASK"
  | "TIMESHEET";

export interface IssueDetail {
  type?: string;
  date?: string;
  atoType?: string;
  hours?: number;
  entityId?: string;
  message?: string;
  field?: string;
}

export interface ActiveIssue {
  entityId: string;
  entityDesc: string;
  entityType: EntityType;
  severity: "warn" | "error";
  code: string;
  message: string;
  failingSince: string;
  details?: IssueDetail[];
  flowKey?: string;
  flowLabel?: string;
  occurrenceCount?: number;
}

export interface ConfigVariableRow {
  key: string;
  value: string;
}

export interface ConfigGroup {
  id: string;
  label: string;
  variables: ConfigVariableRow[];
}

export interface InstanceDetail {
  instanceId: string;
  customerName: string;
  customerExternalId: string;
  system: string;
  flows: FlowStatus[];
  activeIssues: ActiveIssue[];
  additionalActions?: AdditionalAction[];
  configGroups: ConfigGroup[];
  lastRefreshedAt: string | null;
  lookbackDays?: number;
}
