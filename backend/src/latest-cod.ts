import type { Prisma } from '@prisma/client';

export const otcaCodSource = {
  where: { owner: { targetCommercialOperationDateAsApplied: { not: null } } },
  orderBy: { owner: { targetCommercialOperationDateAsApplied: 'desc' } },
  take: 1,
  select: { owner: { select: { targetCommercialOperationDateAsApplied: true } } },
} satisfies Prisma.Plant$otcaByPlantsArgs;

export const memoCodSource = {
  where: { owner: {
    status: { equals: 'Completed', mode: 'insensitive' },
    newTargetCodEtc: { not: null },
    types: { some: { target: { memoType: { equals: 'Change in COD/SIS Validity', mode: 'insensitive' } } } },
  } },
  orderBy: { owner: { newTargetCodEtc: 'desc' } },
  take: 1,
  select: { owner: { select: { newTargetCodEtc: true } } },
} satisfies Prisma.Plant$memoByPlantsArgs;

export function effectiveCod(plant: {
  doeTargetCod: Date | null;
  latestCod: Date | null;
  otcaByPlants: { owner: { targetCommercialOperationDateAsApplied: Date | null } }[];
  memoByPlants: { owner: { newTargetCodEtc: Date | null } }[];
}) {
  const dates = [
    plant.doeTargetCod,
    plant.otcaByPlants[0]?.owner.targetCommercialOperationDateAsApplied,
    plant.memoByPlants[0]?.owner.newTargetCodEtc,
  ].flatMap(date => date ? [date.getTime()] : []);
  return dates.length ? new Date(Math.max(...dates)) : plant.latestCod;
}
