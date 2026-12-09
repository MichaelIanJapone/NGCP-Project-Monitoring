import type { Prisma } from '@prisma/client';
import { db, type Database } from './db.js';
import { effectiveCod, memoCodSource, otcaCodSource } from './latest-cod.js';

const select = {
  id: true, name: true, company: true, ratedMwacCapacityAsPerDoeFile: true, doeTargetCod: true,
  legacyId: true, planningRiskStatus: true,
  memoByPlants: {
    where: { owner: {
      status: { equals: 'Completed', mode: 'insensitive' },
      types: { some: { target: { memoType: { equals: 'Request for Interim Connection', mode: 'insensitive' } } } },
    } },
    select: { owner: { select: {
      id: true, title: true, detailsOfApprovedInterimConnection: true,
      estimatedTargetCompletionOfInterimConnection: true, memoCopyLink: true,
    } } },
    orderBy: { ownerId: 'asc' },
  },
  type: { select: { plantType: true } },
  otcaByPlants: { select: { owner: { select: { methodOfConnection: true } } } },
  studyByPlants: { select: { owner: { select: { category: { select: { categories: true } }, connectionRequirementByStudy: { select: {
    component: { select: { id: true, name: true, etc: true } },
    detailsOfGridConnectionRequirements: true,
  } } } } } },
} satisfies Prisma.PlantSelect;
type ReadinessRecord = Prisma.PlantGetPayload<{ select: typeof select }>;
export type PlantReadiness = ReadinessRecord & { effectiveCod: Date | null };

async function withLatestCod(tx: Database, rows: ReadinessRecord[]): Promise<PlantReadiness[]> {
  if (!rows.length) return [];
  const sources = await tx.plant.findMany({
    where: { id: { in: rows.map(row => row.id) } },
    select: {
      id: true, doeTargetCod: true, latestCod: true, otcaByPlants: otcaCodSource, memoByPlants: memoCodSource,
    },
  });
  const byPlant = new Map(sources.map(plant => [plant.id, effectiveCod(plant)]));
  return rows.map(row => ({ ...row, effectiveCod: byPlant.get(row.id) ?? null }));
}

const snapshot = { isolationLevel: 'RepeatableRead' } as const;
export function listReadiness(where: Prisma.PlantWhereInput, pagination: { skip: number; take: number }) {
  return db.$transaction(async tx => withLatestCod(tx,
    await tx.plant.findMany({ where, select, orderBy: { id: 'asc' }, ...pagination }),
  ), snapshot);
}

export function getReadiness(where: Prisma.PlantWhereInput) {
  return db.$transaction(async tx => {
    const row = await tx.plant.findFirst({ where, select });
    return row ? (await withLatestCod(tx, [row]))[0] : null;
  }, snapshot);
}

export function scanReadiness(where: Prisma.PlantWhereInput, visit: (row: PlantReadiness) => void) {
  return db.$transaction(async tx => {
    let after: string | undefined;
    while (true) {
      const batch: ReadinessRecord[] = await tx.plant.findMany({
        where: { AND: [where, { id: { gt: after } }] }, select, orderBy: { id: 'asc' }, take: 200,
      });
      for (const row of await withLatestCod(tx, batch)) visit(row);
      if (batch.length < 200) break;
      after = batch[batch.length - 1].id;
    }
  }, snapshot);
}

