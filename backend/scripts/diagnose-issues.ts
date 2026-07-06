import "../src/loadEnv.js";
import { config, lookbackSince } from "../src/config.js";
import { moduleForIntegration } from "../src/integrations/registry.js";
import { fetchRecentLogsForInstance } from "../src/prismatic/executions.js";
import { listDashboardIntegrations, listInstancesForIntegrations } from "../src/prismatic/queries.js";
import {
  extractSupdashFromLogs,
  issuesFromSupdashLogs,
} from "../src/services/supdashParser.js";

const customerSearch = process.argv[2] ?? "JOAN";

async function main() {
  const integrations = await listDashboardIntegrations();
  const integration = integrations[0];
  if (!integration) {
    console.log("No integrations");
    return;
  }
  const mod = moduleForIntegration(integration.id, integration.name);
  if (!mod) {
    console.log("No module");
    return;
  }

  const instances = await listInstancesForIntegrations([integration.id]);
  const row = instances.find((i) =>
    i.customer.name.toUpperCase().includes(customerSearch.toUpperCase())
  );
  if (!row) {
    console.log("Instance not found for", customerSearch);
    console.log(
      "Available:",
      instances.map((i) => i.customer.name).slice(0, 20).join(", ")
    );
    return;
  }

  console.log("=== Config ===");
  console.log("Customer:", row.customer.name);
  console.log("Instance:", row.id);
  console.log("Overview lookback days:", config.overviewLookbackDays);
  console.log("Detail lookback max days:", config.detailLookbackMaxDays);
  console.log("Lookback since (1d):", lookbackSince(1));

  for (const pages of [10, 25]) {
    const logs = await fetchRecentLogsForInstance(row.id, pages, 1);
    const events = extractSupdashFromLogs(logs);
    const issues = issuesFromSupdashLogs(logs);

    console.log(`\n=== ${pages} log pages ===`);
    console.log("Log lines scanned:", logs.length);
    console.log("[SUPDASH] events:", events.length);
    console.log("Active issues (warn/error, latest per entity):", issues.length);

    const byCode = new Map<string, number>();
    for (const ev of events) {
      byCode.set(ev.code, (byCode.get(ev.code) ?? 0) + 1);
    }
    console.log("\nEvents by code:");
    for (const [code, count] of [...byCode.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
      console.log(`  ${count}x ${code}`);
    }

    for (const i of issues) {
      console.log(`  [${i.severity}/${i.code}] ${i.entityDesc}`);
      console.log(`    ${i.message.slice(0, 120)}${i.message.length > 120 ? "…" : ""}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
