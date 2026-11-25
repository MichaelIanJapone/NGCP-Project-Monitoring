import type { Prisma } from '@prisma/client';
import { scanReadiness, type PlantReadiness } from './readiness-repository.js';

export function schedule(cod: Date | null, etc: Date | null) {
  if (!cod || !etc) return { monthGap: null, scheduleStatus: 'INSUFFICIENT_DATA' } as const;
  const monthGap = (etc.getUTCFullYear() - cod.getUTCFullYear()) * 12 + etc.getUTCMonth() - cod.getUTCMonth();
  return { monthGap, scheduleStatus: monthGap > 0 ? 'MISMATCHED' : 'ALIGNED' } as const;
}
export function timeline(plant: PlantReadiness) {
  const components = new Map<string, { id: string; name: string | null; etc: Date | null }>();
  for (const link of plant.studyByPlants) {
    for (const { component } of link.owner.connectionRequirementByStudy) {
      if (component) components.set(component.id, component);
    }
  }
  const ordered = [...components.values()].sort((left, right) => left.id.localeCompare(right.id));
  return (ordered.length ? ordered : [null]).map(component => ({
    plantId: plant.id, plantName: plant.name, componentId: component?.id ?? null,
    componentName: component?.name ?? null, doeTargetCod: plant.doeTargetCod?.toISOString().slice(0, 10) ?? null,
    tpdcEtc: component?.etc?.toISOString().slice(0, 10) ?? null, hasInterimCoverage: plant.interimCovered,
    ...schedule(plant.doeTargetCod, component?.etc ?? null),
  }));
}

export function summarize(plants: PlantReadiness[]) {
  const counts = { monitoredPlants: 0, alignedPlants: 0, mismatchedPlants: 0, interimCoveredPlants: 0, insufficientScheduleDataPlants: 0, unassessedPlants: 0 };
  for (const plant of plants) accumulate(counts, plant);
  return counts;
}

function accumulate(counts: ReturnType<typeof summarize>, plant: PlantReadiness) {
  counts.monitoredPlants++;
  if (plant.interimCovered) counts.interimCoveredPlants++;
  const rows = timeline(plant);
  if (rows.every(row => row.tpdcEtc === null)) counts.unassessedPlants++;
  if (rows.some(row => row.scheduleStatus === 'MISMATCHED')) counts.mismatchedPlants++;
  else if (rows.every(row => row.scheduleStatus === 'ALIGNED')) counts.alignedPlants++;
  else counts.insufficientScheduleDataPlants++;
}

export async function scopedSummary(where: Prisma.PlantWhereInput) {
  const counts = summarize([]);
  await scanReadiness(where, plant => accumulate(counts, plant));
  return counts;
}

