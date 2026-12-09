import type { Prisma } from '@prisma/client';
import { scanReadiness, type PlantReadiness } from './readiness-repository.js';

export function schedule(cod: Date | null, etc: Date | null) {
  if (!cod || !etc) return { monthGap: null, scheduleStatus: 'INSUFFICIENT_DATA' } as const;
  const monthGap = (etc.getUTCFullYear() - cod.getUTCFullYear()) * 12 + etc.getUTCMonth() - cod.getUTCMonth();
  return { monthGap, scheduleStatus: monthGap > 0 ? 'MISMATCHED' : 'ALIGNED' } as const;
}
export function timeline(plant: PlantReadiness) {
  const importedGridReady = plant.legacyId != null &&
    /^fully grid[- ]ready$/i.test(plant.planningRiskStatus?.trim() ?? '');
  const isFullyGridReady = importedGridReady || plant.otcaByPlants.some(({ owner }) =>
    /^(embedded(?: connection)?|tap(?: connection)?|(?:thru|through)(?: non[- ]ngcp substation(?: connection)?)?)$/i.test(owner.methodOfConnection?.trim() ?? ''),
  ) || plant.studyByPlants.some(({ owner }) =>
    /^no grid (?:project )?require(?:d|ment)$/i.test(owner.category?.categories?.trim() ?? ''),
  );
  const components = new Map<string, { id: string; name: string | null; etc: Date | null }>();
  const primaryGridRequirements = new Set<string>();
  const gridRequirementSchedules = new Map<string, { requirement: string; etc: string | null }>();
  for (const link of plant.studyByPlants) {
    for (const { component, detailsOfGridConnectionRequirements } of link.owner.connectionRequirementByStudy) {
      if (component) components.set(component.id, component);
      const details = detailsOfGridConnectionRequirements?.trim();
      if (details) primaryGridRequirements.add(details);
      const requirement = details || component?.name?.trim();
      if (requirement) {
        const etc = component?.etc?.toISOString().slice(0, 10) ?? null;
        gridRequirementSchedules.set(JSON.stringify([requirement, etc]), { requirement, etc });
      }
    }
  }
  const interimProjects = plant.memoByPlants.map(({ owner }) => ({
    memoId: owner.id,
    title: owner.title,
    details: owner.detailsOfApprovedInterimConnection,
    etc: owner.estimatedTargetCompletionOfInterimConnection?.toISOString().slice(0, 10) ?? null,
    documentUrl: webLink(owner.memoCopyLink),
  }));
  const ordered = [...components.values()].sort((left, right) => left.id.localeCompare(right.id));
  const memoEtc = interimProjects.reduce<string | null>((latest, memo) =>
    memo.etc && (!latest || memo.etc > latest) ? memo.etc : latest, null);
  const schedules: { componentId: string | null; componentName: string | null; etc: Date | null; fromInterimMemo: boolean }[] = ordered.map(component => ({
    componentId: component.id, componentName: component.name, etc: component.etc, fromInterimMemo: false,
  }));
  if (memoEtc && !ordered.some(component => component.etc && component.etc.toISOString().slice(0, 10) >= memoEtc)) {
    schedules.push({ componentId: null, componentName: 'Interim connection memo', etc: new Date(memoEtc), fromInterimMemo: true });
  }
  return (schedules.length ? schedules : [null]).map(component => ({
    plantId: plant.id, plantName: plant.name, componentId: component?.componentId ?? null,
    company: plant.company, ratedCapacityMw: plant.ratedMwacCapacityAsPerDoeFile,
    plantType: plant.type?.plantType ?? null,
    componentName: component?.componentName ?? null, doeTargetCod: plant.doeTargetCod?.toISOString().slice(0, 10) ?? null,
    fromInterimMemo: component?.fromInterimMemo ?? false,
    effectiveCod: plant.effectiveCod?.toISOString().slice(0, 10) ?? null,
    tpdcEtc: component?.etc?.toISOString().slice(0, 10) ?? null, hasInterimCoverage: plant.memoByPlants.length > 0,
    isFullyGridReady,
    primaryGridRequirements: [...primaryGridRequirements],
    gridRequirementSchedules: [...gridRequirementSchedules.values()],
    interimProjects,
    ...schedule(plant.effectiveCod, component?.etc ?? null),
  }));
}

export function planningRiskStatus(rows: ReturnType<typeof timeline>) {
  if (rows.some(row => row.isFullyGridReady)) return 'Fully Grid-Ready';
  if (rows.some(row => row.hasInterimCoverage)) return 'Interim Solution Confirmed';
  if (rows.some(row => row.scheduleStatus === 'MISMATCHED')) return 'Critical';
  if (rows.length && rows.every(row => row.scheduleStatus === 'ALIGNED')) return 'At Risk';
  return 'No Assessment Yet';
}

function webLink(value: string | null) {
  if (!value) return null;
  const address = value.trim();
  for (const candidate of [address, address.split('#')[1]]) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
    } catch {
      // Access hyperlinks may store the address after the display text.
    }
  }
  return null;
}

export function summarize(plants: PlantReadiness[]) {
  const counts = { monitoredPlants: 0, totalRatedCapacityMw: 0, alignedPlants: 0, mismatchedPlants: 0, interimCoveredPlants: 0, insufficientScheduleDataPlants: 0, unassessedPlants: 0, fullyGridReadyPlants: 0 };
  for (const plant of plants) accumulate(counts, plant);
  return counts;
}

function accumulate(counts: ReturnType<typeof summarize>, plant: PlantReadiness) {
  counts.monitoredPlants++;
  counts.totalRatedCapacityMw += plant.ratedMwacCapacityAsPerDoeFile ?? 0;
  if (plant.memoByPlants.length > 0) counts.interimCoveredPlants++;
  const rows = timeline(plant);
  if (rows.some(row => row.isFullyGridReady)) counts.fullyGridReadyPlants++;
  else if (rows.every(row => row.tpdcEtc === null)) counts.unassessedPlants++;
  if (rows.some(row => row.scheduleStatus === 'MISMATCHED')) {
    if (!plant.memoByPlants.length) counts.mismatchedPlants++;
  }
  else if (rows.every(row => row.scheduleStatus === 'ALIGNED')) counts.alignedPlants++;
  else counts.insufficientScheduleDataPlants++;
}

export async function scopedSummary(where: Prisma.PlantWhereInput) {
  const counts = summarize([]);
  const totals = new Map<string, number>();
  await scanReadiness(where, plant => {
    accumulate(counts, plant);
    const capacity = plant.ratedMwacCapacityAsPerDoeFile;
    if (capacity != null && capacity > 0) {
      const type = plant.type?.plantType?.trim() || 'Unspecified type';
      totals.set(type, (totals.get(type) ?? 0) + capacity);
    }
  });
  return { ...counts, capacityByPlantType: [...totals]
    .map(([name, capacityMw]) => ({ name, capacityMw }))
    .sort((a, b) => b.capacityMw - a.capacityMw || a.name.localeCompare(b.name)) };
}

