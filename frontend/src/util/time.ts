/** Compact relative time — past ("12 min ago") or future ("in 2 hr"). */
export function formatRelative(iso: string | null): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diffSec = Math.round((Date.now() - then) / 1000);

  if (diffSec < 0) {
    const ahead = -diffSec;
    if (ahead < 45) return "very soon";
    const min = Math.round(ahead / 60);
    if (min < 60) return `in ${min} min`;
    const hr = Math.round(min / 60);
    if (hr < 24) return `in ${hr} hr`;
    const days = Math.round(hr / 24);
    return `in ${days} day${days === 1 ? "" : "s"}`;
  }

  if (diffSec < 45) return "just now";
  const min = Math.round(diffSec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.round(hr / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** e.g. "42s", "5m 12s" */
export function formatDuration(totalSec: number): string {
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
}
