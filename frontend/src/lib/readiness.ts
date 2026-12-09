import type { Readiness } from "./api";
export type Range = { start: number; end: number };
export type Filter = "all" | "aligned" | "mismatched" | "interim" | "unassessed" | "fully-grid-ready";
export function monthIndex(value: string | null) {
  if (!value) return null;
  const match = /^(\d{4})-(0[1-9]|1[0-2])(?:-|$)/.exec(value);
  return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : null;
}
export function monthInput(month: number) {
  return `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}`;
}
const formatter = new Intl.DateTimeFormat("en", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function monthLabel(value: string | null) {
  return monthIndex(value) === null
    ? "—"
    : formatter.format(new Date(value!.slice(0, 7) + "-01T00:00:00Z"));
}
export function defaultRange(rows: Readiness[]): Range {
  const months = rows
    .flatMap((row) => [monthIndex(row.effectiveCod), monthIndex(row.tpdcEtc)])
    .filter((month) => month !== null);
  if (!months.length) {
    const year = new Date().getFullYear();
    return { start: year * 12, end: year * 12 + 11 };
  }
  const start =
    Math.floor(months.reduce((min, m) => Math.min(min, m)) / 12) * 12;
  return {
    start,
    end: Math.floor(months.reduce((max, m) => Math.max(max, m)) / 12) * 12 + 11,
  };
}
export function groupPlants(rows: Readiness[]) {
  const groups = new Map<string, Readiness[]>();
  for (const row of rows) {
    const group = groups.get(row.plantId);
    if (group) group.push(row);
    else groups.set(row.plantId, [row]);
  }
  return [...groups.values()];
}

export function groupFilter(rows: Readiness[], filter: Filter) {
  if (filter === "all") return rows;
  if (filter === "fully-grid-ready") return rows.filter(row => row.isFullyGridReady);
  return groupPlants(rows)
    .filter((group) =>
      filter === "interim"
        ? group.some((row) => row.hasInterimCoverage)
        : filter === "mismatched"
          ? !group.some((row) => row.hasInterimCoverage) &&
            group.some((row) => row.scheduleStatus === "MISMATCHED")
          : filter === "unassessed"
            ? group.every((row) => row.tpdcEtc === null && !row.isFullyGridReady)
            : group.every((row) => row.scheduleStatus === "ALIGNED"),
    )
    .flat();
}

export function plantSchedule(rows: Readiness[]) {
  const etcByMonth = new Map<number, { date: string; components: string[] }>();
  for (const row of rows) {
    const month = monthIndex(row.tpdcEtc);
    if (month === null || !row.tpdcEtc) continue;
    const entry = etcByMonth.get(month) ?? {
      date: row.tpdcEtc,
      components: [],
    };
    entry.components.push(row.componentName || "Unnamed component");
    if (row.tpdcEtc > entry.date) entry.date = row.tpdcEtc;
    etcByMonth.set(month, entry);
  }
  const completions = [...etcByMonth.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, entry]) => entry);
  const latest = completions.at(-1)?.date ?? null;
  const cod = monthIndex(rows[0].effectiveCod);
  const etc = monthIndex(latest);
  const gap = cod === null || etc === null ? null : etc - cod;
  const incomplete = rows.some(
    (row) => row.scheduleStatus === "INSUFFICIENT_DATA",
  );
  const latestFromInterim = latest !== null && rows.some(row => row.fromInterimMemo && row.tpdcEtc === latest);
  return { completions, latest, latestFromInterim, gap, incomplete };
}
export function positions(row: Readiness, range: Range) {
  const position = (month: number) =>
    ((month - range.start + 0.5) / (range.end - range.start + 1)) * 100;
  const within = (month: number | null) =>
    month !== null && month >= range.start && month <= range.end
      ? position(month)
      : null;
  const cod = monthIndex(row.effectiveCod),
    etc = monthIndex(row.tpdcEtc);
  let interval: { left: number; width: number } | null = null;
  if (cod !== null && etc !== null && cod !== etc) {
    const left = Math.max(0, position(Math.min(cod, etc)));
    const right = Math.min(100, position(Math.max(cod, etc)));
    if (right > left) interval = { left, width: right - left };
  }
  return { cod: within(cod), etc: within(etc), interval };
}
