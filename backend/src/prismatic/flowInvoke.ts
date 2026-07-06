import { flowMatches } from "../services/monitoredFlows.js";
import { graphql } from "./client.js";

export interface InstanceFlowConfig {
  id: string;
  webhookUrl: string | null;
  flowName: string;
}

const INSTANCE_FLOW_CONFIGS = `
  query InstanceFlowConfigs($id: ID!, $after: String) {
    instance(id: $id) {
      flowConfigs(after: $after, first: 100) {
        nodes {
          id
          webhookUrl
          flow { id name }
        }
        pageInfo { hasNextPage endCursor }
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
          nodes: { id: string; webhookUrl: string | null; flow: { name: string } }[];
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
      });
    }
    if (!data.instance.flowConfigs.pageInfo.hasNextPage) break;
    after = data.instance.flowConfigs.pageInfo.endCursor;
  }
  return all;
}

export function findFlowConfigByMatch(
  configs: InstanceFlowConfig[],
  match: string
): InstanceFlowConfig | undefined {
  return configs.find((c) => flowMatches(c.flowName, match));
}

export async function invokeInstanceFlowWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>
): Promise<{ status: number; bodyText: string }> {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: payload }),
  });
  const bodyText = await res.text();
  return { status: res.status, bodyText };
}
