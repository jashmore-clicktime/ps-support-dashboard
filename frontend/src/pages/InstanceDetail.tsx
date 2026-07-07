import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  fetchInstanceDetail,
  refreshInstance,
  runAdditionalAction,
  runMonitoredFlow,
} from "../api.ts";
import type {
  ActiveIssue,
  AdditionalAction,
  EntityType,
  FlowInvokeParam,
  FlowStatus,
  FlowViewResult,
  InstanceDetail,
  IssueDetail,
} from "../types.ts";
import { formatRelative } from "../util/time.ts";
import { getConfigValueDisplay } from "../util/configValue.ts";
import { JsonViewModal } from "../components/JsonViewModal.tsx";

const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  USER: "User",
  TIMEOFF: "TimeOff",
  CLIENT: "Client",
  JOB: "Job",
  TASK: "Task",
  TIMESHEET: "Timesheet",
};

const ENTITY_TYPE_CLASS: Record<EntityType, string> = {
  USER: "cat--user",
  TIMEOFF: "cat--timeoff",
  CLIENT: "cat--conn",
  JOB: "cat--job",
  TASK: "cat--task",
  TIMESHEET: "cat--timesheet",
};

const POLL_MS = 30_000;
const DETAIL_LOOKBACK_MIN = 1;
const DETAIL_LOOKBACK_MAX = 14;
const DETAIL_LOOKBACK_DEFAULT = 1;

function emptyParams(defs: FlowInvokeParam[] = []): Record<string, string> {
  return Object.fromEntries(defs.map((d) => [d.key, ""]));
}

export function InstanceDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<InstanceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeIsError, setNoticeIsError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [runningFlowKey, setRunningFlowKey] = useState<string | null>(null);
  const [runningActionId, setRunningActionId] = useState<string | null>(null);
  const [flowParams, setFlowParams] = useState<Record<string, Record<string, string>>>(
    {}
  );
  const [actionParams, setActionParams] = useState<
    Record<string, Record<string, string>>
  >({});
  const [jsonView, setJsonView] = useState<FlowViewResult | null>(null);
  const [lookbackDays, setLookbackDays] = useState(DETAIL_LOOKBACK_DEFAULT);
  const [, setTick] = useState(0);

  const showNotice = useCallback((msg: string, isError = false) => {
    setNotice(msg);
    setNoticeIsError(isError);
    setTimeout(() => setNotice(null), isError ? 6000 : 4000);
  }, []);

  const syncParamState = useCallback((data: InstanceDetail) => {
    setFlowParams((prev) => {
      const next = { ...prev };
      for (const flow of data.flows) {
        if (!next[flow.key]) {
          next[flow.key] = emptyParams(flow.invokeParams);
        }
      }
      return next;
    });
    setActionParams((prev) => {
      const next = { ...prev };
      for (const action of data.additionalActions ?? []) {
        if (!next[action.id]) {
          next[action.id] = emptyParams(action.invokeParams);
        }
      }
      return next;
    });
  }, []);

  const loadDetail = useCallback(
    async (opts?: { silent?: boolean }) => {
      const { silent = false } = opts ?? {};
      if (!id) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await fetchInstanceDetail(id, {
          lookbackDays,
          refresh: false,
        });
        setDetail(data);
        syncParamState(data);
        if (silent) setError(null);
      } catch (e: unknown) {
        if (!silent) {
          setError(e instanceof Error ? e.message : "Failed to load");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id, lookbackDays, syncParamState]
  );

  useEffect(() => {
    setLookbackDays(DETAIL_LOOKBACK_DEFAULT);
  }, [id]);

  useEffect(() => {
    if (!id) return;
    void loadDetail();
  }, [id, loadDetail]);

  useEffect(() => {
    if (!id || lookbackDays <= DETAIL_LOOKBACK_DEFAULT) return;
    void (async () => {
      setRefreshing(true);
      setError(null);
      try {
        await refreshInstance(id, lookbackDays);
        const data = await fetchInstanceDetail(id, { lookbackDays, refresh: false });
        setDetail(data);
        syncParamState(data);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Failed to refresh");
      } finally {
        setRefreshing(false);
      }
    })();
  }, [id, lookbackDays, syncParamState]);

  useEffect(() => {
    const interval = setInterval(() => {
      setTick((n) => n + 1);
      void loadDetail({ silent: true });
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [loadDetail]);

  async function onRefresh() {
    if (!id) return;
    setRefreshing(true);
    setError(null);
    try {
      await refreshInstance(id, lookbackDays);
      const data = await fetchInstanceDetail(id, { lookbackDays, refresh: false });
      setDetail(data);
      syncParamState(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to refresh");
    } finally {
      setRefreshing(false);
    }
  }

  function applyRunResult(
    flows: FlowStatus[],
    additionalActions: AdditionalAction[] | undefined,
    lastRefreshedAt: string | null
  ) {
    setDetail((d) =>
      d
        ? {
            ...d,
            flows,
            additionalActions: additionalActions ?? d.additionalActions,
            lastRefreshedAt,
          }
        : d
    );
  }

  async function onRunFlow(flow: FlowStatus) {
    if (!id || runningFlowKey || runningActionId) return;
    setRunningFlowKey(flow.key);
    try {
      const result = await runMonitoredFlow(
        id,
        flow.key,
        flowParams[flow.key] ?? emptyParams(flow.invokeParams)
      );
      applyRunResult(result.flows, result.additionalActions, result.lastRefreshedAt);
      if (result.view) {
        setJsonView(result.view);
      } else {
        showNotice(result.message);
      }
    } catch (e: unknown) {
      showNotice(e instanceof Error ? e.message : "Flow run failed", true);
    } finally {
      setRunningFlowKey(null);
    }
  }

  async function onRunAction(action: AdditionalAction) {
    if (!id || runningFlowKey || runningActionId) return;
    const params = actionParams[action.id] ?? emptyParams(action.invokeParams);

    if (action.flowKey) {
      setRunningFlowKey(action.flowKey);
      try {
        const result = await runMonitoredFlow(id, action.flowKey, params);
        applyRunResult(result.flows, result.additionalActions, result.lastRefreshedAt);
        if (result.view) {
          setJsonView(result.view);
        } else {
          showNotice(result.message);
        }
      } catch (e: unknown) {
        showNotice(e instanceof Error ? e.message : "Action failed", true);
      } finally {
        setRunningFlowKey(null);
      }
      return;
    }

    setRunningActionId(action.id);
    try {
      const result = await runAdditionalAction(id, action.id, params);
      applyRunResult(result.flows, result.additionalActions, result.lastRefreshedAt);
      if (result.view) {
        setJsonView(result.view);
      } else {
        showNotice(result.message);
      }
    } catch (e: unknown) {
      showNotice(e instanceof Error ? e.message : "Action failed", true);
    } finally {
      setRunningActionId(null);
    }
  }

  if (loading && !detail) return <div className="page-state">Loading…</div>;
  if (error && !detail) return <div className="page-state page-state--error">{error}</div>;
  if (!detail) {
    return (
      <div className="page-state page-state--error">
        Instance not found or failed to load.
      </div>
    );
  }

  const configGroups = detail.configGroups ?? [];
  const flows = detail.flows ?? [];
  const activeIssues = detail.activeIssues ?? [];
  const additionalActions = detail.additionalActions ?? [];
  const issuesByType = activeIssues.reduce<
    Partial<Record<EntityType, ActiveIssue[]>>
  >((acc, issue) => {
    (acc[issue.entityType] ??= []).push(issue);
    return acc;
  }, {});

  const anyRunning = runningFlowKey !== null || runningActionId !== null;

  return (
    <div>
      <button className="btn btn--ghost back-btn" onClick={() => navigate(-1)}>
        ← Back to Overview
      </button>

      <div className="detail-header">
        <div>
          <h1 className="detail-title">{detail.customerName}</h1>
          <div className="detail-meta">
            {detail.system} · Account # {detail.customerExternalId}
          </div>
          <div className="detail-meta detail-meta--refresh">
            Last refreshed{" "}
            {detail.lastRefreshedAt
              ? formatRelative(detail.lastRefreshedAt)
              : "—"}
          </div>
        </div>
        <div className="detail-actions">
          <label className="lookback-control">
            <span className="lookback-control__label">Look back</span>
            <input
              type="number"
              className="lookback-control__input"
              min={DETAIL_LOOKBACK_MIN}
              max={DETAIL_LOOKBACK_MAX}
              value={lookbackDays}
              disabled={loading || refreshing || anyRunning}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (
                  Number.isFinite(n) &&
                  n >= DETAIL_LOOKBACK_MIN &&
                  n <= DETAIL_LOOKBACK_MAX
                ) {
                  setLookbackDays(Math.floor(n));
                }
              }}
            />
            <span className="lookback-control__suffix">
              {lookbackDays === 1 ? "day" : "days"}
            </span>
          </label>
          <button
            className="btn"
            onClick={() => void onRefresh()}
            disabled={refreshing || anyRunning}
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`notice ${noticeIsError ? "notice--error" : "notice--info"}`}
        >
          {notice}
        </div>
      )}

      <div className="detail-grid">
        <section className="card">
          <h2 className="card-title">
            Active Issues
            {activeIssues.length > 0 && (
              <span className="card-count">{activeIssues.length}</span>
            )}
          </h2>
          <p className="card-lead">
            Issues from the past {lookbackDays} {lookbackDays === 1 ? "day" : "days"}.
          </p>
          {activeIssues.length === 0 ? (
            <p className="empty-state">No active issues — all entities syncing cleanly.</p>
          ) : (
            <div className="issues-scroll">
              {Object.entries(issuesByType).map(([type, issues]) => (
                <div key={type} className="issue-group">
                  <div
                    className={`issue-group-label ${ENTITY_TYPE_CLASS[type as EntityType]}`}
                  >
                    {ENTITY_TYPE_LABELS[type as EntityType]}
                    <span className="issue-group-count">{issues!.length}</span>
                  </div>
                  <table className="mini-table">
                    <thead>
                      <tr>
                        <th>Entity ID</th>
                        <th>Entity</th>
                        <th>Severity</th>
                        <th>Code</th>
                        <th>Message</th>
                        <th>Details</th>
                        <th>Failing since</th>
                      </tr>
                    </thead>
                    <tbody>
                      {issues!.map((issue) => (
                        <tr key={`${issue.entityId}-${issue.code}`}>
                          <td className="mono">{issue.entityId}</td>
                          <td>{issue.entityDesc}</td>
                          <td>
                            <span
                              className={`sev-chip sev-chip--${issue.severity}`}
                            >
                              {issue.severity}
                            </span>
                          </td>
                          <td>
                            <span className="code-chip">{issue.code}</span>
                          </td>
                          <td>{issue.message}</td>
                          <td>
                            <IssueDetailsCell details={issue.details} />
                          </td>
                          <td className="muted">
                            {formatRelative(issue.failingSince)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Primary Flows</h2>
          <p className="card-lead">
            Scheduled and event-driven headwaters — health, last run, and next run.
            Use <strong>Run Now</strong> on scheduled flows to trigger early.
          </p>
          <table className="mini-table flow-table flow-table--actions">
            <thead>
              <tr>
                <th>Flow</th>
                <th>Type</th>
                <th>Last run</th>
                <th>Next run</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {flows.map((flow) => (
                <FlowRunRow
                  key={flow.key}
                  flow={flow}
                  params={flowParams[flow.key] ?? emptyParams(flow.invokeParams)}
                  onParamChange={(key, value) =>
                    setFlowParams((prev) => ({
                      ...prev,
                      [flow.key]: { ...prev[flow.key], [key]: value },
                    }))
                  }
                  onRun={() => void onRunFlow(flow)}
                  running={runningFlowKey === flow.key}
                  disabled={anyRunning && runningFlowKey !== flow.key}
                />
              ))}
            </tbody>
          </table>
        </section>

        {additionalActions.length > 0 && (
          <section className="card">
            <h2 className="card-title">Additional Support Actions</h2>
            <p className="card-lead">
              On-demand syncs, troubleshooting views, and connection tests.
            </p>
            <div className="action-grid">
              {additionalActions.map((action) => {
                const running = action.flowKey
                  ? runningFlowKey === action.flowKey
                  : runningActionId === action.id;
                const blocked =
                  anyRunning &&
                  !running &&
                  (action.flowKey
                    ? runningFlowKey !== action.flowKey
                    : runningActionId !== action.id);

                return (
                  <AdditionalActionCard
                    key={action.id}
                    action={action}
                    params={actionParams[action.id] ?? emptyParams(action.invokeParams)}
                    onParamChange={(key, value) =>
                      setActionParams((prev) => ({
                        ...prev,
                        [action.id]: { ...prev[action.id], [key]: value },
                      }))
                    }
                    onRun={() => void onRunAction(action)}
                    running={running}
                    disabled={blocked}
                  />
                );
              })}
            </div>
          </section>
        )}

        <section className="card">
          <h2 className="card-title">Configuration</h2>
          {configGroups.length === 0 ? (
            <p className="empty-state muted">No configuration variables to display.</p>
          ) : (
            <div className="config-groups">
              {configGroups.map((group) => (
                <div key={group.id} className="config-group">
                  <h3 className="card-subtitle">{group.label}</h3>
                  <dl className="config-list">
                    {group.variables.map((v) => (
                      <ConfigRow key={v.key} label={v.key} value={v.value} />
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {jsonView && (
        <JsonViewModal
          title={jsonView.title}
          data={jsonView.data}
          onClose={() => setJsonView(null)}
        />
      )}
    </div>
  );
}

function formatIssueDetailLine(d: IssueDetail): string {
  const parts: string[] = [];
  if (d.type) parts.push(d.type);
  if (d.date) parts.push(d.date);
  if (d.atoType) parts.push(d.atoType);
  if (d.hours !== undefined) parts.push(`${d.hours}h`);
  if (d.field && d.message) parts.push(`${d.field}: ${d.message}`);
  else if (d.message) parts.push(d.message);
  else if (d.field) parts.push(d.field);
  if (d.entityId && !parts.some((p) => p.includes(d.entityId!))) {
    parts.push(`id ${d.entityId}`);
  }
  return parts.join(" · ");
}

function IssueDetailsCell({ details }: { details?: IssueDetail[] }) {
  if (!details?.length) {
    return <span className="muted">—</span>;
  }

  return (
    <div className="issue-details-cell">
      {details.map((d, i) => (
        <div key={`${d.entityId ?? d.date ?? i}-${d.type ?? i}`}>
          {formatIssueDetailLine(d)}
        </div>
      ))}
    </div>
  );
}

function FlowRunRow({
  flow,
  params,
  onParamChange,
  onRun,
  running,
  disabled,
}: {
  flow: FlowStatus;
  params: Record<string, string>;
  onParamChange: (key: string, value: string) => void;
  onRun: () => void;
  running: boolean;
  disabled: boolean;
}) {
  const typeLabel =
    flow.type === "scheduled"
      ? "Scheduled"
      : flow.type === "event-driven"
        ? "Event"
        : "On demand";
  const invokeParams = flow.invokeParams ?? [];
  const canRunManually = flow.allowManualRun !== false;
  const isView = flow.actionKind === "view";
  const actionLabel = isView ? "View" : "Run Now";
  const runningLabel = isView ? "Loading…" : "Running…";

  return (
    <tr>
      <td>
        <span className="flow-name">{flow.label}</span>
        {flow.runDescription && (
          <div className="flow-run-desc">{flow.runDescription}</div>
        )}
        {flow.invokeFlowName && flow.invokeFlowName !== flow.label && (
          <div className="flow-run-target muted">
            Runs: {flow.invokeFlowName}
          </div>
        )}
      </td>
      <td className="muted">{typeLabel}</td>
      <td className="muted">{formatRelative(flow.lastRunAt)}</td>
      <td className="muted">
        {flow.type === "scheduled"
          ? flow.nextRunAt
            ? formatRelative(flow.nextRunAt)
            : "—"
          : "—"}
      </td>
      <td>
        <div className="flow-run-cell">
          {canRunManually && invokeParams.length > 0 && (
            <div className="flow-run-params">
              {invokeParams.map((p) => (
                <label key={p.key} className="flow-run-param">
                  <span className="field__label">{p.label}</span>
                  <input
                    type={p.type === "email" ? "email" : p.type}
                    placeholder={p.placeholder}
                    value={params[p.key] ?? ""}
                    disabled={disabled || running || !flow.runnable}
                    onChange={(e) => onParamChange(p.key, e.target.value)}
                  />
                </label>
              ))}
            </div>
          )}
          {!canRunManually ? (
            <span className="flow-run-unavailable muted">Webhook only</span>
          ) : flow.runnable === false ? (
            <span className="flow-run-unavailable muted">Not deployed</span>
          ) : (
            <button
              className="btn btn--small"
              onClick={onRun}
              disabled={disabled || running}
            >
              {running ? runningLabel : actionLabel}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

function AdditionalActionCard({
  action,
  params,
  onParamChange,
  onRun,
  running,
  disabled,
}: {
  action: AdditionalAction;
  params: Record<string, string>;
  onParamChange: (key: string, value: string) => void;
  onRun: () => void;
  running: boolean;
  disabled: boolean;
}) {
  const isView = action.actionKind === "view";
  const actionLabel = isView ? "View" : "Run";
  const runningLabel = isView ? "Loading…" : "Running…";

  return (
    <div className="action-card">
      <div className="action-card__title">{action.label}</div>
      <p className="action-card__desc">{action.description}</p>
      {action.invokeFlowName && (
        <p className="action-card__flow muted">Flow: {action.invokeFlowName}</p>
      )}
      {action.invokeParams.map((p) => (
        <label key={p.key} className="action-card__field">
          <span className="field__label">
            {p.label}
            {p.required ? "" : " (optional)"}
          </span>
          <input
            type={p.type === "email" ? "email" : p.type}
            placeholder={p.placeholder}
            value={params[p.key] ?? ""}
            disabled={disabled || running || !action.runnable}
            onChange={(e) => onParamChange(p.key, e.target.value)}
          />
        </label>
      ))}
      {action.runnable ? (
        <button className="btn" onClick={onRun} disabled={disabled || running}>
          {running ? runningLabel : actionLabel}
        </button>
      ) : (
        <p className="flow-run-unavailable muted">
          Flow not deployed on this instance yet.
        </p>
      )}
    </div>
  );
}

function ConfigRow({ label, value }: { label: string; value: string }) {
  const display = getConfigValueDisplay(value);

  if (display.kind === "empty") {
    return (
      <div className="config-row">
        <dt>{label}</dt>
        <dd className="muted">None</dd>
      </div>
    );
  }

  if (display.kind === "mappings") {
    return (
      <div className="config-row">
        <dt>{label}</dt>
        <dd className="config-mappings">
          {display.mappings.map((m, i) => (
            <span key={`${m.source}-${m.target}-${i}`} className="config-mapping">
              <span className="config-mapping__field">{m.source}</span>
              <span className="config-mapping__arrow">→</span>
              <span className="config-mapping__field">{m.target}</span>
            </span>
          ))}
        </dd>
      </div>
    );
  }

  if (display.kind === "json") {
    return (
      <div className="config-row">
        <dt>{label}</dt>
        <dd className="config-value--json">{display.text}</dd>
      </div>
    );
  }

  const multiline = display.text.includes("\n");
  return (
    <div className="config-row">
      <dt>{label}</dt>
      <dd className={multiline ? "config-value--pre" : undefined}>{display.text}</dd>
    </div>
  );
}
