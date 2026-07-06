import { config } from "../config.js";
import { bambooHrModule } from "./bamboohr.js";
import type { IntegrationModule } from "./types.js";

const DASHBOARD_LABEL = config.dashboardLabel;

export function integrationAllowlist(): string[] {
  return (process.env.DASHBOARD_INTEGRATION_NAMES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isDashboardEnabled(labels: string[] | null | undefined): boolean {
  return labels?.includes(DASHBOARD_LABEL) ?? false;
}

export function isDashboardIntegration(
  name: string,
  labels: string[] | null | undefined
): boolean {
  if (isDashboardEnabled(labels)) return true;
  const allow = integrationAllowlist();
  return allow.some((a) => a.toLowerCase() === name.toLowerCase());
}

/** All registered integration modules (expand as new systems are onboarded). */
export const integrationModules: IntegrationModule[] = [bambooHrModule];

/** Resolve config module by Prismatic integration name (not version-specific). */
export function moduleForIntegration(
  _integrationId: string,
  integrationName?: string
): IntegrationModule | undefined {
  if (!integrationName) return undefined;
  const normalized = integrationName.toLowerCase();
  return integrationModules.find(
    (m) =>
      m.integrationName.toLowerCase() === normalized ||
      m.displayName?.toLowerCase() === normalized
  );
}
