import "../src/loadEnv.js";
import { graphql, paginate } from "../src/prismatic/client.js";
import { listDashboardIntegrations } from "../src/prismatic/queries.js";

const Q = `query($id: ID!, $after: String) {
  instances(integration: $id, first: 100, after: $after, enabled: true) {
    nodes {
      customer { name }
      deployedVersion
      needsDeploy
      integration { versionNumber }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

async function main() {
  const ints = await listDashboardIntegrations();
  const bamboo = ints.find((i) => i.name === "BambooHR");
  if (!bamboo) {
    console.log("no bamboo");
    return;
  }
  console.log("BambooHR integration id:", bamboo.id);
  const nodes = await paginate<{
    customer: { name: string };
    deployedVersion: number | null;
    needsDeploy: boolean;
    integration: { versionNumber: number };
  }>(async (after) => {
    const data = await graphql(Q, { id: bamboo.id, after });
    return data.instances;
  });
  const versions = new Map<number | string, number>();
  let needsDeploy = 0;
  for (const n of nodes) {
    const v = n.deployedVersion ?? "null";
    versions.set(v, (versions.get(v) ?? 0) + 1);
    if (n.needsDeploy) needsDeploy++;
  }
  console.log("Instances:", nodes.length);
  console.log("Latest integration versionNumber:", nodes[0]?.integration?.versionNumber);
  console.log("needsDeploy:", needsDeploy);
  console.log(
    "Deployed versions:",
    [...versions.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
