import { moduleForIntegration } from "../integrations/registry.js";
import type { FlowActionKind, ResponseViewConfig } from "../integrations/types.js";
import {
  fetchInstanceFlowConfigs,
  findFlowConfigByMatch,
  invokeInstanceFlowWebhook,
} from "../prismatic/flowInvoke.js";
import { fetchInstanceMeta, fetchExecutionStepOutput, fetchLatestFlowStepOutput } from "../prismatic/executions.js";
import { triggerableFlowByKey } from "./flowDetail.js";
import {
  buildInvokePayload,
  inferInvokeParams,
  validateInvokeParams,
  type ResolvedInvokeParam,
} from "./invokeParams.js";
import type { AdditionalAction, FlowStatus, FlowViewResult } from "./types.js";
import { refreshSingleInstance } from "./instanceService.js";
import { getSnapshot } from "./cache.js";
import { enrichInstanceDetail } from "./flowDetail.js";
import {
  extractViewData,
  parseExecutionIdFromWebhookBody,
} from "./responseView.js";

const POST_RUN_REFRESH_MS = 2500;

export interface RunFlowResult {
  ok: boolean;
  message: string;
  executionHint?: string;
  view?: FlowViewResult;
  flows: FlowStatus[];
  additionalActions: AdditionalAction[];
  lastRefreshedAt: string | null;
}

interface RunTarget {
  match: string;
  label: string;
  invokeParams: ResolvedInvokeParam[];
  actionKind: FlowActionKind;
  responseView?: ResponseViewConfig;
}

async function resolveRunTarget(
  instanceId: string,
  integrationId: string,
  system: string,
  options: { flowKey?: string; actionId?: string }
): Promise<RunTarget> {
  const mod = moduleForIntegration(integrationId, system);
  if (!mod) throw new Error("No integration module configured for this instance");

  if (options.flowKey) {
    const def = triggerableFlowByKey(mod, options.flowKey);
    if (!def) throw new Error(`Unknown flow: ${options.flowKey}`);
    if (!def.allowManualRun) {
      throw new Error(`Flow "${def.label}" cannot be run manually from the dashboard`);
    }
    const flowConfigs = await fetchInstanceFlowConfigs(instanceId);
    const config = findFlowConfigByMatch(flowConfigs, def.runMatch);
    return {
      match: def.runMatch,
      label: def.label,
      actionKind: def.actionKind,
      responseView: def.responseView,
      invokeParams: inferInvokeParams(
        config?.flowName ?? def.runMatch,
        def.label,
        def.runDescription,
        def.runParams
      ),
    };
  }

  if (options.actionId) {
    const action = (mod.additionalActions ?? []).find((a) => a.id === options.actionId);
    if (!action) throw new Error(`Unknown action: ${options.actionId}`);
    const flowConfigs = await fetchInstanceFlowConfigs(instanceId);
    const config = findFlowConfigByMatch(flowConfigs, action.match);
    return {
      match: action.match,
      label: action.label,
      actionKind: action.actionKind ?? "run",
      responseView: action.responseView,
      invokeParams: inferInvokeParams(
        config?.flowName ?? action.match,
        action.label,
        action.description,
        action.params
      ),
    };
  }

  throw new Error("flowKey or actionId is required");
}

async function buildRunFlowResult(
  instanceId: string,
  meta: Awaited<ReturnType<typeof fetchInstanceMeta>>,
  target: RunTarget,
  bodyText: string,
  refreshed: boolean
): Promise<RunFlowResult> {
  const snapshot = refreshed ? getSnapshot(instanceId) : null;
  const enriched = await enrichInstanceDetail(
    {
      instanceId,
      customerName: meta.customer.name,
      customerExternalId: meta.customer.externalId ?? "",
      system: meta.integration.name,
      flows: snapshot?.flows ?? [],
      activeIssues: snapshot?.activeIssues ?? [],
      configGroups: [],
      lastRefreshedAt: snapshot?.refreshedAt ?? null,
    },
    meta.integration.id,
    meta.integration.name,
    snapshot?.executions ?? []
  );

  return {
    ok: true,
    message: refreshed
      ? `${target.label} started successfully`
      : `${target.label} loaded`,
    executionHint: bodyText ? bodyText.slice(0, 300) : undefined,
    flows: enriched.flows,
    additionalActions: enriched.additionalActions ?? [],
    lastRefreshedAt: enriched.lastRefreshedAt ?? null,
  };
}

export async function runInstanceFlowAction(
  instanceId: string,
  options: { flowKey?: string; actionId?: string; params?: Record<string, string> }
): Promise<RunFlowResult> {
  const meta = await fetchInstanceMeta(instanceId);
  const target = await resolveRunTarget(instanceId, meta.integration.id, meta.integration.name, {
    flowKey: options.flowKey,
    actionId: options.actionId,
  });

  const paramError = validateInvokeParams(target.invokeParams, options.params ?? {});
  if (paramError) {
    throw new Error(paramError);
  }

  const flowConfigs = await fetchInstanceFlowConfigs(instanceId);
  const config = findFlowConfigByMatch(flowConfigs, target.match);
  if (!config?.webhookUrl) {
    throw new Error(
      `Flow "${target.match}" is not deployed on this instance (no webhook URL). It may not exist yet.`
    );
  }

  const payload = buildInvokePayload(target.invokeParams, options.params ?? {});
  const invokeStartedAt = Date.now();
  const { status, bodyText } = await invokeInstanceFlowWebhook(config.webhookUrl, payload);

  if (status < 200 || status >= 300) {
    throw new Error(
      `Flow invocation failed (HTTP ${status})${bodyText ? `: ${bodyText.slice(0, 200)}` : ""}`
    );
  }

  if (target.actionKind === "view") {
    const renderer = target.responseView?.renderer ?? "json";
    let data = extractViewData(bodyText, target.responseView);

    // Async flows return `{ executionId }` instead of the Stop Execution body.
    if (data == null) {
      const executionId = parseExecutionIdFromWebhookBody(bodyText);
      if (executionId) {
        for (const delayMs of [0, 1500, 3000, 5000, 8000, 12000]) {
          if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
          const step = await fetchExecutionStepOutput(executionId);
          if (step.error && step.endedAt) {
            throw new Error(step.error);
          }
          // Wait until execution finishes so Stop Execution output is complete.
          if (!step.endedAt) continue;
          data = step.data;
          break;
        }
      } else {
        const sinceIso = new Date(invokeStartedAt - 5000).toISOString();
        for (const delayMs of [0, 1500, 3000, 5000]) {
          if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
          data = await fetchLatestFlowStepOutput(instanceId, config.flowName, sinceIso);
          if (data != null) break;
        }
      }
    }

    const base = await buildRunFlowResult(instanceId, meta, target, bodyText, false);
    return {
      ...base,
      view: {
        renderer,
        title: target.label,
        data: data ?? { error: "No response data from flow" },
      },
    };
  }

  await new Promise((r) => setTimeout(r, POST_RUN_REFRESH_MS));
  await refreshSingleInstance(instanceId);
  return buildRunFlowResult(instanceId, meta, target, bodyText, true);
}
