import type { HealthStatus } from "../types.ts";

const LABELS: Record<HealthStatus, string> = {
  green: "Healthy",
  yellow: "Attention",
  red: "Critical",
  grey: "Unknown",
};

export function StatusBadge({ status }: { status: HealthStatus }) {
  return (
    <span className={`badge badge--${status}`}>
      <span className="badge__dot" aria-hidden />
      <span>{LABELS[status]}</span>
    </span>
  );
}
