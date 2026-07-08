import type {
  ActiveIssue,
  AdditionalAction,
  ConfigGroup,
  FlowInvokeParam,
  FlowStatus,
  InstanceDetail,
} from "../types/dashboard.js";

function minutesAgo(min: number) {
  return new Date(Date.now() - min * 60_000).toISOString();
}
function minutesFromNow(min: number) {
  return new Date(Date.now() + min * 60_000).toISOString();
}

function sampleConfigGroups(opts: {
  nameFormat?: string;
  timeOffDisabled?: boolean;
  earliestTimeOffDate?: string | null;
  syncDaysBack?: number;
  syncDaysForward?: number;
  notificationEmail?: string | null;
  customFields?: string;
}): ConfigGroup[] {
  return [
    {
      id: "users",
      label: "User Provisioning",
      variables: [
        { key: "User Name Format", value: opts.nameFormat ?? "First Last" },
        { key: "User Role", value: "Employee" },
        { key: "Custom People Fields", value: opts.customFields ?? "[]" },
        {
          key: "Notification Email Address",
          value: opts.notificationEmail ?? "—",
        },
      ],
    },
    {
      id: "timeoff",
      label: "Time Off",
      variables: [
        {
          key: "Disable TimeOff Sync",
          value: opts.timeOffDisabled ? "Yes" : "No",
        },
        {
          key: "Earliest TimeOff Date",
          value: opts.earliestTimeOffDate ?? "—",
        },
        { key: "Sync Days Back", value: String(opts.syncDaysBack ?? 90) },
        { key: "Sync Days Forward", value: String(opts.syncDaysForward ?? 365) },
      ],
    },
  ];
}

const MOCK_EMAIL_PARAM: FlowInvokeParam = {
  key: "email",
  label: "Work email",
  type: "email",
  required: true,
  placeholder: "user@company.com",
};

const MOCK_ID_PARAM: FlowInvokeParam = {
  key: "id",
  label: "BambooHR employee ID",
  type: "text",
  required: true,
  placeholder: "123",
};

function mockTriggerableFlows(
  overrides: Partial<Record<string, Partial<FlowStatus>>> = {}
): FlowStatus[] {
  const defs: Array<Omit<FlowStatus, "lastSuccessAt" | "lastRunAt" | "nextRunAt" | "status"> & {
    status?: FlowStatus["status"];
    lastSuccessAt?: string | null;
    lastRunAt?: string | null;
    nextRunAt?: string | null;
  }> = [
    {
      key: "employee-sync",
      label: "Sync All Employees",
      type: "on-demand",
      runDescription: "Run a full employee sync now.",
      invokeFlowName: "Sync External Employees",
    },
    {
      key: "timeoff-sync",
      label: "Sync TimeOff For All Employees",
      type: "scheduled",
      runDescription: "Run the scheduled timeoff sync now.",
      invokeFlowName: "On Timer Sync External TimeOff",
    },
    {
      key: "user-event",
      label: "Employee Event",
      type: "event-driven",
      allowManualRun: false,
      runDescription:
        "Fires when BambooHR sends employee create/update webhooks — not manually runnable.",
      invokeFlowName: "On BHR New or Updated Employees",
    },
    {
      key: "force-sync-employee",
      label: "Force: Sync Employee",
      type: "on-demand",
      invokeParams: [MOCK_ID_PARAM],
      runDescription: "Re-sync one employee by BambooHR employee ID.",
      invokeFlowName: "Force: Sync Employee",
    },
    {
      key: "force-sync-employee-timeoff",
      label: "Force: Sync Employee TimeOff",
      type: "on-demand",
      invokeParams: [MOCK_EMAIL_PARAM],
      runDescription: "Re-sync timeoff for one employee by work email.",
      invokeFlowName: "Force: Sync Employee TimeOff",
    },
    {
      key: "util-get-bhr-employee",
      label: "View BHR Employee",
      type: "on-demand",
      invokeParams: [MOCK_EMAIL_PARAM],
      runDescription: "View employee data from BambooHR for troubleshooting.",
      invokeFlowName: "Util: Get BHR Employee",
      actionKind: "view" as const,
      responseView: { renderer: "json" as const, dataPath: "data" },
    },
    {
      key: "util-get-bhr-timeoff",
      label: "View BHR TimeOff",
      type: "on-demand",
      invokeParams: [MOCK_EMAIL_PARAM],
      runDescription: "View timeoff data from BambooHR for troubleshooting.",
      invokeFlowName: "Util: Get BHR TimeOff",
      actionKind: "view" as const,
      responseView: { renderer: "json" as const, dataPath: "data" },
    },
    {
      key: "util-get-user-mappings",
      label: "View User Mappings",
      type: "on-demand",
      runDescription: "List PrEntityMapping USER rows for this account.",
      invokeFlowName: "Util: Get User Mappings",
      actionKind: "view" as const,
      responseView: { renderer: "table" as const },
    },
    {
      key: "util-test-bhr-connection",
      label: "Test BambooHR Connection",
      type: "on-demand",
      runDescription: "Verify the BambooHR API connection for this instance.",
      invokeFlowName: "Util: Test BambooHR Connection",
      actionKind: "view" as const,
      responseView: { renderer: "json" as const, dataPath: "data" },
    },
    {
      key: "util-test-ct-connection",
      label: "Test ClickTime Connection",
      type: "on-demand",
      runDescription: "Verify the ClickTime API connection for this instance.",
      invokeFlowName: "Util: Test ClickTime Connection",
      actionKind: "view" as const,
      responseView: { renderer: "json" as const, dataPath: "data" },
    },
  ];

  return defs.map((d) => {
    const o = overrides[d.key] ?? {};
    return {
      lastSuccessAt: minutesAgo(120),
      lastRunAt: minutesAgo(45),
      nextRunAt: d.type === "scheduled" ? minutesFromNow(90) : null,
      status: "ok" as const,
      invokeParams: [],
      runnable: true,
      allowManualRun: d.allowManualRun ?? d.type !== "event-driven",
      ...d,
      ...o,
    };
  });
}

function mockDetailFlows(
  overrides: Partial<Record<string, Partial<FlowStatus>>> = {}
): Pick<InstanceDetail, "flows" | "additionalActions"> {
  const all = mockTriggerableFlows(overrides);
  const flows = all.filter((f) => f.type === "scheduled" || f.type === "event-driven");
  const additionalActions: AdditionalAction[] = all
    .filter((f) => f.type === "on-demand")
    .map((f) => ({
      id: f.key,
      flowKey: f.key,
      label: f.label,
      description: f.runDescription ?? "",
      invokeParams: f.invokeParams ?? [],
      runnable: f.runnable ?? false,
      invokeFlowName: f.invokeFlowName,
      actionKind: f.actionKind,
      responseView: f.responseView,
    }));
  return { flows, additionalActions };
}

const DETAILS: Record<string, InstanceDetail> = {
  inst_1000: {
    instanceId: "inst_1000",
    customerName: "Acme Corp",
    customerExternalId: "CT-4000",
    system: "BambooHR",
    ...mockDetailFlows(),
    activeIssues: [],
    configGroups: sampleConfigGroups({
      earliestTimeOffDate: "2024-01-01",
      notificationEmail: "hr-it@acme.com",
      customFields: JSON.stringify(
        [
          { bambooHR: "department", clickTime: "Department" },
          { bambooHR: "customCostCenter", clickTime: "Cost Center" },
        ],
        null,
        2
      ),
    }),
  },
  inst_1001: {
    instanceId: "inst_1001",
    customerName: "Initech LLC",
    customerExternalId: "CT-4001",
    system: "BambooHR",
    ...mockDetailFlows({
      "user-event": {
        status: "error",
        lastSuccessAt: minutesAgo(210),
        lastRunAt: minutesAgo(30),
        nextRunAt: null,
      },
      "timeoff-sync": {
        lastSuccessAt: minutesAgo(300),
        lastRunAt: minutesAgo(300),
        nextRunAt: minutesFromNow(60),
        status: "ok",
      },
    }),
    activeIssues: [
      {
        entityId: "emp:10482",
        entityDesc: "jane.doe@initech.com",
        entityType: "USER",
        severity: "warn",
        code: "MISSING_WORK_EMAIL",
        message: "Work email missing; user skipped",
        failingSince: minutesAgo(480),
      },
      {
        entityId: "emp:10391",
        entityDesc: "bob.smith@initech.com",
        entityType: "USER",
        severity: "warn",
        code: "REQUIRED_CUSTOM_FIELD_MISSING",
        message: "Required custom field 'Cost Center' has no value",
        failingSince: minutesAgo(1440),
      },
      {
        entityId: "emp:10508",
        entityDesc: "alice.jones@initech.com",
        entityType: "TIMEOFF",
        severity: "warn",
        code: "TIMESHEET_LOCKED",
        message: "Timesheet locked for period; cannot write timeoff",
        failingSince: minutesAgo(200),
      },
    ],
    configGroups: sampleConfigGroups({
      nameFormat: "Last, First",
      earliestTimeOffDate: "2023-07-01",
      syncDaysBack: 60,
      notificationEmail: "admin@initech.com",
      customFields: JSON.stringify(
        [{ bambooHR: "customCostCenter", clickTime: "Cost Center" }],
        null,
        2
      ),
    }),
  },
  inst_1010: {
    instanceId: "inst_1010",
    customerName: "Wayne Enterprises",
    customerExternalId: "CT-4010",
    system: "BambooHR",
    ...mockDetailFlows({
      "user-event": {
        status: "error",
        lastSuccessAt: minutesAgo(600),
        lastRunAt: minutesAgo(600),
        nextRunAt: null,
      },
      "timeoff-sync": {
        status: "overdue",
        lastSuccessAt: null,
        lastRunAt: minutesAgo(400),
        nextRunAt: minutesFromNow(20),
      },
    }),
    activeIssues: [
      {
        entityId: "instance",
        entityDesc: "BambooHR API connection",
        entityType: "CLIENT",
        severity: "error",
        code: "AUTH_FAILURE",
        message: "BambooHR API key rejected — token may have been rotated",
        failingSince: minutesAgo(600),
      },
    ],
    configGroups: sampleConfigGroups({
      earliestTimeOffDate: "2022-01-01",
      notificationEmail: "it@wayneenterprises.com",
    }),
  },
};

export function getInstanceDetail(instanceId: string): InstanceDetail | null {
  if (DETAILS[instanceId]) {
    return { ...DETAILS[instanceId], lastRefreshedAt: minutesAgo(8), lookbackDays: 1 };
  }

  const n = parseInt(instanceId.replace("inst_", ""), 10);
  if (isNaN(n)) return null;
  return {
    instanceId,
    customerName: `Customer ${n}`,
    customerExternalId: `CT-${4000 + (n - 1000)}`,
    system: "BambooHR",
    ...mockDetailFlows({
      "user-event": {
        lastSuccessAt: minutesAgo((n % 7) * 30 + 10),
        lastRunAt: minutesAgo((n % 7) * 30 + 10),
        nextRunAt: null,
        status: "ok",
      },
      "timeoff-sync": {
        lastSuccessAt: minutesAgo((n % 3) * 60 + 20),
        lastRunAt: minutesAgo((n % 3) * 60 + 20),
        nextRunAt: minutesFromNow(180 - ((n % 3) * 60 + 20)),
        status: "ok",
      },
    }),
    activeIssues: [],
    configGroups: sampleConfigGroups({
      timeOffDisabled: n % 5 === 0,
    }),
    lastRefreshedAt: minutesAgo(15),
  };
}
