import { config, useMockData } from "../config.js";
import { retainSnapshots, setLastSweepAt } from "./cache.js";
import {
  ensureInstanceRegistry,
  loadDashboardInstanceTargets,
  refreshInstanceLight,
  rollingRefreshTickMs,
  runFullSweep,
  withRefreshLock,
  type DashboardInstanceTarget,
} from "./instanceService.js";

let queue: DashboardInstanceTarget[] = [];
let queueIndex = 0;
let tickTimer: ReturnType<typeof setTimeout> | null = null;
let listRefreshTimer: ReturnType<typeof setInterval> | null = null;

async function reloadQueue(): Promise<void> {
  await ensureInstanceRegistry();
  const targets = await loadDashboardInstanceTargets();
  queue = targets;
  retainSnapshots(queue.map((t) => t.row.id));
  if (queue.length === 0) {
    queueIndex = 0;
    return;
  }
  queueIndex = queueIndex % queue.length;
}

function scheduleTick(): void {
  if (tickTimer) clearTimeout(tickTimer);
  const delay = rollingRefreshTickMs(queue.length);
  tickTimer = setTimeout(() => {
    void tick();
  }, delay);
}

async function tick(): Promise<void> {
  try {
    if (queue.length === 0) {
      await reloadQueue();
    }
    if (queue.length === 0) {
      scheduleTick();
      return;
    }

    const target = queue[queueIndex]!;
    queueIndex = (queueIndex + 1) % queue.length;

    await withRefreshLock(async () => {
      await refreshInstanceLight(target.row, target.mod);
      setLastSweepAt(new Date().toISOString());
    });
  } catch (err) {
    console.error("[support-dashboard] Rolling refresh failed:", err);
  } finally {
    scheduleTick();
  }
}

export function startRollingRefreshWorker(): void {
  if (useMockData()) return;

  void (async () => {
    try {
      await ensureInstanceRegistry();
      setLastSweepAt(new Date().toISOString());
    } catch (err) {
      console.error("[support-dashboard] Initial instance list failed:", err);
    }

    void runFullSweep().catch((err) => {
      console.error("[support-dashboard] Initial sweep failed:", err);
    });

    try {
      await reloadQueue();
    } catch (err) {
      console.error("[support-dashboard] Failed to load refresh queue:", err);
    }

    const n = queue.length;
    const tickMs = rollingRefreshTickMs(n);
    console.log(
      `[support-dashboard] Rolling refresh started: ${n} instance(s), ~${Math.round(tickMs / 1000)}s between ticks (${Math.round(config.rollingRefreshCycleMs / 60_000)} min cycle)`
    );

    scheduleTick();
  })();

  listRefreshTimer = setInterval(() => {
    void reloadQueue().catch((err) => {
      console.error("[support-dashboard] Instance list reload failed:", err);
    });
  }, config.instanceListRefreshMs);
}

export function stopRollingRefreshWorker(): void {
  if (tickTimer) clearTimeout(tickTimer);
  if (listRefreshTimer) clearInterval(listRefreshTimer);
  tickTimer = null;
  listRefreshTimer = null;
}
