import { flowMatches } from "../services/monitoredFlows.js";
import { graphql } from "./client.js";

export interface InstanceFlowConfig {
  id: string;
  webhookUrl: string | null;
  flowName: string;
  lastExecutedAt: string | null;
}

export interface FlowSchedule {
  flowName: string;
  cron: string;
  timeZone?: string;
  scheduleType?: string;
}

export interface InstanceFlowTimingData {
  flowConfigs: InstanceFlowConfig[];
  schedulesByFlowName: Map<string, FlowSchedule>;
}

const INSTANCE_FLOW_CONFIGS = `
  query InstanceFlowConfigs($id: ID!, $after: String) {
    instance(id: $id) {
      flowConfigs(after: $after, first: 100) {
        nodes {
          id
          webhookUrl
          lastExecutedAt
          flow { id name }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

const INSTANCE_FLOW_TIMING = `
  query InstanceFlowTiming($id: ID!, $after: String) {
    instance(id: $id) {
      flowConfigs(after: $after, first: 100) {
        nodes {
          id
          webhookUrl
          lastExecutedAt
          flow { id name }
        }
        pageInfo { hasNextPage endCursor }
      }
      integration {
        flows {
          nodes {
            name
            trigger {
              __typename
              ... on IntegrationAction {
                action { key }
                inputs {
                  nodes { name value meta }
                }
              }
            }
          }
        }
      }
    }
  }
`;

export async function fetchInstanceFlowConfigs(
  instanceId: string
): Promise<InstanceFlowConfig[]> {
  const all: InstanceFlowConfig[] = [];
  let after: string | null = null;
  for (;;) {
    const data: {
      instance: {
        flowConfigs: {
          nodes: {
            id: string;
            webhookUrl: string | null;
            lastExecutedAt: string | null;
            flow: { name: string };
          }[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      } | null;
    } = await graphql(INSTANCE_FLOW_CONFIGS, { id: instanceId, after });
    if (!data.instance) throw new Error(`Instance not found: ${instanceId}`);

    for (const node of data.instance.flowConfigs.nodes) {
      all.push({
        id: node.id,
        webhookUrl: node.webhookUrl,
        flowName: node.flow.name,
        lastExecutedAt: node.lastExecutedAt ?? null,
      });
    }
    if (!data.instance.flowConfigs.pageInfo.hasNextPage) break;
    after = data.instance.flowConfigs.pageInfo.endCursor;
  }
  return all;
}

function parseScheduleFromTrigger(trigger: {
  action?: { key: string } | null;
  inputs?: { nodes: { name: string; value: string | null; meta: string | null }[] };
} | null): Omit<FlowSchedule, "flowName"> | null {
  if (!trigger || trigger.action?.key !== "schedule") return null;
  const cronInput = trigger.inputs?.nodes.find((n) => n.name === "cron_schedule");
  if (!cronInput?.value) return null;
  let timeZone: string | undefined;
  let scheduleType: string | undefined;
  if (cronInput.meta) {
    try {
      const meta = JSON.parse(cronInput.meta) as {
        timeZone?: string;
        scheduleType?: string;
      };
      if (meta.timeZone) timeZone = meta.timeZone;
      if (meta.scheduleType) scheduleType = meta.scheduleType;
    } catch {
      /* ignore malformed meta */
    }
  }
  return { cron: cronInput.value, timeZone, scheduleType };
}

function schedulesFromIntegrationFlows(
  flows: {
    name: string;
    trigger: {
      action?: { key: string } | null;
      inputs?: { nodes: { name: string; value: string | null; meta: string | null }[] };
    } | null;
  }[]
): Map<string, FlowSchedule> {
  const map = new Map<string, FlowSchedule>();
  for (const flow of flows) {
    const schedule = parseScheduleFromTrigger(flow.trigger);
    if (schedule) {
      map.set(flow.name, { flowName: flow.name, ...schedule });
    }
  }
  return map;
}

/** Flow configs (webhook, last run) plus cron schedules from the instance's deployed integration. */
export async function fetchInstanceFlowTimingData(
  instanceId: string
): Promise<InstanceFlowTimingData> {
  const flowConfigs: InstanceFlowConfig[] = [];
  const schedulesByFlowName = new Map<string, FlowSchedule>();
  let after: string | null = null;
  let integrationFlows:
    | {
        name: string;
        trigger: {
          action?: { key: string } | null;
          inputs?: { nodes: { name: string; value: string | null; meta: string | null }[] };
        } | null;
      }[]
    | null = null;

  for (;;) {
    const data: {
      instance: {
        flowConfigs: {
          nodes: {
            id: string;
            webhookUrl: string | null;
            lastExecutedAt: string | null;
            flow: { name: string };
          }[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
        integration: {
          flows: {
            nodes: {
              name: string;
              trigger: {
                action?: { key: string } | null;
                inputs?: { nodes: { name: string; value: string | null; meta: string | null }[] };
              } | null;
            }[];
          };
        };
      } | null;
    } = await graphql(INSTANCE_FLOW_TIMING, { id: instanceId, after });
    if (!data.instance) throw new Error(`Instance not found: ${instanceId}`);

    if (!integrationFlows) {
      integrationFlows = data.instance.integration.flows.nodes;
      for (const [name, sched] of schedulesFromIntegrationFlows(integrationFlows)) {
        schedulesByFlowName.set(name, sched);
      }
    }

    for (const node of data.instance.flowConfigs.nodes) {
      flowConfigs.push({
        id: node.id,
        webhookUrl: node.webhookUrl,
        flowName: node.flow.name,
        lastExecutedAt: node.lastExecutedAt ?? null,
      });
    }
    if (!data.instance.flowConfigs.pageInfo.hasNextPage) break;
    after = data.instance.flowConfigs.pageInfo.endCursor;
  }

  return { flowConfigs, schedulesByFlowName };
}

export function findFlowConfigByMatch(
  configs: InstanceFlowConfig[],
  match: string
): InstanceFlowConfig | undefined {
  const exact = configs.find((c) => c.flowName === match);
  if (exact) return exact;
  return configs.find((c) => flowMatches(c.flowName, match));
}

export async function invokeInstanceFlowWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>
): Promise<{ status: number; bodyText: string }> {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const bodyText = await res.text();
  return { status: res.status, bodyText };
}
