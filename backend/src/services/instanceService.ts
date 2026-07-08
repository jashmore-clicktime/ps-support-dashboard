import { config, parseLookbackDays } from "../config.js";
import type { IntegrationModule } from "../integrations/types.js";
import { moduleForIntegration } from "../integrations/registry.js";
import {
  fetchInstanceExecutionsForSnapshot,
  fetchInstanceMeta,
  fetchInstanceConfigVariables,
  fetchIntegrationConfigPageMap,
  fetchRecentLogsForInstance,
} from "../prismatic/executions.js";
import { fetchInstanceFlowTimingData } from "../prismatic/flowInvoke.js";
import {
  isDashboardInstance,
  listDashboardIntegrations,
  listInstancesForIntegrations,
  type PrismaticInstanceRow,
} from "../prismatic/queries.js";
import { mapWithConcurrency } from "../util/asyncPool.js";
import {
  getAllSnapshots,
  getInstanceRegistry,
  getInstanceRegistryLoadedAt,
  getLastSweepAt,
  getSnapshot,
  retainSnapshots,
  rowFromRegistry,
  setInstanceRegistry,
  setLastSweepAt,
  setSnapshot,
  setSweepInProgress,
  snapshotToRow,
  isSweepInProgress,
} from "./cache.js";
import { buildSnapshotFromExecutions } from "./snapshotBuilder.js";
import { buildConfigGroups, type ConfigGroup } from "./configDisplay.js";
import { enrichInstanceDetail } from "./flowDetail.js";
import type { InstanceDetail } from "./types.js";
import { issuesWithinDays } from "./types.js";

let registryRefreshChain: Promise<void> = Promise.resolve();

function registryIsFresh(): boolean {
  const loadedAt = getInstanceRegistryLoadedAt();
  if (!loadedAt || getInstanceRegistry().length === 0) return false;
  return Date.now() - new Date(loadedAt).getTime() < config.instanceRegistryMaxAgeMs;
}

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
  if (integrations.length === 0) return [];

  const rows = await listInstancesForIntegrations(integrations.map((i) => i.id));
  const targets: DashboardInstanceTarget[] = [];

  for (const row of rows) {
    const mod = moduleForIntegration(row.integration.id, row.integration.name);
    if (!mod) {
      console.warn(
        `[support-dashboard] No module registered for integration ${row.integration.name} (${row.integration.id})`
      );
      continue;
    }
    targets.push({ row, mod });
  }

  return targets;
}

/** Fast Prismatic list — customer names only, no executions/logs. */
export async function refreshInstanceRegistry(): Promise<PrismaticInstanceRow[]> {
  const targets = await loadDashboardInstanceTargets();
  const rows = targets.map((t) => t.row);
  setInstanceRegistry(rows);
  retainSnapshots(rows.map((r) => r.id));
  return rows;
}

/** Ensure registry is populated; dedupes concurrent callers. */
export function ensureInstanceRegistry(): Promise<PrismaticInstanceRow[]> {
  if (registryIsFresh()) {
    return Promise.resolve(getInstanceRegistry());
  }

  const next = registryRefreshChain.then(() => refreshInstanceRegistry());
  registryRefreshChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function fetchLightWithFallback<T>(
  label: string,
  instanceId: string,
  fn: () => Promise<T>,
  fallback: T
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    console.warn(`[support-dashboard] ${label} failed for ${instanceId}:`, err);
    return fallback;
  }
}

/** Light background refresh: flow health + [SUPDASH] issues from instance logs (24h). */
export async function refreshInstanceLight(
  row: PrismaticInstanceRow,
  mod: IntegrationModule
): Promise<void> {
  const lookbackDays = config.overviewLookbackDays;
  const execPages = config.overviewExecPages;
  const logPages = config.overviewLogPages;

  const [executions, logs, timing] = await Promise.all([
    fetchLightWithFallback(
      "Execution fetch",
      row.id,
      () => fetchInstanceExecutionsForSnapshot(row.id, execPages, lookbackDays),
      []
    ),
    logPages > 0
      ? fetchLightWithFallback(
          "Log fetch",
          row.id,
          () => fetchRecentLogsForInstance(row.id, logPages, lookbackDays),
          []
        )
      : Promise.resolve([]),
    fetchInstanceFlowTimingData(row.id).catch(() => ({
      flowConfigs: [],
      schedulesByFlowName: new Map(),
    })),
  ]);

  const snapshot = await buildSnapshotFromExecutions(row, mod, executions, {
    maxExecPages: execPages,
    maxSupdashLogPages: 0,
    lookbackDays,
    logs,
    flowConfigs: timing.flowConfigs,
    schedulesByFlowName: timing.schedulesByFlowName,
  });
  setSnapshot(snapshot);
}

const DEEP_EXEC_PAGES_MAX = 15;
const DEEP_LOG_PAGES_MAX = 25;

function refreshPagesForLookback(lookbackDays: number): {
  execPages: number;
  logPages: number;
} {
  const execPages = Math.min(
    DEEP_EXEC_PAGES_MAX,
    Math.max(config.detailExecPages, Math.ceil(lookbackDays * 1.5))
  );
  const logPages = Math.min(
    DEEP_LOG_PAGES_MAX,
    Math.max(config.detailLogPages, lookbackDays * 2)
  );
  return { execPages, logPages };
}

async function refreshInstanceWithDepth(
  instanceId: string,
  lookbackDays: number,
  execPages: number,
  logPages: number
): Promise<void> {
  const meta = await fetchInstanceMeta(instanceId);
  if (!isDashboardInstance(meta)) {
    throw new Error("instance is not in dashboard scope");
  }
  const mod = moduleForIntegration(meta.integration.id, meta.integration.name);
  if (!mod) throw new Error(`No integration module for ${meta.integration.name}`);

  const row = instanceRowFromMeta(meta);
  const [executions, logs, timing] = await Promise.all([
    fetchInstanceExecutionsForSnapshot(meta.id, execPages, lookbackDays),
    logPages > 0
      ? fetchRecentLogsForInstance(meta.id, logPages, lookbackDays)
      : Promise.resolve([]),
    fetchInstanceFlowTimingData(meta.id).catch(() => ({
      flowConfigs: [],
      schedulesByFlowName: new Map(),
    })),
  ]);

  const snapshot = await buildSnapshotFromExecutions(row, mod, executions, {
    maxExecPages: execPages,
    maxSupdashLogPages: 0,
    lookbackDays,
    logs,
    flowConfigs: timing.flowConfigs,
    schedulesByFlowName: timing.schedulesByFlowName,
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
        setInstanceRegistry([]);
        retainSnapshots([]);
        setLastSweepAt(refreshedAt);
        return;
      }

      setInstanceRegistry(targets.map((t) => t.row), refreshedAt);

      let refreshFailures = 0;
      await mapWithConcurrency(targets, config.sweepConcurrency, async ({ row, mod }) => {
        try {
          await refreshInstanceLight(row, mod);
        } catch (err) {
          refreshFailures++;
          console.error(
            `[support-dashboard] Light refresh failed for ${row.customer.name} (${row.id}):`,
            err
          );
        }
      });
      if (refreshFailures > 0) {
        console.warn(
          `[support-dashboard] Full sweep finished with ${refreshFailures}/${targets.length} instance refresh failure(s)`
        );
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
  const days = parseLookbackDays(lookbackDays);
  const { execPages, logPages } = refreshPagesForLookback(days);
  return withRefreshLock(() =>
    refreshInstanceWithDepth(instanceId, days, execPages, logPages)
  );
}

export function listInstanceRows(filters: {
  system?: string;
  customer?: string;
}): { instances: ReturnType<typeof snapshotToRow>[]; refreshedAt: string } {
  const refreshedAt =
    getLastSweepAt() ?? getInstanceRegistryLoadedAt() ?? new Date().toISOString();

  const registry = getInstanceRegistry();
  const seen = new Set<string>();
  let rows =
    registry.length > 0
      ? registry.map((row) => {
          seen.add(row.id);
          return rowFromRegistry(row, refreshedAt);
        })
      : getAllSnapshots().map((s) => snapshotToRow(s, refreshedAt));

  for (const snapshot of getAllSnapshots()) {
    if (!seen.has(snapshot.instanceId)) {
      rows.push(snapshotToRow(snapshot, refreshedAt));
    }
  }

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

export async function listInstanceRowsAsync(filters: {
  system?: string;
  customer?: string;
}): Promise<{ instances: ReturnType<typeof snapshotToRow>[]; refreshedAt: string }> {
  await ensureInstanceRegistry();
  return listInstanceRows(filters);
}

export function listSystems(): string[] {
  const fromRegistry = getInstanceRegistry().map((r) => r.integration.name);
  const fromSnapshots = getAllSnapshots().map((s) => s.system);
  return [...new Set([...fromRegistry, ...fromSnapshots])].sort();
}

export async function listSystemsAsync(): Promise<string[]> {
  await ensureInstanceRegistry();
  return listSystems();
}

export async function getInstanceDetail(
  instanceId: string,
  options: { lookbackDays?: number; refresh?: boolean } = {}
): Promise<InstanceDetail | null> {
  const lookbackDays = parseLookbackDays(
    options.lookbackDays,
    config.detailLookbackDefaultDays
  );
  let snapshot = getSnapshot(instanceId);

  // Bootstrap once when opening detail before rolling refresh has run.
  if (!snapshot) {
    try {
      await refreshSingleInstance(instanceId, lookbackDays);
      snapshot = getSnapshot(instanceId);
    } catch {
      return null;
    }
  }

  // Only explicit refresh (Refresh button / lookback widen) hits Prismatic — not page load.
  if (options.refresh === true) {
    try {
      await refreshSingleInstance(instanceId, lookbackDays);
      snapshot = getSnapshot(instanceId);
    } catch {
      if (!snapshot) return null;
    }
  }

  if (!snapshot) return null;

  const mod = moduleForIntegration(snapshot.integrationId, snapshot.system);
  const filteredIssues = issuesWithinDays(snapshot.activeIssues, lookbackDays);

  const base: InstanceDetail = {
    instanceId: snapshot.instanceId,
    customerName: snapshot.customerName,
    customerExternalId: snapshot.customerExternalId,
    system: snapshot.system,
    flows: snapshot.flows,
    activeIssues: filteredIssues,
    configGroups: [],
    lastRefreshedAt: snapshot.refreshedAt ?? null,
    lookbackDays,
  };

  if (!mod) {
    return {
      ...base,
      flows: base.flows.map((f) => ({ ...f, invokeParams: [], runnable: false })),
      additionalActions: [],
    };
  }

  const [configGroups, timing] = await Promise.all([
    fetchInstanceConfigVariables(instanceId)
      .then((vars) =>
        fetchIntegrationConfigPageMap(snapshot.integrationId)
          .catch(() => ({}) as Record<string, string>)
          .then((configPageByKey) => buildConfigGroups(mod, vars, configPageByKey))
      )
      .catch(() => [] as ConfigGroup[]),
    fetchInstanceFlowTimingData(instanceId).catch(() => ({
      flowConfigs: [],
      schedulesByFlowName: new Map(),
    })),
  ]);

  const enriched = await enrichInstanceDetail(
    base,
    snapshot.integrationId,
    snapshot.system,
    snapshot.executions,
    {
      flowConfigs: timing.flowConfigs,
      schedulesByFlowName: timing.schedulesByFlowName,
    }
  );

  return { ...enriched, configGroups };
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
