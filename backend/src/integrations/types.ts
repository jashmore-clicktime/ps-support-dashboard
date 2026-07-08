/** Functional area for support-facing config grouping (legacy mock data). */
export type ConfigFunctionGroup = "userProvisioning" | "timeOff";

export type InvokeParamType = "email" | "text" | "number" | "date";

export interface InvokeParamDef {
  key: string;
  label: string;
  type: InvokeParamType;
  required?: boolean;
  placeholder?: string;
}

export type FlowActionKind = "run" | "view";

export type DetailSection = "primary" | "support";

export type ResponseRenderer = "json" | "table" | "object";

export interface ResponseViewConfig {
  renderer: ResponseRenderer;
  /** Dot path into parsed JSON body; omit for the full response. */
  dataPath?: string;
}

export interface IntegrationModule {
  /** Prismatic `integration.name` this module applies to (any deployed version). */
  integrationName: string;
  displayName?: string;
  /** Timer-driven headwaters — may set `monitorHealth: false` to show on detail only. */
  scheduledFlows: MonitoredFlowRef[];
  /** App webhook headwaters. */
  appWebhookFlows: MonitoredFlowRef[];
  /** NeverSchedule / manual flows support can trigger (detail page only, not overview health). */
  onDemandFlows?: MonitoredFlowRef[];
  /** Flows surfaced under Additional Actions (not monitored for health). */
  additionalActions?: AdditionalActionDef[];
  /** Config variable keys to hide (connections / credentials page). */
  excludedConfigKeys: string[];
}

export interface MonitoredFlowRef {
  /** Stable id for API routes, e.g. `timeoff-sync`. */
  key: string;
  match: string;
  label: string;
  /** @deprecated Schedules are read from the instance's deployed integration. */
  cron?: string;
  /** When false, flow appears on the detail page but not in overview health. Default true. */
  monitorHealth?: boolean;
  /**
   * Show Run Now on the detail page. Default false for `appWebhookFlows` (webhook
   * payload would be stale); default true for scheduled and on-demand flows.
   */
  allowManualRun?: boolean;
  /** Prismatic flow name match to invoke on Run Now; defaults to `match`. */
  runMatch?: string;
  runDescription?: string;
  /** Explicit invoke payload fields; merged with inferred params from flow name. */
  runParams?: InvokeParamDef[];
  /**
   * Sub-flow names (substring match) whose executions indicate activity for this
   * dashboard flow (last / next run). Headwaters often finish while child flows run on.
   */
  activityFlows?: string[];
  /** Default `run`. `view` shows the webhook JSON response in a modal. */
  actionKind?: FlowActionKind;
  responseView?: ResponseViewConfig;
  /**
   * Instance detail placement. Default: `primary` for scheduled/event flows,
   * `support` for on-demand flows (shown as Additional Support Actions tiles).
   */
  detailSection?: DetailSection;
}

export interface AdditionalActionDef {
  id: string;
  label: string;
  match: string;
  description: string;
  params?: InvokeParamDef[];
  actionKind?: FlowActionKind;
  responseView?: ResponseViewConfig;
}
