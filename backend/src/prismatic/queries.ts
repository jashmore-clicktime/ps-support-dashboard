import { graphql, paginate } from "./client.js";
import { config } from "../config.js";
import {
  isDashboardIntegration,
} from "../integrations/registry.js";

export interface PrismaticIntegration {
  id: string;
  name: string;
  labels: string[];
  category: string | null;
}

export interface PrismaticInstanceRow {
  id: string;
  name: string;
  enabled: boolean;
  lastExecutedAt: string | null;
  customer: { id: string; name: string; externalId: string | null };
  integration: { id: string; name: string; category: string | null };
}

const LIST_INTEGRATIONS = `
  query ListIntegrations($after: String, $category: String) {
    integrations(after: $after, first: 100, category: $category) {
      nodes { id name labels category }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const LIST_INSTANCES = `
  query ListInstances($after: String, $integration: ID) {
    instances(after: $after, first: 100, integration: $integration, enabled: true) {
      nodes {
        id
        name
        enabled
        lastExecutedAt
        customer { id name externalId }
        integration { id name category }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

/** Enabled instance whose integration is in the configured Prismatic category. */
export function isDashboardInstance(row: {
  enabled: boolean;
  integration: { category: string | null };
}): boolean {
  return row.enabled && row.integration.category === config.integrationCategory;
}

export async function listDashboardIntegrations(): Promise<PrismaticIntegration[]> {
  const category = config.integrationCategory;
  const all = await paginate<PrismaticIntegration>(async (after) => {
    const data = await graphql<{
      integrations: {
        nodes: PrismaticIntegration[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    }>(LIST_INTEGRATIONS, { after, category });
    return data.integrations;
  });
  const enabled = all.filter((i) => isDashboardIntegration(i.name, i.labels));
  return enabled;
}

export async function listInstancesForIntegrations(
  integrationIds: string[]
): Promise<PrismaticInstanceRow[]> {
  const rows: PrismaticInstanceRow[] = [];
  for (const integrationId of integrationIds) {
    const page = await paginate<PrismaticInstanceRow>(async (after) => {
      const data = await graphql<{
        instances: {
          nodes: PrismaticInstanceRow[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      }>(LIST_INSTANCES, { after, integration: integrationId });
      return data.instances;
    });
    rows.push(...page.filter(isDashboardInstance));
  }
  return rows;
}
