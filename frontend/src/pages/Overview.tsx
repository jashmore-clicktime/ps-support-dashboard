import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchInstances, fetchSystems, triggerSweep } from "../api.ts";
import type { HealthStatus, InstanceHealthRow } from "../types.ts";
import { StatusBadge } from "../components/StatusBadge.tsx";
import { formatRelative } from "../util/time.ts";

const STATUS_ORDER: Record<HealthStatus, number> = {
  red: 0,
  yellow: 1,
  grey: 2,
  green: 3,
};

/** Background poll interval — matches rolling refresh granularity without UI flash. */
const POLL_MS = 30_000;

export function Overview() {
  const [rows, setRows] = useState<InstanceHealthRow[]>([]);
  const [systems, setSystems] = useState<string[]>([]);
  const [system, setSystem] = useState("");
  const [customer, setCustomer] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const navigate = useNavigate();

  const load = useCallback(async (opts?: { runSweep?: boolean; silent?: boolean }) => {
    const { runSweep = false, silent = false } = opts ?? {};
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      if (runSweep) await triggerSweep();
      const data = await fetchInstances({ system, customer });
      const sorted = [...data.instances].sort(
        (a, b) =>
          STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
          a.customerName.localeCompare(b.customerName)
      );
      setRows(sorted);
      if (silent) setError(null);
    } catch (e) {
      if (!silent) {
        setError(e instanceof Error ? e.message : "Failed to load");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [system, customer]);

  useEffect(() => {
    fetchSystems().then(setSystems).catch(() => undefined);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), customer ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, customer]);

  useEffect(() => {
    const id = setInterval(() => {
      setTick((n) => n + 1);
      void load({ silent: true });
    }, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<HealthStatus, number> = {
      red: 0,
      yellow: 0,
      green: 0,
      grey: 0,
    };
    for (const r of rows) c[r.status]++;
    return c;
  }, [rows]);

  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="page-note">
            Health, activity, and issues reflect integration data from the past 24
            hours. Use Refresh on an instance detail page to update a single customer
            or widen the look-back window.
          </p>
        </div>
        <button className="btn btn--ghost" onClick={() => void load({ runSweep: true })} disabled={loading}>
          Refresh all
        </button>
      </div>

      <div className="summary">
        <SummaryPill status="red" label="Critical" value={counts.red} />
        <SummaryPill status="yellow" label="Attention" value={counts.yellow} />
        <SummaryPill status="green" label="Healthy" value={counts.green} />
        <SummaryPill status="grey" label="Unknown" value={counts.grey} />
      </div>

      <div className="filters">
        <label className="field">
          <span className="field__label">Integration system</span>
          <select value={system} onChange={(e) => setSystem(e.target.value)}>
            <option value="">All systems</option>
            {systems.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Customer</span>
          <input
            type="text"
            placeholder="Filter by customer…"
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
          />
        </label>
        {(system || customer) && (
          <button
            className="btn btn--ghost"
            onClick={() => {
              setSystem("");
              setCustomer("");
            }}
          >
            Clear
          </button>
        )}
      </div>

      {error && <div className="notice notice--error">{error}</div>}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>System</th>
              <th>Health</th>
              <th>Activity detected</th>
              <th>Active issues</th>
              <th>Log inspected</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.instanceId}
                className="row--clickable"
                onClick={() => navigate(`/instance/${r.instanceId}`)}
              >
                <td>
                  <div className="cell-primary">{r.customerName}</div>
                  <div className="cell-sub">Account # {r.customerExternalId}</div>
                </td>
                <td>{r.system}</td>
                <td>
                  <StatusBadge status={r.status} />
                </td>
                <td>{formatRelative(r.lastActivityAt)}</td>
                <td>
                  {r.issues24h > 0 ? (
                    <span className="issues">{r.issues24h}</span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td className="muted">{formatRelative(r.lastRefreshedAt)}</td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={6} className="empty">
                  No instances match the current filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {loading && <div className="table-loading">Loading…</div>}
      </div>
    </section>
  );
}

function SummaryPill({
  status,
  label,
  value,
}: {
  status: HealthStatus;
  label: string;
  value: number;
}) {
  return (
    <div className={`summary-pill summary-pill--${status}`}>
      <span className="summary-pill__value">{value}</span>
      <span className="summary-pill__label">{label}</span>
    </div>
  );
}
