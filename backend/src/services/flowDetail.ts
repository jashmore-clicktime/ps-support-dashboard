import type { IntegrationModule } from "../integrations/types.js";
import { moduleForIntegration } from "../integrations/registry.js";
import {
  fetchInstanceFlowConfigs,
  findFlowConfigByMatch,
} from "../prismatic/flowInvoke.js";
import { fetchExecutionResultsForInstance } from "../prismatic/executions.js";
import { triggerableFlowsForModule, type MonitoredFlowDef } from "./monitoredFlows.js";
import { buildFlowStatus } from "./flowTiming.js";
import { inferInvokeParams } from "./invokeParams.js";
import type {
  AdditionalAction,
  ExecutionSnapshot,
  FlowStatus,
  InstanceDetail,
} from "./types.js";

const FLOW_TIMING_EXEC_PAGES = 5;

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

async function executionsForFlowTiming(
  instanceId: string,
  fallback: ExecutionSnapshot[]
): Promise<ExecutionSnapshot[]> {
  try {
    const nodes = await fetchExecutionResultsForInstance(
      instanceId,
      FLOW_TIMING_EXEC_PAGES
    );
    return nodes.map((e) => ({
      id: e.id,
      flowName: e.flow.name,
      startedAt: e.startedAt,
      endedAt: e.endedAt,
      error: e.error,
    }));
  } catch {
    return fallback;
  }
}

export async function enrichInstanceDetail(
  detail: Omit<InstanceDetail, "additionalActions"> & { additionalActions?: AdditionalAction[] },
  integrationId: string,
  system: string,
  executions: ExecutionSnapshot[] = []
): Promise<InstanceDetail> {
  const mod = moduleForIntegration(integrationId, system);
  if (!mod) {
    return {
      ...detail,
      flows: detail.flows.map((f) => ({ ...f, invokeParams: [], runnable: false })),
      additionalActions: [],
    };
  }

  const timingExecutions = await executionsForFlowTiming(detail.instanceId, executions);

  try {
    const flowConfigs = await fetchInstanceFlowConfigs(detail.instanceId);
    return {
      ...detail,
      flows: buildDetailFlows(mod, timingExecutions, flowConfigs),
      additionalActions: additionalActionsForModule(mod, flowConfigs),
    };
  } catch {
    return {
      ...detail,
      flows: buildDetailFlows(mod, timingExecutions, []),
      additionalActions: additionalActionsForModule(mod, []),
    };
  }
}

/** Resolve a triggerable flow def by key (detail page + run API). */
export function triggerableFlowByKey(
  mod: IntegrationModule,
  flowKey: string
): MonitoredFlowDef | undefined {
  return triggerableFlowsForModule(mod).find((d) => d.key === flowKey);
}
