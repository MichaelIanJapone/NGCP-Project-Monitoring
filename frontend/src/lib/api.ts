export type Role = "MANAGER" | "SENIOR_HEAD" | "ENGINEER";
export type User = { id: string; name: string; email: string; role: Role };
export type Summary = {
  monitoredPlants: number;
  totalRatedCapacityMw: number;
  capacityByPlantType: { name: string; capacityMw: number }[];
  alignedPlants: number;
  mismatchedPlants: number;
  interimCoveredPlants: number;
  insufficientScheduleDataPlants: number;
  unassessedPlants: number;
  fullyGridReadyPlants: number;
};
export type Readiness = {
  plantId: string;
  plantType?: string | null;
  plantName: string | null;
  company: string | null;
  ratedCapacityMw: number | null;
  componentId: string | null;
  componentName: string | null;
  doeTargetCod: string | null;
  effectiveCod: string | null;
  tpdcEtc: string | null;
  fromInterimMemo?: boolean;
  monthGap: number | null;
  scheduleStatus: "ALIGNED" | "MISMATCHED" | "INSUFFICIENT_DATA";
  hasInterimCoverage: boolean;
  isFullyGridReady: boolean;
  primaryGridRequirements: string[];
  gridRequirementSchedules?: { requirement: string; etc: string | null }[];
  interimProjects: {
    memoId: string;
    title: string | null;
    details: string | null;
    etc: string | null;
    documentUrl: string | null;
  }[];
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
export async function loadTimeline(signal: AbortSignal, filterQuery = "") {
  const rows: Readiness[] = [];
  for (let page = 1; page <= 10000; page++) {
    const batch = await api<Readiness[]>(
      `/dashboard/readiness-timeline?limit=100&page=${page}${filterQuery ? "&" + filterQuery : ""}`,
      { signal },
    );
    rows.push(...batch);
    if (new Set(batch.map((row) => row.plantId)).size < 100) return rows;
  }
  return rows;
}
