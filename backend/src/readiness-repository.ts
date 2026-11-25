import type { Prisma } from '@prisma/client';
import { db } from './db.js';

const select = {
  id: true, name: true, doeTargetCod: true, interimCovered: true,
  studyByPlants: { select: { owner: { select: { connectionRequirementByStudy: { select: {
    component: { select: { id: true, name: true, etc: true } },
  } } } } } },
} satisfies Prisma.PlantSelect;
export type PlantReadiness = Prisma.PlantGetPayload<{ select: typeof select }>;

export function listReadiness(where: Prisma.PlantWhereInput, pagination: { skip: number; take: number }) {
  return db.plant.findMany({ where, select, orderBy: { id: 'asc' }, ...pagination });
}

export function getReadiness(where: Prisma.PlantWhereInput) {
  return db.plant.findFirst({ where, select });
}

export function scanReadiness(where: Prisma.PlantWhereInput, visit: (row: PlantReadiness) => void) {
  return db.$transaction(async tx => {
    let after: string | undefined;
    while (true) {
      const batch: PlantReadiness[] = await tx.plant.findMany({
        where: { AND: [where, { id: { gt: after } }] }, select, orderBy: { id: 'asc' }, take: 200,
      });
      for (const row of batch) visit(row);
      if (batch.length < 200) break;
      after = batch[batch.length - 1].id;
    }
  }, { isolationLevel: 'RepeatableRead' });
}

