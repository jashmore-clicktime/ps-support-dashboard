import type { HealthStatus, InstanceHealthRow } from "../types.js";

const CUSTOMERS = [
  "Acme Corp",
  "Initech LLC",
  "Stark Industries",
  "Wayne Enterprises",
  "Globex",
  "Umbrella Co",
  "Hooli",
  "Soylent",
  "Vandelay Industries",
  "Wonka Inc",
  "Cyberdyne",
  "Massive Dynamic",
  "Gringotts",
  "Tyrell Corp",
  "Oscorp",
  "Pied Piper",
  "Dunder Mifflin",
  "Bluth Company",
  "Prestige Worldwide",
  "Nakatomi Trading",
];

// Phase 1 is BambooHR-only; a couple of extra systems are seeded so the system
// filter is meaningful and the multi-integration model is visible.
const SYSTEMS = ["BambooHR", "BambooHR", "BambooHR", "Workday", "ADP"];

function minutesAgo(min: number): string {
  return new Date(Date.now() - min * 60_000).toISOString();
}

function pick<T>(arr: T[], i: number): T {
  return arr[i % arr.length];
}

/** Deterministic-ish status distribution so the table shows a realistic mix. */
function statusFor(i: number): HealthStatus {
  const m = i % 10;
  if (m === 0) return "red";
  if (m === 9) return "grey";
  if (m <= 3) return "yellow";
  return "green";
}

function buildRows(): InstanceHealthRow[] {
  const rows: InstanceHealthRow[] = [];
  for (let i = 0; i < 40; i++) {
    const status = statusFor(i);
    const customerName = pick(CUSTOMERS, i);
    const system = pick(SYSTEMS, i);
    const affectedCount =
      status === "yellow" ? (i % 6) + 1 : status === "red" ? (i % 9) + 3 : 0;
    const lastActivityAt =
      status === "grey" ? null : minutesAgo((i % 11) * 17 + 4);
    rows.push({
      instanceId: `inst_${1000 + i}`,
      customerId: `cust_${200 + i}`,
      customerName,
      customerExternalId: `CT-${4000 + i}`,
      system,
      status,
      affectedCount,
      lastActivityAt,
      issues24h:
        status === "green" || status === "grey"
          ? 0
          : affectedCount + (i % 3),
      lastRefreshedAt: minutesAgo((i % 14) + 1),
    });
  }
  return rows;
}

// Held in a module-level array so the mock "refresh" can mutate timestamps,
// mimicking the in-memory cache behavior described in the spec.
const rows = buildRows();

export function getInstances(filters: {
  system?: string;
  customer?: string;
}): InstanceHealthRow[] {
  const system = filters.system?.trim().toLowerCase();
  const customer = filters.customer?.trim().toLowerCase();
  return rows.filter((r) => {
    if (system && r.system.toLowerCase() !== system) return false;
    if (customer && !r.customerName.toLowerCase().includes(customer))
      return false;
    return true;
  });
}

export function getSystems(): string[] {
  return [...new Set(rows.map((r) => r.system))].sort();
}

/** Mimics a manual per-row refresh: bumps lastRefreshedAt to now. */
export function refreshInstance(instanceId: string): InstanceHealthRow | null {
  const row = rows.find((r) => r.instanceId === instanceId);
  if (!row) return null;
  row.lastRefreshedAt = new Date().toISOString();
  return row;
}
