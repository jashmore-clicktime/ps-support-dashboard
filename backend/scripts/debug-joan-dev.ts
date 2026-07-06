import "../src/loadEnv.js";
import { graphql, paginate } from "../src/prismatic/client.js";
import { config } from "../src/config.js";
import {
  isDashboardInstance,
  listDashboardIntegrations,
  listInstancesForIntegrations,
} from "../src/prismatic/queries.js";
import { isDashboardIntegration, moduleForIntegration } from "../src/integrations/registry.js";
import { loadDashboardInstanceTargets } from "../src/services/instanceService.js";

const LIST_ALL_INTEGRATIONS = `
  query ListIntegrations($after: String) {
    integrations(after: $after, first: 100) {
      nodes { id name labels category }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

async function main() {
  console.log("DASHBOARD_INTEGRATION_NAMES:", process.env.DASHBOARD_INTEGRATION_NAMES);
  console.log("INTEGRATION_CATEGORY:", config.integrationCategory);

  const all = await paginate<{ id: string; name: string; labels: string[]; category: string | null }>(
    async (after) => {
      const data = await graphql<{
        integrations: {
          nodes: { id: string; name: string; labels: string[]; category: string | null }[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      }>(LIST_ALL_INTEGRATIONS, { after });
      return data.integrations;
    }
  );

  const joan = all.filter((i) => /joan|dashboard.*dev/i.test(i.name));
  console.log("\nIntegrations matching JOAN/Dashboard Dev:");
  for (const i of joan) {
    console.log(`  ${i.name}`);
    console.log(`    id: ${i.id}`);
    console.log(`    category: ${JSON.stringify(i.category)}`);
    console.log(`    labels: ${JSON.stringify(i.labels)}`);
    console.log(`    isDashboardIntegration(name): ${isDashboardIntegration(i.name, i.labels)}`);
    console.log(`    in category filter: ${i.category === config.integrationCategory}`);
    console.log(`    moduleForIntegration: ${moduleForIntegration(i.id, i.name)?.integrationName ?? "NONE"}`);
  }

  const dashboardIntegrations = await listDashboardIntegrations();
  console.log("\nlistDashboardIntegrations():");
  for (const i of dashboardIntegrations) {
    console.log(`  - ${i.name} (${i.id})`);
  }

  const targets = await loadDashboardInstanceTargets();
  console.log(`\nloadDashboardInstanceTargets(): ${targets.length} instance(s)`);
  for (const t of targets) {
    console.log(`  - ${t.row.customer.name} | ${t.row.name} | ${t.row.integration.name}`);
  }

  for (const i of joan) {
    const instances = await listInstancesForIntegrations([i.id]);
    console.log(`\nInstances via listInstancesForIntegrations for "${i.name}": ${instances.length}`);
    for (const row of instances) {
      console.log(`  - ${row.customer.name} enabled=${row.enabled} category=${row.integration.category}`);
      console.log(`    isDashboardInstance: ${isDashboardInstance(row)}`);
    }

    const LIST_ALL = `
      query ListInstances($integration: ID, $after: String) {
        instances(after: $after, first: 100, integration: $integration) {
          nodes {
            id name enabled
            customer { name }
            integration { name category }
          }
          pageInfo { hasNextPage endCursor }
        }
      }
    `;
    const raw = await paginate<{
      id: string;
      name: string;
      enabled: boolean;
      customer: { name: string };
      integration: { name: string; category: string | null };
    }>(async (after) => {
      const data = await graphql(LIST_ALL, { integration: i.id, after });
      return data.instances;
    });
    console.log(`  Raw instances (any enabled state): ${raw.length}`);
    for (const row of raw) {
      console.log(
        `    - ${row.customer.name} enabled=${row.enabled} category=${JSON.stringify(row.integration.category)}`
      );
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
