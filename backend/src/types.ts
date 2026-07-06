export type HealthStatus = "green" | "yellow" | "red" | "grey";

/**
 * One row in the Overview table. This is the shape the in-memory cache holds
 * per instance (see spec §10). For the thin slice it is served from mock data;
 * later it is computed from Prismatic execution results.
 */
export interface InstanceHealthRow {
  instanceId: string;
  customerId: string;
  customerName: string;
  /** External/CT account number for the customer (used for shareable triage links). */
  customerExternalId: string;
  /** Integration system name, taken from integration.name in Prismatic. */
  system: string;
  status: HealthStatus;
  /** Count of affected records backing a yellow/red badge (0 for green/grey). */
  affectedCount: number;
  /** Most recent successful execution across monitored flows (ISO) or null. */
  lastActivityAt: string | null;
  /** Number of distinct issues seen in the trailing 24h window. */
  issues24h: number;
  /** When this row was last refreshed from the source (ISO). */
  lastRefreshedAt: string;
}
