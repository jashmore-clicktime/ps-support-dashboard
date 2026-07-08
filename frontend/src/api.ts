import type { InstanceDetail, InstanceHealthRow, FlowViewResult } from "./types.ts";

export interface InstancesResponse {
  instances: InstanceHealthRow[];
  refreshedAt: string;
}

export interface RunFlowResponse {
  ok: boolean;
  message: string;
  executionHint?: string;
  view?: FlowViewResult;
  flows: InstanceDetail["flows"];
  additionalActions: InstanceDetail["additionalActions"];
  lastRefreshedAt: string | null;
}

export async function fetchHealth(): Promise<{
  ok: boolean;
  mode: "mock" | "prismatic";
  overviewLookbackDays: number;
  detailLookbackMaxDays: number;
  detailLookbackDefaultDays: number;
}> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(`Health check failed (${res.status})`);
  return res.json();
}

export async function triggerSweep(): Promise<void> {
  const res = await fetch("/api/sweep", { method: "POST" });
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) detail = `: ${body.error}`;
    } catch {
      /* ignore non-JSON body */
    }
    throw new Error(`Failed to sweep (${res.status})${detail}`);
  }
}

export async function fetchInstances(filters: {
  system?: string;
  customer?: string;
}): Promise<InstancesResponse> {
  const params = new URLSearchParams();
  if (filters.system) params.set("system", filters.system);
  if (filters.customer) params.set("customer", filters.customer);
  const res = await fetch(`/api/instances?${params.toString()}`);
  if (!res.ok) throw new Error(`Failed to load instances (${res.status})`);
  return res.json();
}

export async function fetchSystems(): Promise<string[]> {
  const res = await fetch("/api/systems");
  if (!res.ok) throw new Error(`Failed to load systems (${res.status})`);
  const data = (await res.json()) as { systems: string[] };
  return data.systems;
}

export async function refreshInstance(
  instanceId: string,
  lookbackDays: number
): Promise<InstanceHealthRow> {
  const res = await fetch(`/api/instances/${instanceId}/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lookbackDays }),
  });
  if (!res.ok) throw new Error(`Failed to refresh (${res.status})`);
  const data = (await res.json()) as { instance: InstanceHealthRow };
  return data.instance;
}

export async function fetchInstanceDetail(
  instanceId: string,
  options: { lookbackDays?: number; refresh?: boolean } = {}
): Promise<InstanceDetail> {
  const params = new URLSearchParams();
  if (options.lookbackDays !== undefined) {
    params.set("lookbackDays", String(options.lookbackDays));
  }
  if (options.refresh === false) {
    params.set("refresh", "false");
  }
  const qs = params.toString();
  const res = await fetch(`/api/instances/${instanceId}${qs ? `?${qs}` : ""}`);
  if (!res.ok) throw new Error(`Failed to load instance (${res.status})`);
  const data = (await res.json()) as { instance: InstanceDetail };
  return data.instance;
}

export async function runMonitoredFlow(
  instanceId: string,
  flowKey: string,
  params: Record<string, string>
): Promise<RunFlowResponse> {
  const res = await fetch(`/api/instances/${instanceId}/flows/${flowKey}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ params }),
  });
  const data = (await res.json()) as RunFlowResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Flow run failed (${res.status})`);
  return data;
}

export async function runAdditionalAction(
  instanceId: string,
  actionId: string,
  params: Record<string, string>
): Promise<RunFlowResponse> {
  const res = await fetch(
    `/api/instances/${instanceId}/actions/${actionId}/run`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ params }),
    }
  );
  const data = (await res.json()) as RunFlowResponse & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Action run failed (${res.status})`);
  return data;
}
