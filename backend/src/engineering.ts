import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { audit, db, transaction } from './db.js';
import { fail, id, page, param, title } from './http.js';
import { actor, roles } from './security.js';
import { engineerScope } from './scope.js';
import { effectiveCod, memoCodSource, otcaCodSource } from './latest-cod.js';
import { cotaStarted } from './work-queue-fields.js';

export const engineering = Router();
const substationFilters = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  grid: z.enum(['Luzon', 'Visayas', 'Mindanao']).optional(),
  application: z.enum(['with', 'without']).optional(),
});
const substationSelect = {
  id: true, legacyId: true, substationName: true, grid: true, substationStatus: true,
  region: { select: { regionDistrict: true, ngcpArea: true } },
  location: { select: { province: true, municipality: true } },
  _count: { select: { otcaBySubstation: true } },
} satisfies Prisma.SubstationSelect;

engineering.get('/substations', async (req, res) => {
  const { search, grid, application } = substationFilters.parse(req.query);
  res.json(await db.substation.findMany({
    where: {
      grid: grid ? { equals: grid, mode: 'insensitive' } : undefined,
      substationName: search ? { contains: search, mode: 'insensitive' } : undefined,
      otcaBySubstation: application === 'with' ? { some: {} }
        : application === 'without' ? { none: {} } : undefined,
    },
    select: substationSelect, orderBy: [{ substationName: 'asc' }, { id: 'asc' }], ...page(req),
  }));
});

engineering.get('/substations/:id/otca', async (req, res) => {
  const substationId = param(req);
  if (!await db.substation.findUnique({ where: { id: substationId }, select: { id: true } })) {
    return fail(404, 'Substation not found');
  }
  res.json(await db.otca.findMany({
    where: { substationId },
    select: {
      id: true, number: true, status: true, cotaStatus: true,
      plants: { orderBy: { targetId: 'asc' }, select: { target: { select: { id: true, name: true } } } },
    },
    orderBy: [{ number: 'asc' }, { id: 'asc' }], ...page(req),
  }));
});
const otcaSelect = {
  id: true, legacyId: true, number: true, status: true, applicationDate: true,
  engineerId: true, activePassDeadline: true, cotaStartDate: true, cotaStopDate: true, cotaResumeDate: true,
  cotaSubmissionDateForReview: true, cotaDashUploadingDate: true, cotaReleasedDateToRra: true,
  cotaStatus: true, cotaCounterStatus: true, proceedToSisStage: true, studyId: true,
} satisfies Prisma.OtcaSelect;
const studySelect = {
  id: true, legacyId: true, sisCode: true, engineerId: true, sisCreatorType: true, providerId: true,
  sisReportType: true, targetStartDateInOos: true, actualStartDateOfSisEngineer: true, finalSubmissionDateOfQsp: true,
  sisSubmissionDateForReview: true, sisDashUploadingDate: true, sisReleasedDateToRra: true,
  sisStopDate: true, sisResumeDate: true, status: true, fsStatus: true, categoryId: true,
} satisfies Prisma.StudySelect;

for (const route of ['/otca', '/cota']) {
  engineering.get(route, async (req, res) => {
    res.json(await db.otca.findMany({
      select: otcaSelect, orderBy: { id: 'asc' }, ...page(req),
    }));
  });
}
engineering.get('/sis-fs', async (req, res) => {
  res.json(await db.study.findMany({
    select: studySelect, orderBy: { id: 'asc' }, ...page(req),
  }));
});

engineering.get(['/plants/:id/otca', '/plants/:id/cota'], async (req, res) => {
  const id = param(req);
  if (!await db.plant.findUnique({ where: { id }, select: { id: true } })) return fail(404, 'Plant not found');
  res.json(await db.otca.findMany({
    where: {
      plants: { some: { targetId: id } },
      ...(req.path.replace(/\/$/, '').endsWith('/cota') ? cotaStarted : {}),
    },
    select: { ...otcaSelect, cotaDashLink: true, cotaDocumentLink: true },
    orderBy: { id: 'asc' }, ...page(req),
  }));
});

engineering.get('/plants/:id/sis-fs', async (req, res) => {
  const id = param(req);
  if (!await db.plant.findUnique({ where: { id }, select: { id: true } })) return fail(404, 'Plant not found');
  res.json(await db.study.findMany({
    where: { plants: { some: { targetId: id } } },
    select: {
      ...studySelect,
      sisDashLink: true,
      sisDocumentLink: true,
      connectionRequirementByStudy: {
        orderBy: { id: 'asc' },
        select: {
          id: true,
          detailsOfGridConnectionRequirements: true,
          component: { select: { name: true } },
        },
      },
    },
    orderBy: { id: 'asc' }, ...page(req),
  }));
});

engineering.get('/activities', async (req, res) => {
  const context = {
    engineer: { select: { name: true } },
    plants: { select: { target: { select: { id: true, name: true } } } },
  } satisfies Pick<Prisma.OtcaSelect, 'engineer' | 'plants'>;
  const [otca, studies] = await Promise.all([
    db.otca.findMany({ select: { ...otcaSelect, ...context }, orderBy: { id: 'asc' }, ...page(req) }),
    db.study.findMany({ select: { ...studySelect, ...context }, orderBy: { id: 'asc' }, ...page(req) }),
  ]);
  res.json({ otca, studies });
});

const accessPersonnel: Prisma.PersonnelWhereInput = {
  user: { isNot: { role: 'ENGINEER' } },
  OR: [
    { designation: { equals: 'Engineer', mode: 'insensitive' } },
    { otcaByEngineer: { some: {} } }, { studyByEngineer: { some: {} } }, { memoByEngineer: { some: {} } },
  ],
};

engineering.post('/workload/personnel', roles('MANAGER'), async (req, res) => {
  const { name, group } = z.object({
    name: title.transform(value => value.replace(/\s+/g, ' ')),
    group: z.array(z.enum(['Section 1', 'Section 2'])).min(1).max(2),
  }).strict().parse(req.body);
  const personnel = await transaction(async tx => {
    const existing = await tx.personnel.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true },
    });
    if (existing) return fail(409, 'A personnel record with this name already exists');
    const result = await tx.personnel.create({
      data: { name, designation: 'Engineer', group: [...new Set(group)].sort() },
      select: { id: true, name: true },
    });
    await audit(tx, 'PERSONNEL_CREATED', actor(req).id, result.id, { designation: 'Engineer', group });
    return result;
  });
  res.status(201).json(personnel);
});

engineering.get('/workload/roster', roles('MANAGER', 'SENIOR_HEAD'), async (req, res) => {
  const viewer = actor(req);
  const { skip, take } = page(req);
  const result = await db.$transaction(async tx => {
    const accessTotal = viewer.role === 'MANAGER' ? await tx.personnel.count({ where: accessPersonnel }) : 0;
    const legacy = skip < accessTotal ? await tx.personnel.findMany({
      where: accessPersonnel, skip, take,
      orderBy: [{ otcaByEngineer: { _count: 'desc' } }, { studyByEngineer: { _count: 'desc' } }, { memoByEngineer: { _count: 'desc' } }, { name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, _count: { select: { otcaByEngineer: true, studyByEngineer: true, memoByEngineer: true } } },
    }) : [];
    const accounts = legacy.length < take ? await tx.user.findMany({
      where: {
        AND: [
          engineerScope(viewer),
          { NOT: { name: { startsWith: 'Fictional demo ', mode: 'insensitive' } } },
        ],
      },
      skip: Math.max(0, skip - accessTotal), take: take - legacy.length,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, _count: { select: { engineerAssignments: { where: { endedAt: null } } } },
        personnel: { select: { _count: { select: { otcaByEngineer: true, studyByEngineer: true, memoByEngineer: true } } } },
      },
    }) : [];
    return [
      ...legacy.map(({ id, name, _count }) => ({ id, name: name || 'Unnamed personnel', source: 'access', activeAssignments: null,
        activityCount: _count.otcaByEngineer + _count.studyByEngineer + _count.memoByEngineer })),
      ...accounts.map(({ id, name, _count, personnel }) => ({ id, name, source: 'account', activeAssignments: _count.engineerAssignments,
        activityCount: viewer.role === 'MANAGER' && personnel ? personnel._count.otcaByEngineer + personnel._count.studyByEngineer + personnel._count.memoByEngineer : null })),
    ];
  }, { isolationLevel: 'RepeatableRead' });
  res.json(result);
});

const memoWorkloadSelect = {
  id: true, legacyId: true, title: true, status: true, dateAssigned: true,
  dateStartedByEngineer: true, dateSubmissionForReview: true, dateUploadedToDash: true, dateForwardedToRra: true,
} satisfies Prisma.MemoSelect;

engineering.get('/workload/attention', async (req, res) => {
  const viewer = actor(req);
  const { section, engineerId, personnelId } = z.object({
    section: z.enum(['Section 1', 'Section 2']).optional(),
    engineerId: id.optional(),
    personnelId: id.optional(),
  }).parse(req.query);
  if ((section || personnelId) && viewer.role !== 'MANAGER') return fail(403, 'Manager access required for this filter');
  const engineer = engineerId ? { AND: [engineerScope(viewer), { id: engineerId }] } : engineerScope(viewer);
  const personnel: Prisma.PersonnelWhereInput | undefined = personnelId
    ? { AND: [accessPersonnel, { id: personnelId }] }
    : engineerId || viewer.role !== 'MANAGER' ? { user: engineer }
    : section ? { group: { has: section } } : undefined;
  const engineerSummaryFields = { id: true, name: true, group: true } as const;
  const assignee = { engineer: { select: engineerSummaryFields }, plants: {
    orderBy: { targetId: 'asc' as const }, select: { target: { select: { id: true, name: true } } },
  } };
  const memoScope: Prisma.MemoWhereInput = !personnel ? {}
    : personnelId || section ? { engineer: personnel }
    : { OR: [{ engineer: personnel }, { engineerId: null, letter: { author: engineer } }] };
  const result = await db.$transaction(async tx => {
    const otca = await tx.otca.findMany({
      where: { engineer: personnel }, select: { ...otcaSelect, ...assignee },
    });
    const cota = await tx.otca.findMany({
      where: { AND: [{ engineer: personnel }, cotaStarted] }, select: { id: true },
    });
    const studies = await tx.study.findMany({
      where: { engineer: personnel }, select: { ...studySelect, ...assignee },
    });
    const memos = await tx.memo.findMany({
      where: memoScope,
      select: { ...memoWorkloadSelect, ...assignee, letter: { select: { author: {
        select: { id: true, name: true, personnel: { select: engineerSummaryFields } },
      } } } },
    });
    const cotaIds = new Set(cota.map(row => row.id));
    return {
      pass: otca.filter(row => !cotaIds.has(row.id)),
      cota: otca.filter(row => cotaIds.has(row.id)),
      studies,
      memos: memos.map(({ letter, ...row }) => {
        const author = letter?.author;
        const fallback = author && { id: author.id, name: author.name, group: author.personnel?.group ?? [] };
        return { ...row, engineer: row.engineer ?? fallback ?? null };
      }),
    };
  }, { isolationLevel: 'RepeatableRead' });
  res.json(result);
});

engineering.get(['/workload/engineers/:id/projects', '/workload/personnel/:id/projects'], async (req, res) => {
  const engineerId = param(req);
  const viewer = actor(req);
  const legacy = req.path.startsWith('/workload/personnel/');
  if (legacy && viewer.role !== 'MANAGER') return fail(404, 'Engineer not found');
  const engineer = { ...engineerScope(viewer), AND: [{ id: engineerId }] };
  const personnel = legacy ? { id: engineerId } : { user: engineer };
  const otcaOwner = { engineer: personnel };
  const memoOwner = legacy ? { engineer: personnel } : { OR: [{ engineer: personnel }, { letter: { author: engineer } }] };
  const assigned = { assignments: { some: { engineer, endedAt: null } } };
  const linked = [
    { otcaByPlants: { some: { owner: otcaOwner } } },
    { studyByPlants: { some: { owner: otcaOwner } } },
    { memoByPlants: { some: { owner: memoOwner } } },
  ];
  const where: Prisma.PlantWhereInput = legacy ? { OR: linked } : viewer.role === 'MANAGER' ? { OR: [assigned, ...linked] } : assigned;
  const pagination = page(req);
  const workload = await db.$transaction(async tx => {
    const identity = legacy
      ? await tx.personnel.findFirst({ where: { ...accessPersonnel, id: engineerId }, select: { id: true, name: true } })
      : await tx.user.findFirst({ where: engineer, select: { id: true, name: true } });
    if (!identity) return fail(404, 'Engineer not found');
    const projects = await tx.plant.findMany({
      where, orderBy: [{ name: 'asc' }, { id: 'asc' }], ...pagination,
      select: {
        id: true, legacyId: true, name: true, company: true, plantStatus: true,
        completionPercent: true, doeTargetCod: true, latestCod: true,
        otcaByPlants: { where: { owner: otcaOwner }, orderBy: { ownerId: 'asc' }, select: { owner: { select: otcaSelect } } },
        studyByPlants: { where: { owner: otcaOwner }, orderBy: { ownerId: 'asc' }, select: { owner: { select: studySelect } } },
        memoByPlants: {
          where: { owner: memoOwner },
          orderBy: { ownerId: 'asc' },
          select: { owner: { select: memoWorkloadSelect } },
        },
      },
    });
    const codSources = await tx.plant.findMany({
      where: { id: { in: projects.map(project => project.id) } },
      select: {
        id: true, doeTargetCod: true, latestCod: true,
        otcaByPlants: otcaCodSource, memoByPlants: memoCodSource,
      },
    });
    const codByPlant = new Map(codSources.map(plant => [plant.id, effectiveCod(plant)]));
    const total = await tx.plant.count({ where });
    const outsideProject = { plants: { none: { target: where } } };
    const otcaWhere = { ...otcaOwner, ...outsideProject };
    const memoWhere = { ...memoOwner, ...outsideProject };
    const activityPage = { ...pagination, take: pagination.take + 1 };
    const otca = await tx.otca.findMany({ where: otcaWhere, orderBy: { id: 'asc' }, select: otcaSelect, ...activityPage });
    const studies = await tx.study.findMany({ where: otcaWhere, orderBy: { id: 'asc' }, select: studySelect, ...activityPage });
    const memos = await tx.memo.findMany({ where: memoWhere, orderBy: { id: 'asc' }, select: memoWorkloadSelect, ...activityPage });
    return { engineer: { ...identity, name: identity.name || 'Unnamed personnel' },
      projects: projects.map(project => ({ ...project, effectiveCod: codByPlant.get(project.id) ?? null })), total, otherActivities: {
      otca: otca.slice(0, pagination.take), studies: studies.slice(0, pagination.take), memos: memos.slice(0, pagination.take),
      hasMore: [otca, studies, memos].some(rows => rows.length > pagination.take),
    } };
  }, { isolationLevel: 'RepeatableRead' });
  res.json(workload);
});

