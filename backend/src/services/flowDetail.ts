import type { IntegrationModule } from "../integrations/types.js";
import { moduleForIntegration } from "../integrations/registry.js";
import {
  fetchInstanceFlowConfigs,
  findFlowConfigByMatch,
  type FlowSchedule,
  type InstanceFlowConfig,
} from "../prismatic/flowInvoke.js";
import { triggerableFlowsForModule, type MonitoredFlowDef } from "./monitoredFlows.js";
import { buildFlowStatus, resolveFlowTimingContext } from "./flowTiming.js";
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

function flowToSupportAction(flow: FlowStatus, def: MonitoredFlowDef): AdditionalAction {
  return {
    id: flow.key,
    flowKey: flow.key,
    label: flow.label,
    description: flow.runDescription ?? "",
    invokeParams: flow.invokeParams ?? [],
    runnable: flow.runnable ?? false,
    invokeFlowName: flow.invokeFlowName,
    actionKind: def.actionKind,
    responseView: def.responseView,
  };
}

function buildDetailFlowSets(
  mod: IntegrationModule,
  executions: ExecutionSnapshot[],
  flowConfigs: InstanceFlowConfig[],
  schedulesByFlowName: Map<string, FlowSchedule>
): { primaryFlows: FlowStatus[]; supportActions: AdditionalAction[] } {
  const defs = triggerableFlowsForModule(mod);
  const enriched = defs.map((def) => {
    const timing = resolveFlowTimingContext(def, flowConfigs, schedulesByFlowName);
    return {
      def,
      flow: enrichFlowRunMeta(
        buildFlowStatus(def, executions, timing),
        def,
        flowConfigs
      ),
    };
  });

  const primaryFlows = enriched
    .filter((e) => e.def.detailSection === "primary")
    .map((e) => e.flow);
  const supportActions = [
    ...enriched
      .filter((e) => e.def.detailSection === "support")
      .map((e) => flowToSupportAction(e.flow, e.def)),
    ...additionalActionsForModule(mod, flowConfigs),
  ];

  return { primaryFlows, supportActions };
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
  options?: {
    flowConfigs?: InstanceFlowConfig[];
    schedulesByFlowName?: Map<string, FlowSchedule>;
  }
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
  const schedulesByFlowName = options?.schedulesByFlowName ?? new Map();
  const { primaryFlows, supportActions } = buildDetailFlowSets(
    mod,
    executions,
    flowConfigs,
    schedulesByFlowName
  );

  return {
    ...detail,
    flows: primaryFlows,
    additionalActions: supportActions,
  };
}

/** Resolve a triggerable flow def by key (detail page + run API). */
export function triggerableFlowByKey(
  mod: IntegrationModule,
  flowKey: string
): MonitoredFlowDef | undefined {
  return triggerableFlowsForModule(mod).find((d) => d.key === flowKey);
}
