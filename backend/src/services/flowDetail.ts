import type { IntegrationModule } from "../integrations/types.js";
import { moduleForIntegration } from "../integrations/registry.js";
import {
  fetchInstanceFlowConfigs,
  findFlowConfigByMatch,
  type InstanceFlowConfig,
} from "../prismatic/flowInvoke.js";
import { triggerableFlowsForModule, type MonitoredFlowDef } from "./monitoredFlows.js";
import { buildFlowStatus } from "./flowTiming.js";
import { inferInvokeParams } from "./invokeParams.js";
import type {
  AdditionalAction,
  ExecutionSnapshot,
  FlowStatus,
  InstanceDetail,
} from "./types.js";

function enrichFlowRunMeta(
  flow: FlowStatus,
  def: MonitoredFlowDef,
  flowConfigs: Awaited<ReturnType<typeof fetchInstanceFlowConfigs>>
): FlowStatus {
  const config = findFlowConfigByMatch(flowConfigs, def.runMatch);
  const invokeParams = inferInvokeParams(
    config?.flowName ?? def.runMatch,
    def.label,
    def.runDescription,
    def.runParams
  );
  return {
    ...flow,
    runDescription: def.runDescription,
    invokeParams: def.allowManualRun ? invokeParams : [],
    allowManualRun: def.allowManualRun,
    runnable: def.allowManualRun && Boolean(config?.webhookUrl),
    invokeFlowName: config?.flowName ?? def.runMatch,
    actionKind: def.actionKind,
    responseView: def.responseView,
  };
}

function buildDetailFlows(
  mod: IntegrationModule,
  executions: ExecutionSnapshot[],
  flowConfigs: Awaited<ReturnType<typeof fetchInstanceFlowConfigs>>
): FlowStatus[] {
  const defs = triggerableFlowsForModule(mod);
  return defs.map((def) =>
    enrichFlowRunMeta(buildFlowStatus(def, executions), def, flowConfigs)
  );
}

export function additionalActionsForModule(
  mod: IntegrationModule,
  flowConfigs: Awaited<ReturnType<typeof fetchInstanceFlowConfigs>>
): AdditionalAction[] {
  return (mod.additionalActions ?? []).map((action) => {
    const config = findFlowConfigByMatch(flowConfigs, action.match);
    const invokeParams = inferInvokeParams(
      config?.flowName ?? action.match,
      action.label,
      action.description,
      action.params
    );
    return {
      id: action.id,
      label: action.label,
      description: action.description,
      invokeParams,
      runnable: Boolean(config?.webhookUrl),
      invokeFlowName: config?.flowName ?? action.match,
      actionKind: action.actionKind ?? "run",
      responseView: action.responseView,
    };
  });
}

async function resolveFlowConfigs(
  instanceId: string,
  prefetched?: InstanceFlowConfig[]
): Promise<InstanceFlowConfig[]> {
  if (prefetched) return prefetched;
  try {
    return await fetchInstanceFlowConfigs(instanceId);
  } catch {
    return [];
  }
}

export async function enrichInstanceDetail(
  detail: Omit<InstanceDetail, "additionalActions"> & { additionalActions?: AdditionalAction[] },
  integrationId: string,
  system: string,
  executions: ExecutionSnapshot[] = [],
  options?: { flowConfigs?: InstanceFlowConfig[] }
): Promise<InstanceDetail> {
  const mod = moduleForIntegration(integrationId, system);
  if (!mod) {
    return {
      ...detail,
      flows: detail.flows.map((f) => ({ ...f, invokeParams: [], runnable: false })),
      additionalActions: [],
    };
  }

  const flowConfigs = await resolveFlowConfigs(detail.instanceId, options?.flowConfigs);
  return {
    ...detail,
    flows: buildDetailFlows(mod, executions, flowConfigs),
    additionalActions: additionalActionsForModule(mod, flowConfigs),
  };
}

/** Resolve a triggerable flow def by key (detail page + run API). */
export function triggerableFlowByKey(
  mod: IntegrationModule,
  flowKey: string
): MonitoredFlowDef | undefined {
  return triggerableFlowsForModule(mod).find((d) => d.key === flowKey);
}
