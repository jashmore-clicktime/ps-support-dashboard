import { config, parseLookbackDays } from "../config.js";
import type { IntegrationModule } from "../integrations/types.js";
import { moduleForIntegration } from "../integrations/registry.js";
import {
  fetchInstanceExecutionsForSnapshot,
  fetchInstanceMeta,
  fetchInstanceConfigVariables,
  fetchIntegrationConfigPageMap,
} from "../prismatic/executions.js";
import {
  isDashboardInstance,
  listDashboardIntegrations,
  listInstancesForIntegrations,
  type PrismaticInstanceRow,
} from "../prismatic/queries.js";
import {
  getAllSnapshots,
  getLastSweepAt,
  getSnapshot,
  retainSnapshots,
  setLastSweepAt,
  setSnapshot,
  setSweepInProgress,
  snapshotToRow,
  isSweepInProgress,
} from "./cache.js";
import { buildSnapshotFromExecutions } from "./snapshotBuilder.js";
import { buildConfigGroups, type ConfigGroup } from "./configDisplay.js";
import { enrichInstanceDetail } from "./flowDetail.js";
import type { InstanceDetail, InstanceSnapshot } from "./types.js";
import { issuesWithinDays } from "./types.js";

const QUICK_EXEC_PAGES = 5;
const DEEP_EXEC_PAGES = 15;

export interface DashboardInstanceTarget {
  row: PrismaticInstanceRow;
  mod: IntegrationModule;
}

let refreshChain: Promise<void> = Promise.resolve();

/** Serialize Prismatic refresh work (rolling tick, full sweep, manual refresh). */
export function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = refreshChain.then(fn);
  refreshChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function snapshotIsFresh(snapshot: InstanceSnapshot, lookbackDays: number): boolean {
  if (!snapshot.refreshedAt) return false;
  const age = Date.now() - new Date(snapshot.refreshedAt).getTime();
  if (age >= config.detailRefreshMaxAgeMs) return false;
  return snapshot.lookbackDays >= lookbackDays;
}

function instanceRowFromMeta(meta: Awaited<ReturnType<typeof fetchInstanceMeta>>) {
  return {
    id: meta.id,
    name: meta.name,
    enabled: meta.enabled,
    lastExecutedAt: meta.lastExecutedAt,
    customer: meta.customer,
    integration: meta.integration,
  };
}

export async function loadDashboardInstanceTargets(): Promise<DashboardInstanceTarget[]> {
  const integrations = await listDashboardIntegrations();
  const targets: DashboardInstanceTarget[] = [];

  for (const integration of integrations) {
    const mod = moduleForIntegration(integration.id, integration.name);
    if (!mod) {
      console.warn(
        `[support-dashboard] No module registered for integration ${integration.name} (${integration.id})`
      );
      continue;
    }

    const rows = await listInstancesForIntegrations([integration.id]);
    for (const row of rows) {
      targets.push({ row, mod });
    }
  }

  return targets;
}

/** Light background refresh: flow health + [SUPDASH] issues from instance logs (24h). */
export async function refreshInstanceLight(
  row: PrismaticInstanceRow,
  mod: IntegrationModule
): Promise<void> {
  const lookbackDays = config.overviewLookbackDays;
  const executions = await fetchInstanceExecutionsForSnapshot(
    row.id,
    QUICK_EXEC_PAGES,
    lookbackDays
  );
  const snapshot = await buildSnapshotFromExecutions(row, mod, executions, {
    maxSupdashLogPages: 10,
    lookbackDays,
  });
  setSnapshot(snapshot);
}

async function refreshSingleInstanceHeavy(
  instanceId: string,
  lookbackDays: number
): Promise<void> {
  const meta = await fetchInstanceMeta(instanceId);
  if (!isDashboardInstance(meta)) {
    throw new Error("instance is not in dashboard scope");
  }
  const mod = moduleForIntegration(meta.integration.id, meta.integration.name);
  if (!mod) throw new Error(`No integration module for ${meta.integration.name}`);

  const row = instanceRowFromMeta(meta);
  const executions = await fetchInstanceExecutionsForSnapshot(
    meta.id,
    DEEP_EXEC_PAGES,
    lookbackDays
  );
  const snapshot = await buildSnapshotFromExecutions(row, mod, executions, {
    maxSupdashLogPages: 25,
    lookbackDays,
  });

  setSnapshot(snapshot);
  setLastSweepAt(new Date().toISOString());
}

export async function runFullSweep(): Promise<void> {
  if (isSweepInProgress()) return;

  return withRefreshLock(async () => {
    setSweepInProgress(true);
    const refreshedAt = new Date().toISOString();
    try {
      const targets = await loadDashboardInstanceTargets();
      if (targets.length === 0) {
        console.warn(
          `[support-dashboard] No dashboard instances found in category "${config.integrationCategory}". Add label dashboard:enabled in Prismatic, or set DASHBOARD_INTEGRATION_NAMES in .env for local dev.`
        );
        retainSnapshots([]);
        setLastSweepAt(refreshedAt);
        return;
      }

      for (const { row, mod } of targets) {
        await refreshInstanceLight(row, mod);
      }

      retainSnapshots(targets.map((t) => t.row.id));
      setLastSweepAt(refreshedAt);
      console.log(
        `[support-dashboard] Full sweep complete: ${getAllSnapshots().length} instances at ${refreshedAt}`
      );
    } finally {
      setSweepInProgress(false);
    }
  });
}

export async function refreshSingleInstance(
  instanceId: string,
  lookbackDays = config.detailLookbackDefaultDays
): Promise<void> {
  return withRefreshLock(() => refreshSingleInstanceHeavy(instanceId, lookbackDays));
}

export function listInstanceRows(filters: {
  system?: string;
  customer?: string;
}): { instances: ReturnType<typeof snapshotToRow>[]; refreshedAt: string } {
  const refreshedAt = getLastSweepAt() ?? new Date().toISOString();
  let rows = getAllSnapshots().map((s) => snapshotToRow(s, refreshedAt));
  if (filters.system) {
    rows = rows.filter((r) => r.system === filters.system);
  }
  if (filters.customer) {
    const q = filters.customer.toLowerCase();
    rows = rows.filter(
      (r) =>
        r.customerName.toLowerCase().includes(q) ||
        r.customerExternalId.toLowerCase().includes(q)
    );
  }
  return { instances: rows, refreshedAt };
}

export function listSystems(): string[] {
  return [...new Set(getAllSnapshots().map((s) => s.system))].sort();
}

export async function getInstanceDetail(
  instanceId: string,
  options: { lookbackDays?: number; refresh?: boolean } = {}
): Promise<InstanceDetail | null> {
  const lookbackDays = parseLookbackDays(
    options.lookbackDays,
    config.detailLookbackDefaultDays
  );
  const shouldRefresh = options.refresh !== false;
  let snapshot = getSnapshot(instanceId);

  if (shouldRefresh && (!snapshot || !snapshotIsFresh(snapshot, lookbackDays))) {
    try {
      await refreshSingleInstance(instanceId, lookbackDays);
      snapshot = getSnapshot(instanceId);
    } catch {
      if (!snapshot) return null;
    }
  }

  if (!snapshot) return null;

  const mod = moduleForIntegration(snapshot.integrationId, snapshot.system);
  let configGroups: ConfigGroup[] = [];

  try {
    if (mod) {
      const [vars, configPageByKey] = await Promise.all([
        fetchInstanceConfigVariables(instanceId),
        fetchIntegrationConfigPageMap(snapshot.integrationId).catch(
          () => ({}) as Record<string, string>
        ),
      ]);
      configGroups = buildConfigGroups(mod, vars, configPageByKey);
    }
  } catch {
    // omit config if fetch fails
  }

  const filteredIssues = issuesWithinDays(snapshot.activeIssues, lookbackDays);

  const base: InstanceDetail = {
    instanceId: snapshot.instanceId,
    customerName: snapshot.customerName,
    customerExternalId: snapshot.customerExternalId,
    system: snapshot.system,
    flows: snapshot.flows,
    activeIssues: filteredIssues,
    configGroups,
    lastRefreshedAt: snapshot.refreshedAt ?? null,
    lookbackDays,
  };

  return enrichInstanceDetail(
    base,
    snapshot.integrationId,
    snapshot.system,
    snapshot.executions
  );
}

export async function refreshInstanceRow(
  instanceId: string,
  lookbackDays = config.detailLookbackDefaultDays
) {
  await refreshSingleInstance(instanceId, parseLookbackDays(lookbackDays));
  const snapshot = getSnapshot(instanceId);
  if (!snapshot) throw new Error("instance not found");
  return snapshotToRow(snapshot, new Date().toISOString());
}

/** Delay between rolling refreshes so every instance is touched once per cycle. */
export function rollingRefreshTickMs(instanceCount: number): number {
  const n = Math.max(instanceCount, 1);
  const spread = config.rollingRefreshCycleMs / n;
  return Math.max(spread, config.rollingRefreshMinTickMs);
}
