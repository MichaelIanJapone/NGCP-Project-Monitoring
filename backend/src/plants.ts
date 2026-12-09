import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { audit, db, transaction, type Database } from './db.js';
import { fail, id, page, param, title } from './http.js';
import { actor, roles } from './security.js';
import { plantScope } from './scope.js';
import { effectiveCod, memoCodSource, otcaCodSource } from './latest-cod.js';
import { getReadiness } from './readiness-repository.js';
import { planningRiskStatus, timeline } from './readiness-service.js';
import { locationSelect, ngcpLocation, ngcpRegions, summarizeNgcpLocations } from './plant-ngcp-summary.js';

export const plants = Router();
const islands = ['Luzon', 'Visayas', 'Mindanao'] as const;
const islandFilter = z.enum([...islands, 'unclassified']);
const islandLocation = (island: typeof islands[number]) =>
  ({ target: { mainIsland: { equals: island, mode: 'insensitive' as const } } });
const namedPlace: Prisma.LocationWhereInput = { OR: [
  { province: { notIn: ['', 'No Data', 'N/A', '-'], mode: 'insensitive' } },
  { municipality: { notIn: ['', 'No Data', 'N/A', '-'], mode: 'insensitive' } },
] };
const recordedCoordinates: Prisma.PlantWhereInput = { otcaByPlants: { some: { owner: {
  plantSLocationLattitude: { gte: 4.5, lte: 21.5 },
  plantSLocationLongitude: { gte: 116, lte: 127 },
} } } };
const selections = <T extends z.ZodTypeAny>(value: T) =>
  z.union([value, z.array(value).min(1).max(100)])
    .transform(values => Array.isArray(values) ? values : [values]).optional();
const sisStatusOptions = {
  queued: 'Queued SIS',
  ongoing: 'Ongoing Assessment',
  'under-review': 'Under Review',
  'pending-approval': 'Pending Approval',
  approved: 'Approved or completed',
  exempted: 'Exempted',
} as const;
const directoryExtraFilters = z.object({
  codYear: selections(z.string().regex(/^\d{4}$/)),
  codQuarter: selections(z.enum(['1', '2', '3', '4'])),
  codFrom: z.string().date().optional(),
  codTo: z.string().date().optional(),
  ngcpRegion: selections(z.enum([...Object.values(ngcpRegions), 'unclassified'])),
  ngcpDistrict: selections(title),
  sisStatus: selections(z.custom<keyof typeof sisStatusOptions>(
    value => typeof value === 'string' && Object.hasOwn(sisStatusOptions, value),
  )),
}).refine(({ codFrom, codTo }) => (!codFrom && !codTo) || Boolean(codFrom && codTo && codFrom <= codTo), {
  message: 'Provide a COD start date and an end date on or after it',
  path: ['codTo'],
});
const sisApproved: Prisma.PlantWhereInput = { OR: [
  { sisCompletedAsReported: true },
  { studyByPlants: { some: { owner: { OR: [
    { events: { some: { kind: 'APPROVE' } } },
    { status: { equals: 'Completed', mode: 'insensitive' } },
  ] } } } },
] };
const sisExempted: Prisma.PlantWhereInput = {
  NOT: sisApproved,
  otcaByPlants: {
    some: { owner: { proceedToSisStage: { equals: 'No', mode: 'insensitive' } } },
    none: { owner: { proceedToSisStage: { equals: 'Yes', mode: 'insensitive' } } },
  },
};
const linkedSisStatus = (...statuses: string[]): Prisma.PlantWhereInput => ({
  studyByPlants: { some: { owner: { status: { in: statuses, mode: 'insensitive' } } } },
});
const sisStatusFilters: Record<keyof typeof sisStatusOptions, Prisma.PlantWhereInput> = {
  queued: linkedSisStatus(sisStatusOptions.queued, 'Queued'),
  ongoing: linkedSisStatus(sisStatusOptions.ongoing, 'Ongoing SIS'),
  'under-review': linkedSisStatus(sisStatusOptions['under-review']),
  'pending-approval': linkedSisStatus(sisStatusOptions['pending-approval']),
  approved: sisApproved,
  exempted: { OR: [sisExempted, linkedSisStatus(sisStatusOptions.exempted)] },
};
const codSelect = {
  doeTargetCod: true, latestCod: true, otcaByPlants: otcaCodSource, memoByPlants: memoCodSource,
} satisfies Prisma.PlantSelect;
const filters = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  typeId: id.optional(),
  locationId: id.optional(),
  plantStatus: title.optional(),
  region: selections(islandFilter),
  doeStatus: selections(title),
  geaId: selections(id),
  plantTypeId: selections(id),
  substationId: selections(id),
  taskForce200: selections(z.enum(['yes', 'no', 'unrecorded'])),
});
const codMonth = z.union([z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), z.string().date()])
  .transform(value => new Date(value.slice(0, 7) + '-01'));
const plantInput = z.object({
  name: title,
  company: title.nullable().optional(),
  typeId: id.nullable().optional(),
  geaId: id.nullable().optional(),
  connectionStatusId: id.nullable().optional(),
  doeTargetCod: codMonth.nullable().optional(),
  latestCod: codMonth.nullable().optional(),
  plantStatus: title.nullable().optional(),
  ratedMwacCapacityAsPerDoeFile: z.number().min(0).max(2147483647).nullable().optional(),
  interimCovered: z.boolean().optional(),
}).strict();

const choices = {
  plantStatuses: ['Pre-Feasibility & Permitting', 'Pre-Development Stage', 'Development/Construction Stage', 'Testing, Commissioning & Energization', 'Commercial Operation', 'On Hold'],
  taskForceOptions: ['Yes', 'No'],
  doeStatuses: ['Existing', 'Committed', 'Indicative', 'Prospective', 'Terminated'],
  planningRiskStatuses: ['Fully Grid-Ready', 'Interim Solution Confirmed', 'At Risk', 'Critical', 'No Assessment Yet'],
  groupImplementors: ['By P&E', 'By O&M'],
} as const;

const optionalChoice = (options: readonly string[]) =>
  title.refine(value => options.includes(value)).nullable().optional();

const plantCreate = plantInput.extend({
  locationIds: z.array(id).max(50).optional(),
  completionPercent: z.number().min(0).max(100).nullable().optional(),
  includedInDoeTaskForce200Projects: optionalChoice(choices.taskForceOptions),
  doeStatus: optionalChoice(choices.doeStatuses),
  planningRiskStatus: optionalChoice(choices.planningRiskStatuses),
  groupImplementor: optionalChoice(choices.groupImplementors),
});

plants.get('/plants/entry-options', roles('MANAGER', 'ENGINEER'), async (_req, res) => {
  const [types, locations, locationDirectory, geaStatuses, connectionStatuses] = await Promise.all([
    db.plantType.findMany({ select: { id: true, plantType: true }, orderBy: [{ plantType: 'asc' }, { id: 'asc' }] }),
    db.location.findMany({ select: { id: true, combined: true, municipality: true, province: true, region: true }, orderBy: [{ province: 'asc' }, { municipality: 'asc' }, { id: 'asc' }] }),
    db.powerPlantLocation.findMany({
      select: { combined: true, municipality: true, province: true },
      orderBy: [{ province: 'asc' }, { municipality: 'asc' }, { id: 'asc' }],
    }),
    db.geaStatus.findMany({ select: { id: true, geaStatus: true }, orderBy: [{ geaStatus: 'asc' }, { id: 'asc' }] }),
    db.connectionStatus.findMany({ select: { id: true, classification: true }, orderBy: [{ classification: 'asc' }, { id: 'asc' }] }),
  ]);
  res.json({ ...choices, types, locations, locationDirectory, geaStatuses, connectionStatuses });
});

export function directoryWhere(query: unknown): Prisma.PlantWhereInput {
  const { search, typeId, locationId, plantStatus, region, doeStatus, geaId, plantTypeId, substationId, taskForce200 } = filters.parse(query);
  const taskForceConditions: Prisma.PlantWhereInput[] = (taskForce200 ?? []).map(value =>
    value === 'unrecorded'
      ? { OR: [{ includedInDoeTaskForce200Projects: null }, { includedInDoeTaskForce200Projects: '' }] }
      : { includedInDoeTaskForce200Projects: { equals: value, mode: 'insensitive' } },
  );
  const regionConditions: Prisma.PlantWhereInput[] = (region ?? []).map(value =>
    value === 'unclassified'
      ? { locations: { none: { target: namedPlace }, some: locationId ? { targetId: locationId } : undefined }, NOT: recordedCoordinates }
      : { OR: [
        { locations: { some: { targetId: locationId, target: { ...islandLocation(value).target, ...namedPlace } } } },
        { locations: { some: { ...islandLocation(value), targetId: locationId } }, ...recordedCoordinates },
      ] },
  );
  return {
    typeId, plantStatus,
    AND: [
      ...(regionConditions.length ? [{ OR: regionConditions }] : []),
      ...(taskForceConditions.length ? [{ OR: taskForceConditions }] : []),
      ...(plantTypeId ? [{ typeId: { in: plantTypeId } }] : []),
      ...(substationId ? [{ OR: [
        { connectionSubstationId: { in: substationId } },
        { otcaByPlants: { some: { owner: { substationId: { in: substationId } } } } },
      ] }] : []),
    ],
    doeStatus: doeStatus ? { in: doeStatus, mode: 'insensitive' } : undefined,
    geaId: geaId ? { in: geaId } : undefined,
    OR: search ? [{ name: { contains: search, mode: 'insensitive' } }, { company: { contains: search, mode: 'insensitive' } }] : undefined,
    locations: !regionConditions.length && locationId ? { some: { targetId: locationId } } : undefined,
  };
}

async function powerPlantWhere(query: unknown, database: Database): Promise<Prisma.PlantWhereInput> {
  let where = directoryWhere(query);
  const { codYear, codQuarter, codFrom, codTo, ngcpRegion, ngcpDistrict, sisStatus } = directoryExtraFilters.parse(query);
  if (sisStatus) where = { AND: [where, { OR: sisStatus.map(status => sisStatusFilters[status]) }] };
  if (codYear || codQuarter || (codFrom && codTo)) {
    const candidates = await database.plant.findMany({ where, select: { id: true, ...codSelect } });
    const matches = candidates.filter(plant => {
      const cod = effectiveCod(plant);
      if (!cod) return false;
      const date = cod.toISOString().slice(0, 10);
      return (!codFrom || date >= codFrom) && (!codTo || date <= codTo)
        && (!codYear || codYear.includes(String(cod.getUTCFullYear()).padStart(4, '0')))
        && (!codQuarter || codQuarter.some(quarter => Number(quarter) === Math.floor(cod.getUTCMonth() / 3) + 1));
    });
    where = { ...where, id: { in: matches.map(plant => plant.id) } };
  }
  if (ngcpRegion || ngcpDistrict) {
    const candidates = await database.plant.findMany({ where, select: { id: true, ...locationSelect } });
    const matches = candidates.filter(plant => {
      const { region, district } = ngcpLocation(plant);
      return (!ngcpRegion || ngcpRegion.includes(region ?? 'unclassified'))
        && (!ngcpDistrict || ngcpDistrict.includes(district ?? 'unclassified'));
    });
    where = { ...where, id: { in: matches.map(plant => plant.id) } };
  }
  return where;
}

plants.get('/plants/filter-options', async (req, res) => {
  const [statuses, gea, types, substations] = await Promise.all([
    db.plant.findMany({ where: { doeStatus: { not: null } }, distinct: ['doeStatus'], select: { doeStatus: true } }),
    db.geaStatus.findMany({ select: { id: true, geaStatus: true }, orderBy: [{ geaStatus: 'asc' }, { id: 'asc' }] }),
    db.plantType.findMany({ select: { id: true, plantType: true }, orderBy: [{ plantType: 'asc' }, { id: 'asc' }] }),
    db.substation.findMany({ select: { id: true, substationName: true }, orderBy: [{ substationName: 'asc' }, { id: 'asc' }] }),
  ]);
  const doe = new Map<string, string>();
  for (const status of [...choices.doeStatuses, ...statuses.map(row => row.doeStatus)]) {
    if (status && !doe.has(status.toLowerCase())) doe.set(status.toLowerCase(), status);
  }
  const extras = req.query.powerPlants === 'true' ? await powerPlantFilterOptions() : {};
  res.json({
    ...extras,
    doeStatus: [...doe.values()].sort().map(value => ({ value, label: value })),
    geaId: gea.flatMap(row => row.geaStatus ? [{ value: row.id, label: row.geaStatus }] : []),
    plantTypeId: types.flatMap(row => row.plantType ? [{ value: row.id, label: row.plantType }] : []),
    substationId: substations.flatMap(row => row.substationName ? [{ value: row.id, label: row.substationName }] : []),
  });
});

async function powerPlantFilterOptions() {
  const [plants, districts] = await Promise.all([
    db.plant.findMany({ select: codSelect }),
    db.regionDistrict.findMany({ select: { regionDistrict: true } }),
  ]);
  const years = [...new Set(plants.flatMap(plant => {
    const date = effectiveCod(plant);
    return date ? [String(date.getUTCFullYear()).padStart(4, '0')] : [];
  }))].sort().reverse();
  const districtCodes = [...new Set(districts.flatMap(row => row.regionDistrict?.trim().toUpperCase() || []))]
    .sort((a, b) => a.localeCompare(b, 'en-PH', { numeric: true }));
  const options = (values: string[]) => values.map(value => ({ value, label: value }));
  const unclassified = { value: 'unclassified', label: 'Unclassified' };
  return {
    codYear: options(years),
    codQuarter: ['1', '2', '3', '4'].map(value => ({ value, label: 'Q' + value })),
    ngcpRegion: [...options(Object.values(ngcpRegions)), unclassified],
    ngcpDistrict: [...options(districtCodes), unclassified],
    sisStatus: Object.entries(sisStatusOptions).map(([value, label]) => ({ value, label })),
  };
}

plants.get('/plants/region-summary', async (req, res) => {
  const summary = await db.$transaction(async tx => {
    const where = await powerPlantWhere(req.query, tx);
    const capacities = await tx.plant.aggregate({
      where,
      _count: { _all: true, ratedMwacCapacityAsPerDoeFile: true },
      _sum: { ratedMwacCapacityAsPerDoeFile: true },
    });
    const sisApprovedPlants = await tx.plant.count({ where: { AND: [where, sisApproved] } });
    const capacityGroups = await tx.plant.groupBy({
      by: ['typeId'],
      where: { AND: [where, { ratedMwacCapacityAsPerDoeFile: { gt: 0 } }] },
      _sum: { ratedMwacCapacityAsPerDoeFile: true },
    });
    const types = await tx.plantType.findMany({
      where: { id: { in: capacityGroups.flatMap(({ typeId }) => typeId ? [typeId] : []) } },
      select: { id: true, plantType: true },
    });
    const typeNames = new Map(types.map(({ id, plantType }) => [id, plantType?.trim()]));
    const capacityTotals = new Map<string, number>();
    for (const group of capacityGroups) {
      const name = typeNames.get(group.typeId ?? '') || 'Unspecified type';
      const capacity = Number(group._sum.ratedMwacCapacityAsPerDoeFile);
      capacityTotals.set(name, (capacityTotals.get(name) ?? 0) + capacity);
    }
    return {
      sisApprovedPlants,
      plantsByNgcpLocation: await summarizeNgcpLocations(tx, where),
      capacityByPlantType: [...capacityTotals]
        .map(([name, capacityMw]) => ({ name, capacityMw }))
        .sort((a, b) => b.capacityMw - a.capacityMw || a.name.localeCompare(b.name)),
      totalRatedCapacityMwac: capacities._sum.ratedMwacCapacityAsPerDoeFile,
      plantsWithRatedCapacity: capacities._count.ratedMwacCapacityAsPerDoeFile,
      totalPlants: capacities._count._all,
    };
  }, { isolationLevel: 'RepeatableRead' });
  res.json(summary);
});

plants.get('/plants', async (req, res) => {
  const where = await powerPlantWhere(req.query, db);
  const rows = await db.plant.findMany({
    where,
    include: {
      type: { select: { plantType: true } },
      locations: { select: { target: { select: { province: true, municipality: true, mainIsland: true } } } },
      otcaByPlants: otcaCodSource,
      memoByPlants: memoCodSource,
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }], ...page(req),
  });
  res.json(rows.map(row => {
    const { otcaByPlants, memoByPlants, ...plant } = row;
    return { ...plant, effectiveCod: effectiveCod(row) };
  }));
});

plants.get('/plants/map', async (req, res) => {
  const where = await powerPlantWhere(req.query, db);
  res.json(await db.plant.findMany({
    where,
    select: {
      id: true, name: true, ratedMwacCapacityAsPerDoeFile: true,
      type: { select: { plantType: true } },
      locations: { select: { target: { select: { province: true, municipality: true } } } },
      otcaByPlants: {
        where: { owner: { plantSLocationLattitude: { not: null }, plantSLocationLongitude: { not: null } } },
        select: { owner: { select: { plantSLocationLattitude: true, plantSLocationLongitude: true } } },
      },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    ...page(req),
  }));
});

plants.get('/plants/:id', async (req, res) => {
  const result = await db.plant.findFirst({
    where: { id: param(req) },
    include: {
      type: true, gea: true, connectionStatus: true, locations: { include: { target: true } },
      connectionSubstation: { select: { substationName: true } },
      otcaByPlants: otcaCodSource,
      memoByPlants: memoCodSource,
      assignments: { where: { endedAt: null }, include: { engineer: { select: { id: true, name: true } } }, orderBy: { id: 'asc' }, take: 100 },
    },
  });
  if (!result) return fail(404, 'Plant not found');
  const { otcaByPlants, memoByPlants, ...plant } = result;
  const linkedOtca = { plants: { some: { targetId: plant.id } } };
  const latestOtcaFirst: Prisma.OtcaOrderByWithRelationInput[] = [
    { applicationDate: { sort: 'desc', nulls: 'last' } },
    { number: { sort: 'desc', nulls: 'last' } },
    { id: 'asc' },
  ];
  const [readiness, exemption, connection, substationApplication] = await Promise.all([
    getReadiness({ id: plant.id }),
    db.plant.findFirst({ where: { id: plant.id, AND: [sisExempted] }, select: { id: true } }),
    db.otca.findFirst({
      where: {
        ...linkedOtca,
        OR: [
          { voltage: { voltageLevel: { notIn: [''] } } },
          { connectionConfiguration: { notIn: [''] } },
          { proposedConnectionScheme: { notIn: [''] } },
        ],
      },
      orderBy: latestOtcaFirst,
      select: {
        voltage: { select: { voltageLevel: true } },
        connectionConfiguration: true,
        proposedConnectionScheme: true,
      },
    }),
    db.otca.findFirst({
      where: { ...linkedOtca, substationId: { not: null } },
      orderBy: latestOtcaFirst,
      select: { substationId: true, substation: { select: { substationName: true } } },
    }),
  ]);
  res.json({
    ...plant,
    connectionSubstationId: substationApplication?.substationId ?? plant.connectionSubstationId,
    connectionSubstation: substationApplication?.substation ?? plant.connectionSubstation,
    effectiveCod: effectiveCod(result),
    calculatedPlanningRiskStatus: planningRiskStatus(readiness ? timeline(readiness) : []),
    sisExempted: Boolean(exemption),
    voltageLevel: connection?.voltage?.voltageLevel ?? null,
    connectionConfiguration: connection?.connectionConfiguration ?? null,
    proposedConnectionScheme: connection?.proposedConnectionScheme ?? null,
  });
});

const manualPlantFields = {
    location: z.object({ municipality: title, province: title }).strict().optional(),
    plantTypeName: title.optional(),
    geaStatusName: title.optional(),
  };
const manualPlantInput = z.object(manualPlantFields);

async function resolvePlantEntry(
  tx: Prisma.TransactionClient,
  input: { typeId?: string | null; geaId?: string | null },
  { locationIds = [], location, plantTypeName, geaStatusName }: z.infer<typeof manualPlantInput> & { locationIds?: string[] },
) {
  const selectedLocations = new Set(locationIds);
  if (location) {
    const province = { equals: location.province, mode: 'insensitive' as const };
    const existing = await tx.location.findFirst({
      where: { province, municipality: { equals: location.municipality, mode: 'insensitive' } },
      orderBy: { id: 'asc' }, select: { id: true },
    });
    if (existing) selectedLocations.add(existing.id);
    else {
      const official = await tx.powerPlantLocation.findFirst({
        where: { province, municipality: { equals: location.municipality, mode: 'insensitive' } },
        orderBy: { id: 'asc' },
        select: { combined: true, mainIsland: true, region: true },
      });
      const nearby = official ? [] : await tx.location.findMany({ where: { province }, select: { mainIsland: true, region: true } });
      const islands = [...new Set(nearby.flatMap(row => row.mainIsland?.trim() || []))];
      const regions = [...new Set(nearby.flatMap(row => row.region?.trim() || []))];
      const created = await tx.location.create({
        data: {
          ...location, combined: official?.combined ?? location.municipality + ', ' + location.province,
          mainIsland: official?.mainIsland ?? (islands.length === 1 ? islands[0] : null),
          region: official?.region ?? (regions.length === 1 ? regions[0] : null),
        },
        select: { id: true },
      });
      selectedLocations.add(created.id);
    }
  }
  if (plantTypeName) {
    const existing = await tx.plantType.findFirst({
      where: { plantType: { equals: plantTypeName, mode: 'insensitive' } }, orderBy: { id: 'asc' },
      select: { id: true },
    });
    input.typeId = (existing ?? await tx.plantType.create({ data: { plantType: plantTypeName }, select: { id: true } })).id;
  }
  if (geaStatusName) {
    const existing = await tx.geaStatus.findFirst({
      where: { geaStatus: { equals: geaStatusName, mode: 'insensitive' } }, orderBy: { id: 'asc' },
      select: { id: true },
    });
    input.geaId = (existing ?? await tx.geaStatus.create({ data: { geaStatus: geaStatusName }, select: { id: true } })).id;
  }
  return selectedLocations;
}

plants.post('/plants', roles('MANAGER', 'ENGINEER'), async (req, res) => {
  const { locationIds = [], location, plantTypeName, geaStatusName, ...input } = plantCreate.extend(manualPlantFields).parse(req.body);
  const result = await transaction(async tx => {
    const user = actor(req);
    if (user.role === 'ENGINEER' && input.interimCovered !== undefined) fail(403, 'Only managers can set interim coverage');
    const selectedLocations = await resolvePlantEntry(tx, input, { locationIds, location, plantTypeName, geaStatusName });
    const row = await tx.plant.create({ data: input });
    if (selectedLocations.size) {
      await tx.plantLocationsLink.createMany({ data: [...selectedLocations].map(targetId => ({ ownerId: row.id, targetId })) });
    }
    if (user.role === 'ENGINEER') await tx.assignment.create({ data: { plantId: row.id, engineerId: user.id } });
    await audit(tx, 'PLANT_CREATED', actor(req).id, row.id);
    return row;
  });
  res.status(201).json(result);
});

plants.post('/plants/import', roles('MANAGER', 'ENGINEER'), async (req, res) => {
  const user = actor(req);
  const { rows } = z.object({
    rows: z.array(plantInput.pick({ name: true, company: true, doeTargetCod: true, plantStatus: true, ratedMwacCapacityAsPerDoeFile: true })).min(1).max(100),
  }).strict().parse(req.body);
  const key = (name: string, company?: string | null) => JSON.stringify([name.toLowerCase(), (company ?? '').toLowerCase()]);
  const keys = rows.map(row => key(row.name, row.company));
  if (new Set(keys).size !== keys.length) return fail(409, 'Duplicate plant and developer in this import');
  const created = await transaction(async tx => {
    const duplicate = await tx.plant.findFirst({
      where: { OR: rows.map(row => ({
        name: { equals: row.name, mode: 'insensitive' },
        ...(row.company ? { company: { equals: row.company, mode: 'insensitive' as const } }
          : { OR: [{ company: null }, { company: '' }] }),
      })) }, select: { id: true },
    });
    if (duplicate) return fail(409, 'A matching plant and developer already exists in the directory');
    const plants = await tx.plant.createManyAndReturn({ data: rows, select: { id: true } });
    if (user.role === 'ENGINEER') {
      await tx.assignment.createMany({ data: plants.map(plant => ({ plantId: plant.id, engineerId: user.id })) });
    }
    await tx.audit.createMany({ data: plants.map(plant => ({ event: 'PLANT_IMPORTED', actorId: user.id, targetId: plant.id })) });
    return plants.length;
  });
  res.status(201).json({ created });
});


const plantUpdate = plantCreate.partial().extend({
  ...manualPlantFields,
  includedInDoeTaskForce200Projects: title.nullable().optional(),
  doeStatus: title.nullable().optional(),
  planningRiskStatus: title.nullable().optional(),
  groupImplementor: title.nullable().optional(),
}).refine(value => Object.keys(value).length > 0);

plants.patch('/plants/:id', roles('MANAGER', 'ENGINEER'), async (req, res) => {
  const user = actor(req);
  const plantId = param(req);
  const { locationIds, location, plantTypeName, geaStatusName, ...input } = plantUpdate.parse(req.body);
  const result = await transaction(async tx => {
    const where = { id: plantId, AND: [plantScope(user)] };
    const before = await tx.plant.findUniqueOrThrow({ where, include: { locations: { select: { targetId: true } } } });
    const selectedLocations = await resolvePlantEntry(tx, input, {
      locationIds: locationIds ?? before.locations.map(link => link.targetId),
      location, plantTypeName, geaStatusName,
    });
    const row = await tx.plant.update({ where, data: input });
    const fields = Object.keys(input) as Array<keyof typeof input>;
    const previous: Record<string, unknown> = Object.fromEntries(fields.map(key => [key, before[key]]));
    const changes: Record<string, unknown> = Object.fromEntries(fields.map(key => [key, row[key]]));
    if (locationIds || location) {
      const selected = [...selectedLocations];
      await tx.plantLocationsLink.deleteMany({ where: { ownerId: plantId, targetId: { notIn: selected } } });
      await tx.plantLocationsLink.createMany({ data: selected.map(targetId => ({ ownerId: plantId, targetId })), skipDuplicates: true });
      previous.locationIds = before.locations.map(link => link.targetId);
      changes.locationIds = selected;
    }
    await audit(tx, 'PLANT_UPDATED', user.id, row.id, JSON.parse(JSON.stringify({
      fields: Object.keys(changes), previousStatus: before.plantStatus, status: row.plantStatus, previous, changes,
    })));
    return row;
  });
  res.json(result);
});

plants.get('/plants/:id/connections', async (req, res) => {
  const plantId = param(req);
  if (!await db.plant.findUnique({ where: { id: plantId }, select: { id: true } })) fail(404, 'Plant not found');
  res.json(await db.connectionRequirement.findMany({
    where: { study: { plants: { some: { targetId: plantId } } } },
    include: { study: { select: { sisCode: true } }, component: { include: { project: true } } }, orderBy: { id: 'asc' }, ...page(req),
  }));
});

plants.get('/tdp/components', async (req, res) => {
  const user = actor(req);
  const where = user.role === 'MANAGER' ? {} : {
    connectionRequirementByComponent: { some: { study: { plants: { some: { target: plantScope(user) } } } } },
  };
  res.json(await db.tdpComponent.findMany({ where, include: { project: true }, orderBy: { id: 'asc' }, ...page(req) }));
});

plants.get('/tdp/projects', async (req, res) => {
  const user = actor(req);
  const where = user.role === 'MANAGER' ? {} : {
    tdpComponentByProject: { some: { connectionRequirementByComponent: { some: { study: { plants: { some: { target: plantScope(user) } } } } } } },
  };
  res.json(await db.tdpProject.findMany({ where, orderBy: { id: 'asc' }, ...page(req) }));
});

