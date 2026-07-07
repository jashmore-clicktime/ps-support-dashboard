import "../src/loadEnv.js";
import { fetchExecutionResultsForInstance } from "../src/prismatic/executions.js";
import { listDashboardIntegrations, listInstancesForIntegrations } from "../src/prismatic/queries.js";
import { moduleForIntegration } from "../src/integrations/registry.js";
import { triggerableFlowsForModule } from "../src/services/monitoredFlows.js";
import { fetchInstanceFlowTimingData } from "../src/prismatic/flowInvoke.js";
import { buildFlowStatus, resolveFlowTimingContext } from "../src/services/flowTiming.js";

async function main() {
  const integrations = await listDashboardIntegrations();
  const integration = integrations[0];
  if (!integration) {
    console.log("No integration");
    return;
  }
  const mod = moduleForIntegration(integration.id, integration.name);
  if (!mod) {
    console.log("No module");
    return;
  }
  const instances = await listInstancesForIntegrations([integration.id]);
  const row = instances.find((i) => i.customer.name.includes("JOAN"));
  if (!row) {
    console.log("No JOAN instance");
    return;
  }

  const execs = await fetchExecutionResultsForInstance(row.id, 5);
  const timingData = await fetchInstanceFlowTimingData(row.id);
  console.log("Total execs:", execs.length);
  console.log(
    "Timer schedule:",
    [...timingData.schedulesByFlowName.values()].find((s) =>
      s.flowName.includes("On Timer Sync")
    )
  );
  const timerConfig = timingData.flowConfigs.find((c) =>
    c.flowName.includes("On Timer Sync")
  );
  console.log("Timer lastExecutedAt:", timerConfig?.lastExecutedAt ?? "none");

  const byFlow = new Map<string, number>();
  for (const e of execs) {
    byFlow.set(e.flow.name, (byFlow.get(e.flow.name) ?? 0) + 1);
  }
  console.log("\nTop flows:");
  for (const [name, count] of [...byFlow.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
    console.log(`  ${count}x ${name}`);
  }

  console.log("\nConfigured flow matches:");
  for (const def of triggerableFlowsForModule(mod)) {
    const timing = resolveFlowTimingContext(
      def,
      timingData.flowConfigs,
      timingData.schedulesByFlowName
    );
    const status = buildFlowStatus(def, execs, timing);
    console.log(
      `${def.key} | activityFlows=${def.activityFlows.length} | lastRun=${status.lastRunAt ?? "none"} | nextRun=${status.nextRunAt ?? "none"}`
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
