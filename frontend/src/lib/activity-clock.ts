export type ActivityKind = "otca" | "sis-fs" | "memos";
const limits = { otca: 21, "sis-fs": 50, memos: 21 } as const;
const day = 86_400_000;
const midnight = (value: string | null) =>
  value ? Date.parse(value.slice(0, 10) + "T00:00:00Z") : NaN;
export const manilaToday = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
export function elapsedDays(start: string | null, end: string | null) {
  const days = (midnight(end) - midnight(start)) / day;
  return Number.isFinite(days) && days >= 0 ? days : null;
}
export function activityClock(
  kind: ActivityKind,
  start: string | null,
  release: string | null,
  today: string,
  closed = false,
  stop: string | null = null,
  resume: string | null = null,
) {
  const limit = limits[kind],
    first = midnight(start),
    current = midnight(today),
    end = midnight(release);
  const cutoff = Number.isFinite(end) && end <= current ? end : current;
  const pausedAt = midnight(stop);
  const resumedAt = midnight(resume);
  const hasPause = pausedAt >= first && pausedAt <= cutoff;
  const resumed = resumedAt >= pausedAt && resumedAt <= cutoff;
  const pauseDays = hasPause ? ((resumed ? resumedAt : cutoff) - pausedAt) / day : 0;
  const neutral = (label: string, days: number | null = null) => ({
    label,
    days,
    limit,
    tone: "neutral",
  });
  if (!Number.isFinite(first)) return neutral("Start date missing");
  if (first > current) return neutral("Scheduled");
  if (Number.isFinite(end) && end <= current)
    return end < first
      ? neutral("Check release date")
      : neutral("Released", (end - first) / day - pauseDays);
  if (closed) return neutral("Closed");
  const days = (current - first) / day - pauseDays;
  if (hasPause && !resumed) return neutral(kind === "otca" ? "Stop Time" : "Paused", days);
  if (days > limit) return { days, limit, label: "Overdue", tone: "red" };
  if (days === limit) return { days, limit, label: "Due today", tone: "amber" };
  if (limit - days <= Math.ceil(limit / 5))
    return { days, limit, label: "Due soon", tone: "amber" };
  return { days, limit, label: "On track", tone: "green" };
}

export function dueFrom(
  start: string | null,
  days: number,
  stop: string | null = null,
  resume: string | null = null,
  asOf: string | null = null,
) {
  const first = midnight(start);
  const stopped = midnight(stop);
  const resumed = midnight(resume);
  const cutoff = midnight(asOf);
  if (stopped >= first && stopped <= cutoff) {
    if (!(resumed >= stopped && resumed <= cutoff)) return null;
    days += (resumed - stopped) / day;
  }
  return Number.isFinite(first)
    ? new Date(first + day * days).toISOString().slice(0, 10)
    : null;
}

export function recordedDeadline(
  due: string | null,
  today: string,
  closed: boolean,
) {
  const countdown = (midnight(due) - midnight(today)) / day;
  if (closed) return { label: "Closed", tone: "neutral" };
  if (!Number.isFinite(countdown))
    return { label: "Due date missing", tone: "neutral" };
  if (countdown < 0) return { label: "Overdue", tone: "red" };
  if (countdown === 0) return { label: "Due today", tone: "amber" };
  if (countdown <= 5) return { label: "Due soon", tone: "amber" };
  return { label: "On track", tone: "green" };
}
