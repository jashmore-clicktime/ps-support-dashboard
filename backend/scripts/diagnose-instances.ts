import "../src/loadEnv.js";
import { graphql, paginate } from "../src/prismatic/client.js";
import { listDashboardIntegrations } from "../src/prismatic/queries.js";

const COUNT_INSTANCES = `
  query CountInstances($integration: ID, $after: String, $enabled: Boolean) {
    instances(after: $after, first: 100, integration: $integration, enabled: $enabled) {
      nodes { id name enabled customer { name } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

async function main() {
  const integrations = await listDashboardIntegrations();
  console.log(
    "Dashboard integrations:",
    integrations.map((i) => `${i.name} (${i.id}) labels=${JSON.stringify(i.labels)}`)
  );

  for (const integration of integrations) {
    for (const enabled of [true, false, undefined] as const) {
      const nodes = await paginate<{ id: string; name: string; enabled: boolean; customer: { name: string } }>(
        async (after) => {
          const data = await graphql<{
            instances: {
              nodes: { id: string; name: string; enabled: boolean; customer: { name: string } }[];
              pageInfo: { hasNextPage: boolean; endCursor: string | null };
            };
          }>(COUNT_INSTANCES, {
            integration: integration.id,
            after,
            enabled: enabled as boolean | undefined,
          });
          return data.instances;
        }
      );
      console.log(
        `  ${integration.name} enabled=${String(enabled)}: ${nodes.length} instances`
      );
      if (nodes.length > 0 && nodes.length <= 5) {
        for (const n of nodes) console.log(`    - ${n.customer.name} / ${n.name} enabled=${n.enabled}`);
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
