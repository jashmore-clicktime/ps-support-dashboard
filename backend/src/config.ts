/** When false and a Prismatic token is configured, the API uses live Prismatic data. */
export function useMockData(): boolean {
  if (process.env.USE_MOCK_DATA === "true") return true;
  if (process.env.USE_MOCK_DATA === "false") return false;
  return !hasPrismaticCredentials();
}

export function hasPrismaticCredentials(): boolean {
  return Boolean(process.env.PRISMATIC_REFRESH_TOKEN?.trim());
}

export const config = {
  get port() {
    return Number(process.env.PORT ?? 4000);
  },
  get prismaticUrl() {
    return (process.env.PRISMATIC_URL ?? "https://app.prismatic.io").replace(/\/$/, "");
  },
  get prismaticRefreshToken() {
    return process.env.PRISMATIC_REFRESH_TOKEN?.trim() ?? "";
  },
  get sweepIntervalMs() {
    return Number(process.env.SWEEP_INTERVAL_MS ?? 10 * 60 * 1000);
  },
  /** Time for the rolling worker to refresh every in-scope instance once (ms). Default 900000 (15 min). */
  get rollingRefreshCycleMs() {
    const raw = Number(
      process.env.ROLLING_REFRESH_CYCLE_MS ?? process.env.SWEEP_INTERVAL_MS ?? 15 * 60 * 1000
    );
    return Number.isFinite(raw) && raw > 0 ? raw : 15 * 60 * 1000;
  },
  /** Minimum delay between rolling refreshes when the cycle is spread across many instances (ms). */
  get rollingRefreshMinTickMs() {
    const raw = Number(process.env.ROLLING_REFRESH_MIN_TICK_MS ?? 10_000);
    return Number.isFinite(raw) && raw > 0 ? raw : 10_000;
  },
  /** How often to re-list instances from Prismatic for the rolling queue (ms). Default 3600000 (1 hr). */
  get instanceListRefreshMs() {
    const raw = Number(process.env.INSTANCE_LIST_REFRESH_MS ?? 60 * 60 * 1000);
    return Number.isFinite(raw) && raw > 0 ? raw : 60 * 60 * 1000;
  },
  /** Skip live Prismatic refresh on detail page if snapshot is newer than this (ms). */
  get detailRefreshMaxAgeMs() {
    return Number(process.env.DETAIL_REFRESH_MAX_AGE_MS ?? 5 * 60 * 1000);
  },
  /** Lookback for overview / rolling light refresh (days). Default 1 (24h). */
  get overviewLookbackDays() {
    const raw = Number(process.env.OVERVIEW_LOOKBACK_DAYS ?? 1);
    return Number.isFinite(raw) && raw > 0 ? raw : 1;
  },
  /** Max lookback selectable on instance detail (days). Default 14. */
  get detailLookbackMaxDays() {
    const raw = Number(process.env.DETAIL_LOOKBACK_MAX_DAYS ?? process.env.LOG_LOOKBACK_DAYS ?? 14);
    return Number.isFinite(raw) && raw > 0 ? raw : 14;
  },
  /** Default lookback when opening instance detail (days). Default 1. */
  get detailLookbackDefaultDays() {
    const raw = Number(process.env.DETAIL_LOOKBACK_DEFAULT_DAYS ?? 1);
    return Number.isFinite(raw) && raw > 0 ? Math.min(raw, config.detailLookbackMaxDays) : 1;
  },
  /** Prismatic integration category for production customer instances. */
  get integrationCategory() {
    return process.env.INTEGRATION_CATEGORY?.trim() || "ClickTime Integrations";
  },
  /** Parallel instance refreshes during a full sweep. Default 4. */
  get sweepConcurrency() {
    const raw = Number(process.env.SWEEP_CONCURRENCY ?? 4);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 4;
  },
  /** Execution pages per instance during overview / light refresh. Default 2. */
  get overviewExecPages() {
    const raw = Number(process.env.OVERVIEW_EXEC_PAGES ?? 2);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 2;
  },
  /** Log pages per instance during overview / light refresh. Default 3. */
  get overviewLogPages() {
    const raw = Number(process.env.OVERVIEW_LOG_PAGES ?? 3);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 3;
  },
  /** Execution pages when explicitly refreshing instance detail (default lookback). Default 3. */
  get detailExecPages() {
    const raw = Number(process.env.DETAIL_EXEC_PAGES ?? 3);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 3;
  },
  /** Log pages when explicitly refreshing instance detail (default lookback). Default 5. */
  get detailLogPages() {
    const raw = Number(process.env.DETAIL_LOG_PAGES ?? 5);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 5;
  },
  /** How long the instance registry is reused before re-listing from Prismatic (ms). Default 5 min. */
  get instanceRegistryMaxAgeMs() {
    const raw = Number(process.env.INSTANCE_REGISTRY_MAX_AGE_MS ?? 5 * 60 * 1000);
    return Number.isFinite(raw) && raw > 0 ? raw : 5 * 60 * 1000;
  },
  dashboardLabel: "dashboard:enabled",
} as const;

/** ISO timestamp for Prismatic filters — N calendar days back from now (UTC). */
export function lookbackSince(days: number): string {
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - days);
  return since.toISOString();
}

/** Clamp user-supplied lookback to [1, detailLookbackMaxDays]. */
export function parseLookbackDays(raw: unknown, fallback = config.detailLookbackDefaultDays): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), config.detailLookbackMaxDays);
}

/** @deprecated use lookbackSince(days) */
export function logLookbackSince(): string {
  return lookbackSince(config.detailLookbackMaxDays);
}
