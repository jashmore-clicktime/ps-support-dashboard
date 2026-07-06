import type { InstanceHealthRow } from "../types.js";
import { worstHealth } from "./health.js";
import { issuesWithinWindow, type InstanceSnapshot } from "./types.js";

const snapshots = new Map<string, InstanceSnapshot>();
let lastSweepAt: string | null = null;
let sweepInProgress = false;

export function getSnapshot(instanceId: string): InstanceSnapshot | undefined {
  return snapshots.get(instanceId);
}

export function getAllSnapshots(): InstanceSnapshot[] {
  return [...snapshots.values()];
}

export function setSnapshot(snapshot: InstanceSnapshot): void {
  snapshots.set(snapshot.instanceId, snapshot);
}

/** Drop cached snapshots whose ids are not in the current sweep set. */
export function retainSnapshots(instanceIds: Iterable<string>): void {
  const keep = new Set(instanceIds);
  for (const id of snapshots.keys()) {
    if (!keep.has(id)) snapshots.delete(id);
  }
}

export function snapshotToRow(
  snapshot: InstanceSnapshot,
  refreshedAt: string
): InstanceHealthRow {
  const issues24h = issuesWithinWindow(snapshot.activeIssues);
  const status = worstHealth(snapshot.flows, issues24h);
  const lastSuccess = snapshot.flows
    .map((f) => f.lastSuccessAt)
    .filter(Boolean)
    .sort()
    .pop() ?? null;

  return {
    instanceId: snapshot.instanceId,
    customerId: snapshot.customerId,
    customerName: snapshot.customerName,
    customerExternalId: snapshot.customerExternalId,
    system: snapshot.system,
    status,
    affectedCount: issues24h.length,
    lastActivityAt: lastSuccess ?? snapshot.lastExecutedAt,
    issues24h: issues24h.length,
    lastRefreshedAt: snapshot.refreshedAt ?? refreshedAt,
  };
}

export function getLastSweepAt(): string | null {
  return lastSweepAt;
}

export function setLastSweepAt(iso: string): void {
  lastSweepAt = iso;
}

export function isSweepInProgress(): boolean {
  return sweepInProgress;
}

export function setSweepInProgress(v: boolean): void {
  sweepInProgress = v;
}
