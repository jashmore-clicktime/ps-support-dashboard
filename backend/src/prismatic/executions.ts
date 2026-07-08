import { decode as decodeMsgpack } from "@msgpack/msgpack";
import { lookbackSince } from "../config.js";
import { flowMatches } from "../services/monitoredFlows.js";
import { parseConfigPageKeyMap } from "../services/configDisplay.js";
import { unwrapStepResults } from "../services/responseView.js";
import { graphql, paginate } from "./client.js";

export async function fetchLatestFlowStepOutput(
  instanceId: string,
  flowNameMatch: string,
  sinceIso: string
): Promise<unknown> {
  const data: {
    executionResults: {
      nodes: {
        id: string;
        startedAt: string;
        endedAt: string | null;
        error: string | null;
        flow: { name: string };
        stepResults: {
          nodes: { stepName: string; resultsUrl: string | null; endedAt: string | null }[];
        };
      }[];
    };
  } = await graphql(
    `query RecentExecutionSteps($instance: ID!, $since: DateTime!) {
      executionResults(
        instance: $instance
        startedAt_Gte: $since
        first: 10
        sortBy: [{ field: STARTED_AT, direction: DESC }]
      ) {
        nodes {
          id
          startedAt
          endedAt
          error
          flow { name }
          stepResults(first: 50) {
            nodes { stepName resultsUrl endedAt }
          }
        }
      }
    }`,
    { instance: instanceId, since: sinceIso }
  );

  const execution = data.executionResults.nodes.find((ex) =>
    flowMatches(ex.flow.name, flowNameMatch)
  );
  if (!execution) return null;
  return readPreferredStepOutput(execution.stepResults.nodes);
}

export async function fetchExecutionStepOutput(executionId: string): Promise<{
  endedAt: string | null;
  error: string | null;
  data: unknown;
}> {
  const data: {
    executionResult: {
      id: string;
      endedAt: string | null;
      error: string | null;
      stepResults: {
        nodes: { stepName: string; resultsUrl: string | null; endedAt: string | null }[];
      };
    } | null;
  } = await graphql(
    `query ExecutionStepOutput($id: ID!) {
      executionResult(id: $id) {
        id
        endedAt
        error
        stepResults(first: 50) {
          nodes { stepName resultsUrl endedAt }
        }
      }
    }`,
    { id: executionId }
  );

  if (!data.executionResult) {
    return { endedAt: null, error: "Execution not found", data: null };
  }

  return {
    endedAt: data.executionResult.endedAt,
    error: data.executionResult.error,
    data: await readPreferredStepOutput(data.executionResult.stepResults.nodes),
  };
}

async function parseStepResultsPayload(res: Response): Promise<unknown> {
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length === 0) return null;

  // Prismatic step result downloads are MessagePack; fall back to JSON.
  try {
    return decodeMsgpack(buf);
  } catch {
    /* try JSON */
  }
  try {
    const text = new TextDecoder().decode(buf);
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * Flow response for view actions = output of the final completed step
 * (whatever ended last), unwrapped from Prismatic step wrappers.
 */
async function readPreferredStepOutput(
  nodes: { stepName: string; resultsUrl: string | null; endedAt: string | null }[]
): Promise<unknown> {
  const completed = nodes
    .filter((s) => s.resultsUrl && s.endedAt && !/^trigger$/i.test(s.stepName))
    .sort(
      (a, b) => new Date(a.endedAt!).getTime() - new Date(b.endedAt!).getTime()
    );

  const finalStep = completed[completed.length - 1];
  if (!finalStep?.resultsUrl) return null;

  try {
    const res = await fetch(finalStep.resultsUrl);
    if (!res.ok) return null;
    const parsed = await parseStepResultsPayload(res);
    return unwrapStepResults(parsed);
  } catch {
    return null;
  }
}

export interface ExecutionResultNode {
  id: string;
  startedAt: string;
  endedAt: string | null;
  error: string | null;
  instance: { id: string; name: string };
  flow: { id: string; name: string };
}

export interface LogNode {
  id: string;
  timestamp: string;
  message: string;
  severity: string;
}

const EXECUTION_RESULTS = `
  query ExecutionResults($integration: ID, $instance: ID, $after: String, $startedAtGte: DateTime) {
    executionResults(
      integration: $integration
      instance: $instance
      startedAt_Gte: $startedAtGte
      after: $after
      first: 100
      sortBy: [{ field: STARTED_AT, direction: DESC }]
    ) {
      nodes {
        id
        startedAt
        endedAt
        error
        instance { id name }
        flow { id name }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const LOGS_FOR_EXECUTION = `
  query LogsForExecution($id: ID!, $after: String) {
    executionResult(id: $id) {
      logs(
        after: $after
        first: 100
        sortBy: [{ field: TIMESTAMP, direction: ASC }]
      ) {
        nodes {
          id
          timestamp
          message
          severity
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

export interface InstanceConfigVariable {
  key: string;
  value: string | null;
  dataType: string | null;
  description: string | null;
}

const GET_INSTANCE = `
  query GetInstance($id: ID!, $after: String) {
    instance(id: $id) {
      id
      name
      lastExecutedAt
      customer { id name externalId }
      integration { id name }
      configVariables(after: $after, first: 100) {
        nodes {
          value
          status
          requiredConfigVariable {
            key
            dataType
            description
          }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

export async function fetchExecutionResultsForIntegration(
  integrationId: string,
  maxPages = 15,
  lookbackDays?: number
): Promise<ExecutionResultNode[]> {
  const since = lookbackSince(lookbackDays ?? 1);
  const all: ExecutionResultNode[] = [];
  let after: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const data: {
      executionResults: {
        nodes: ExecutionResultNode[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } = await graphql(EXECUTION_RESULTS, {
      integration: integrationId,
      after,
      startedAtGte: since,
    });
    all.push(...data.executionResults.nodes);
    if (!data.executionResults.pageInfo.hasNextPage) break;
    after = data.executionResults.pageInfo.endCursor;
  }
  return all;
}

export async function fetchExecutionResultsForInstance(
  instanceId: string,
  maxPages = 5,
  lookbackDays?: number
): Promise<ExecutionResultNode[]> {
  const since = lookbackSince(lookbackDays ?? 1);
  const all: ExecutionResultNode[] = [];
  let after: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const data: {
      executionResults: {
        nodes: ExecutionResultNode[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } = await graphql(EXECUTION_RESULTS, {
      instance: instanceId,
      after,
      startedAtGte: since,
    });
    all.push(...data.executionResults.nodes);
    if (!data.executionResults.pageInfo.hasNextPage) break;
    after = data.executionResults.pageInfo.endCursor;
  }
  return all;
}


/** Merge execution lists by id, newest first. */
export function mergeExecutionsById(
  ...lists: ExecutionResultNode[][]
): ExecutionResultNode[] {
  const byId = new Map<string, ExecutionResultNode>();
  for (const list of lists) {
    for (const ex of list) byId.set(ex.id, ex);
  }
  return [...byId.values()].sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );
}

/** Instance execution history for snapshot building (paginated, newest first). */
export async function fetchInstanceExecutionsForSnapshot(
  instanceId: string,
  maxPages = 5,
  lookbackDays?: number
): Promise<ExecutionResultNode[]> {
  return fetchExecutionResultsForInstance(instanceId, maxPages, lookbackDays);
}

const LOGS_FOR_INSTANCE = `
  query LogsForInstance($id: ID!, $after: String) {
    instance(id: $id) {
      logs(
        after: $after
        first: 100
        sortBy: [{ field: TIMESTAMP, direction: DESC }]
      ) {
        nodes {
          id
          timestamp
          message
          severity
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`;

export async function fetchRecentLogsForInstance(
  instanceId: string,
  maxPages = 10,
  lookbackDays?: number
): Promise<LogNode[]> {
  const sinceMs = new Date(lookbackSince(lookbackDays ?? 1)).getTime();
  const all: LogNode[] = [];
  let after: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const data: {
      instance: {
        logs: {
          nodes: LogNode[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      } | null;
    } = await graphql(LOGS_FOR_INSTANCE, { id: instanceId, after });
    if (!data.instance) break;

    let pastLookback = false;
    for (const node of data.instance.logs.nodes) {
      if (new Date(node.timestamp).getTime() < sinceMs) {
        pastLookback = true;
        break;
      }
      all.push(node);
    }
    if (pastLookback || !data.instance.logs.pageInfo.hasNextPage) break;
    after = data.instance.logs.pageInfo.endCursor;
  }
  return all;
}

export async function fetchLogsForExecution(executionId: string): Promise<LogNode[]> {
  return paginate<LogNode>(async (after) => {
    const data = await graphql<{
      executionResult: {
        logs: {
          nodes: LogNode[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      } | null;
    }>(LOGS_FOR_EXECUTION, { id: executionId, after });
    return (
      data.executionResult?.logs ?? {
        nodes: [],
        pageInfo: { hasNextPage: false, endCursor: null },
      }
    );
  });
}

export interface InstanceConfigNode {
  id: string;
  name: string;
  enabled: boolean;
  lastExecutedAt: string | null;
  customer: { id: string; name: string; externalId: string | null };
  integration: { id: string; name: string; category: string | null };
}

const configPageMapCache = new Map<string, Record<string, string>>();

export async function fetchIntegrationConfigPageMap(
  integrationId: string
): Promise<Record<string, string>> {
  const cached = configPageMapCache.get(integrationId);
  if (cached) return cached;

  const data = await graphql<{ integration: { configPages: string } | null }>(
    `query IntegrationConfigPages($id: ID!) {
      integration(id: $id) { configPages }
    }`,
    { id: integrationId }
  );
  if (!data.integration) {
    throw new Error(`Integration not found: ${integrationId}`);
  }
  const map = parseConfigPageKeyMap(data.integration.configPages);
  configPageMapCache.set(integrationId, map);
  return map;
}

export async function fetchInstanceConfigVariables(
  id: string
): Promise<InstanceConfigVariable[]> {
  const all: InstanceConfigVariable[] = [];
  let after: string | null = null;
  for (;;) {
    const data: {
      instance: {
        configVariables: {
          nodes: {
            value: string | null;
            status: string | null;
            requiredConfigVariable: {
              key: string;
              dataType: string | null;
              description: string | null;
            } | null;
          }[];
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
        };
      } | null;
    } = await graphql(GET_INSTANCE, { id, after });
    if (!data.instance) throw new Error(`Instance not found: ${id}`);
    for (const node of data.instance.configVariables.nodes) {
      const rcv = node.requiredConfigVariable;
      if (!rcv?.key) continue;
      all.push({
        key: rcv.key,
        value: node.value,
        dataType: rcv.dataType ?? null,
        description: rcv.description ?? null,
      });
    }
    if (!data.instance.configVariables.pageInfo.hasNextPage) break;
    after = data.instance.configVariables.pageInfo.endCursor;
  }
  return all;
}

/** Instance metadata only — no config variable pagination. */
export async function fetchInstanceMeta(id: string): Promise<InstanceConfigNode> {
  const data = await graphql<{ instance: InstanceConfigNode | null }>(
    `query GetInstanceMeta($id: ID!) {
      instance(id: $id) {
        id name enabled lastExecutedAt
        customer { id name externalId }
        integration { id name category }
      }
    }`,
    { id }
  );
  if (!data.instance) throw new Error(`Instance not found: ${id}`);
  return data.instance;
}

/** @deprecated use fetchInstanceMeta + fetchInstanceConfigVariables */
export async function fetchInstanceConfig(id: string): Promise<InstanceConfigNode & {
  configVariables: { nodes: { key: string; value: string | null }[] };
}> {
  const vars = await fetchInstanceConfigVariables(id);
  const data = await graphql<{ instance: InstanceConfigNode | null }>(
    `query GetInstanceMeta($id: ID!) { instance(id: $id) { id name lastExecutedAt customer { id name externalId } integration { id name } } }`,
    { id }
  );
  if (!data.instance) throw new Error(`Instance not found: ${id}`);
  return {
    ...data.instance,
    configVariables: { nodes: vars.map((v) => ({ key: v.key, value: v.value })) },
  };
}
