import type { IntegrationModule } from "./types.js";

const EMAIL_PARAM = {
  key: "email",
  label: "Work email",
  type: "email" as const,
  required: true,
  placeholder: "user@company.com",
};

const BAMBOO_EMPLOYEE_ID_PARAM = {
  key: "id",
  label: "BambooHR employee ID",
  type: "text" as const,
  required: true,
  placeholder: "123",
};

/**
 * Flow names and run targets aligned with
 * Prismatic/dev/prismatic/Integrations/bamboo-hr-export.yml
 */
export const bambooHrModule: IntegrationModule = {
  integrationName: "BambooHR Dashboard (JOAN DEV)",
  displayName: "BambooHR Dashboard (JOAN DEV)",
  //integrationName: "BambooHR",
  //displayName: "BambooHR",
  scheduledFlows: [
    {
      key: "timeoff-sync",
      match: "On Timer Sync External TimeOff",
      label: "Sync TimeOff For All Employees",
      cron: "0 */3 * * *",
      runDescription:
        "Run the scheduled timeoff sync now instead of waiting for the next timer.",
      activityFlows: [
        "On Timer Sync External TimeOff",
        "Sync TimeOff Types",
        "Process Chunk (asynch)",
        "Sync TimeOff for External Employee",
        "Save TimeOff for CT User",
      ],
    },
  ],
  appWebhookFlows: [
    {
      key: "user-event",
      match: "On BHR New or Updated Employees",
      label: "Employee Event",
      allowManualRun: false,
      runDescription:
        "Fires when BambooHR sends employee create/update webhooks — not manually runnable (payload would be stale).",
      activityFlows: [
        "On BHR New or Updated Employees",
        "Map External Employee",
        "Upsert User in ClickTime",
      ],
    },
  ],
  onDemandFlows: [
    {
      key: "employee-sync",
      match: "Sync External Employees",
      label: "Sync All Employees",
      runDescription:
        "Run a full employee sync now (same flow invoked on deploy and from the daily status check).",
      activityFlows: [
        "Sync External Employees",
        "Process Chunk (asynch)",
        "Map External Employee",
        "Upsert User in ClickTime",
      ],
    },
    {
      key: "force-sync-employee",
      match: "Force: Sync Employee",
      label: "Sync Employee",
      runDescription:
        "Re-sync one employee by BambooHR employee ID — use after correcting BambooHR data for a specific person.",
      runParams: [BAMBOO_EMPLOYEE_ID_PARAM],
      activityFlows: [
        "Force: Sync Employee",
        "Map External Employee",
        "Upsert User in ClickTime",
      ],
    },
    {
      key: "force-sync-employee-timeoff",
      match: "Force: Sync Employee TimeOff",
      label: "Sync Timeoff for Employee",
      runDescription: "Re-sync timeoff for one employee by work email.",
      runParams: [EMAIL_PARAM],
      activityFlows: [
        "Force: Sync Employee TimeOff",
        "Sync TimeOff for External Employee",
        "Save TimeOff for CT User",
      ],
    },
    {
      key: "util-get-bhr-employee",
      match: "Util: Get BHR Employee",
      label: "View BHR Employee",
      actionKind: "view",
      responseView: { renderer: "json", dataPath: "data" },
      runDescription:
        "View employee data from BambooHR for troubleshooting (by work email or BambooHR employee ID).",
      runParams: [EMAIL_PARAM],
      activityFlows: ["Util: Get BHR Employee"],
    },
    {
      key: "util-get-bhr-timeoff",
      match: "Util: Get BHR TimeOff",
      label: "View BHR TimeOff",
      actionKind: "view",
      responseView: { renderer: "json", dataPath: "data" },
      runDescription:
        "View timeoff data from BambooHR for troubleshooting (by work email or BambooHR employee ID).",
      runParams: [EMAIL_PARAM],
      activityFlows: ["Util: Get BHR TimeOff"],
    },
    {
      key: "util-test-bhr-connection",
      match: "Util: Test BambooHR Connection",
      label: "Test BambooHR Connection",
      actionKind: "view",
      responseView: { renderer: "json", dataPath: "data" },
      runDescription: "Verify the BambooHR API connection for this instance.",
      activityFlows: ["Util: Test BambooHR Connection"],
    },
    {
      key: "util-test-ct-connection",
      match: "Util: Test ClickTime Connection",
      label: "Test ClickTime Connection",
      actionKind: "view",
      responseView: { renderer: "json", dataPath: "data" },
      runDescription: "Verify the ClickTime API connection for this instance.",
      activityFlows: ["Util: Test ClickTime Connection"],
    },
  ],
  excludedConfigKeys: [
    "BambooHR Connection",
    "ClickTime Connection",
    "ClickTime-PrIntegration-DB",
    "SendGrid Connection",
  ],
};
