export type Role = "MANAGER" | "SENIOR_HEAD" | "ENGINEER";
export type User = { id: string; name: string; email: string; role: Role };
export type Summary = {
  monitoredPlants: number;
  alignedPlants: number;
  mismatchedPlants: number;
  interimCoveredPlants: number;
  insufficientScheduleDataPlants: number;
  unassessedPlants: number;
};
export type Readiness = {
  plantId: string;
  plantName: string | null;
  componentId: string | null;
  componentName: string | null;
  doeTargetCod: string | null;
  tpdcEtc: string | null;
  monthGap: number | null;
  scheduleStatus: "ALIGNED" | "MISMATCHED" | "INSUFFICIENT_DATA";
  hasInterimCoverage: boolean;
};
export type Plant = {
  name: string | null;
  company: string | null;
  plantStatus: string | null;
  legacyId: number | null;
};

export class ApiError extends Error {
  constructor(readonly status: number) {
    super("API request failed");
  }
}
export async function api<T>(
  path: string,
  options: {
    method?: "POST" | "PATCH";
    body?: object;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const response = await fetch("/api/v1" + path, {
    credentials: "include",
    signal: options.signal,
    method: options.method,
    headers: options.method
      ? {
          "X-NGCP-CSRF": "1",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
        }
      : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.status === 204 ? (undefined as T) : response.json();
}
export async function loadTimeline(signal: AbortSignal) {
  const rows: Readiness[] = [];
  for (let page = 1; page <= 10000; page++) {
    const batch = await api<Readiness[]>(
      `/dashboard/readiness-timeline?limit=100&page=${page}`,
      { signal },
    );
    rows.push(...batch);
    if (new Set(batch.map((row) => row.plantId)).size < 100) return rows;
  }
  return rows;
}
