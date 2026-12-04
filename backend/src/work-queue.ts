import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { audit, db, transaction, type Database } from './db.js';
import { fail, id, page, param } from './http.js';
import { actor } from './security.js';
import { cotaStarted, parseFields, queueFields, stageSchema, type Stage } from './work-queue-fields.js';
import { activityChanges } from './activity-changes.js';

export const workQueue = Router();
const plantLinks = { select: { targetId: true, target: { select: { id: true, name: true } } }, orderBy: { targetId: 'asc' } } as const;
const componentRequirements = { select: { study: { select: { plants: {
  select: { target: { select: { id: true, name: true, ratedMwacCapacityAsPerDoeFile: true } } },
} } } } } as const;
const assignment = { engineer: { select: { name: true } }, plants: plantLinks } as const;
const otcaExtras = ['cotaDashLink', 'cotaDocumentLink'] as const;
const studyExtras = ['sisDashLink', 'sisDocumentLink'] as const;
const memoExtras = ['dashLink', 'memoCopyLink'] as const;
const lookupSchema = z.enum(['personnel', 'plants', 'substations', 'voltages', 'studies', 'providers', 'categories', 'memoTypes', 'pendingCota', 'approvedLetters', 'tdp', 'components']);

workQueue.get('/work-queue/fields/:stage', (req, res) => {
  const stage = stageSchema.parse(req.params.stage);
  res.json({ create: queueFields(stage, true), edit: queueFields(stage, false) });
});

workQueue.get('/work-queue/lookups/:source', async (req, res) => {
  const source = lookupSchema.parse(req.params.source);
  const orderBy = { id: 'asc' } as const;
  const args = { orderBy, ...page(req) };
  const fallback = (label: string | number | null, legacyId: number | null) => label ?? (legacyId === null ? 'Unnamed record' : 'Access #' + legacyId);
  switch (source) {
    case 'personnel': return res.json((await db.personnel.findMany({ ...args, select: { id: true, name: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.name, row.legacyId) })));
    case 'plants': return res.json((await db.plant.findMany({ ...args, select: { id: true, name: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.name, row.legacyId) })));
    case 'substations': return res.json((await db.substation.findMany({ ...args, select: { id: true, substationName: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.substationName, row.legacyId) })));
    case 'voltages': return res.json((await db.voltage.findMany({ ...args, select: { id: true, voltageLevel: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.voltageLevel, row.legacyId) })));
    case 'studies': return res.json((await db.study.findMany({ ...args, select: { id: true, sisCode: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.sisCode, row.legacyId) })));
    case 'providers': return res.json((await db.provider.findMany({ ...args, select: { id: true, qspName: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.qspName, row.legacyId) })));
    case 'categories': return res.json((await db.connectionCategory.findMany({ ...args, select: { id: true, categories: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.categories, row.legacyId) })));
    case 'memoTypes': return res.json((await db.memoType.findMany({ ...args, select: { id: true, memoType: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.memoType, row.legacyId) })));
    case 'pendingCota': {
      const plantId = id.optional().parse(req.query.plantId);
      return res.json((await db.otca.findMany({
        ...args, where: { NOT: cotaStarted, plants: plantId ? { some: { targetId: plantId } } : undefined },
        select: { id: true, number: true, legacyId: true },
      })).map(row => ({ id: row.id, label: 'OTCA ' + fallback(row.number, row.legacyId) })));
    }
    case 'approvedLetters': return res.json((await db.memoLetter.findMany({
      ...args, where: { status: 'APPROVED', memo: null }, select: { id: true, title: true },
    })).map(row => ({ id: row.id, label: row.title })));
    case 'tdp': return res.json((await db.tdpProject.findMany({ ...args, select: { id: true, name: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.name, row.legacyId) })));
    case 'components': return res.json((await db.tdpComponent.findMany({ ...args, select: { id: true, name: true, legacyId: true, project: { select: { name: true } } } }))
      .map(row => ({ id: row.id, label: [row.project?.name, fallback(row.name, row.legacyId)].filter(Boolean).join(' / ') })));
  }
});

workQueue.get('/work-queue/:stage', async (req, res) => {
  const stage = stageSchema.parse(req.params.stage);
  const record = id.optional().parse(req.query.record);
  const args = { orderBy: { id: 'asc' } as const, ...page(req), where: { id: record } };
  switch (stage) {
    case 'pass':
    case 'cota': return res.json(await db.otca.findMany({ ...args, where: { ...args.where, ...(stage === 'cota' ? cotaStarted : {}) },
      omit: Object.fromEntries(otcaExtras.map(key => [key, true])), include: assignment }));
    case 'sis-fs': return res.json(await db.study.findMany({ ...args,
      omit: Object.fromEntries(studyExtras.map(key => [key, true])), include: { ...assignment, connectionRequirementByStudy: {
        orderBy: { id: 'asc' }, include: { component: { select: { name: true, project: { select: { name: true } } } } },
      } } }));
    case 'memos': return res.json(await db.memo.findMany({ ...args,
      omit: Object.fromEntries(memoExtras.map(key => [key, true])),
      include: { ...assignment, types: { select: { targetId: true }, orderBy: { targetId: 'asc' } } } }));
    case 'tdp': return res.json(await db.tdpProject.findMany({ ...args, include: { tdpComponentByProject: {
      orderBy: { id: 'asc' }, include: { connectionRequirementByComponent: componentRequirements },
    } } }));
    case 'component': return res.json(await db.tdpComponent.findMany({
      ...args, include: {
        project: { select: { id: true, name: true, gridArea: true, ercStatus: true } },
        connectionRequirementByComponent: componentRequirements,
      },
    }));
    case 'connection': return res.json(await db.connectionRequirement.findMany(args));
  }
});

async function syncPlantLinks(tx: Database, stage: Stage, ownerId: string, values?: string[]) {
  if (!values) return;
  const ids = [...new Set(values)];
  const where = { ownerId, targetId: { notIn: ids } };
  const data = ids.map(targetId => ({ ownerId, targetId }));
  if (stage === 'pass' || stage === 'cota') {
    await tx.otcaPlantsLink.deleteMany({ where });
    await tx.otcaPlantsLink.createMany({ data, skipDuplicates: true });
  } else if (stage === 'sis-fs') {
    await tx.studyPlantsLink.deleteMany({ where });
    await tx.studyPlantsLink.createMany({ data, skipDuplicates: true });
  } else if (stage === 'memos') {
    await tx.memoPlantsLink.deleteMany({ where });
    await tx.memoPlantsLink.createMany({ data, skipDuplicates: true });
  }
}

async function syncMemoTypes(tx: Database, ownerId: string, values?: string[]) {
  if (!values) return;
  const ids = [...new Set(values)];
  await tx.memoTypesLink.deleteMany({ where: { ownerId, targetId: { notIn: ids } } });
  await tx.memoTypesLink.createMany({ data: ids.map(targetId => ({ ownerId, targetId })), skipDuplicates: true });
}

type ActivityStage = 'pass' | 'cota' | 'sis-fs' | 'memos';
const isActivity = (stage: Stage): stage is ActivityStage =>
  stage === 'pass' || stage === 'cota' || stage === 'sis-fs' || stage === 'memos';

async function activitySnapshot(tx: Database, stage: ActivityStage, id: string): Promise<Record<string, unknown>> {
  const where = { id };
  const row = stage === 'pass' || stage === 'cota'
    ? await tx.otca.findUniqueOrThrow({ where, include: { ...assignment, substation: { select: { substationName: true } },
      voltage: { select: { voltageLevel: true } }, study: { select: { sisCode: true } } } })
    : stage === 'sis-fs'
      ? await tx.study.findUniqueOrThrow({ where, include: { ...assignment, category: { select: { categories: true } },
        provider: { select: { qspName: true } } } })
      : await tx.memo.findUniqueOrThrow({ where, include: { ...assignment,
        types: { select: { targetId: true, target: { select: { memoType: true } } }, orderBy: { targetId: 'asc' } } } });
  const reference = (id: string | null, label: string | null | undefined) =>
    id ? { id, label: label ?? id } : null;
  return {
    ...row,
    engineerId: reference(row.engineerId, row.engineer?.name),
    plantIds: row.plants.map(link => reference(link.targetId, link.target.name)),
    ...('types' in row ? { typeIds: row.types.map(link => reference(link.targetId, link.target.memoType)) } : {}),
    ...('substation' in row ? {
      substationId: reference(row.substationId, row.substation?.substationName),
      voltageId: reference(row.voltageId, row.voltage?.voltageLevel),
      studyId: reference(row.studyId, row.study?.sisCode ?? 'Linked SIS study'),
    } : {}),
    ...('provider' in row ? {
      categoryId: reference(row.categoryId, row.category?.categories),
      providerId: reference(row.providerId, row.provider?.qspName),
    } : {}),
  };
}

async function save(stage: Stage, raw: unknown, actorId: string, recordId?: string) {
  const parsed = parseFields(stage, raw, !recordId);
  if (!Object.keys(parsed).length) return fail(400, 'Provide at least one changed field');
  const { plantIds, typeIds, otcaId, letterId, ...data } = parsed;
  const changesAny = (...fields: string[]) => !recordId || fields.some(field => field in data);
  if (stage === 'memos' && ((plantIds as string[] | undefined)?.length === 0 || (typeIds as string[] | undefined)?.length === 0)) {
    return fail(400, 'A memo requires a plant and request type');
  }
  const select = { id: true } as const;
  return transaction(async tx => {
    if (stage === 'cota' && !recordId &&
        !await tx.otca.findFirst({ where: { id: otcaId as string, NOT: cotaStarted }, select })) {
      return fail(409, 'This OTCA record already has a COTA stage or no longer exists');
    }
    const previousId = recordId ?? (stage === 'cota' ? otcaId as string : undefined);
    const before = previousId && isActivity(stage)
      ? await activitySnapshot(tx, stage, previousId)
      : null;
    let row: { id: string };
    if (stage === 'pass' || stage === 'cota') {
      const fields = data as Prisma.OtcaUncheckedCreateInput;
      if (stage === 'cota' && !recordId) {
        row = await tx.otca.update({ where: { id: otcaId as string }, data: { ...fields, cotaStatus: fields.cotaStatus || 'Ongoing Assessment' }, select });
      } else if (recordId) row = await tx.otca.update({ where: { id: recordId, ...(stage === 'cota' ? { AND: [cotaStarted] } : {}) }, data: fields, select });
      else row = await tx.otca.create({ data: { ...fields, status: fields.status || 'Ongoing Ticket' }, select });
    } else if (stage === 'sis-fs') {
      const fields = data as Prisma.StudyUncheckedCreateInput;
      row = recordId ? await tx.study.update({ where: { id: recordId }, data: fields, select })
        : await tx.study.create({ data: { ...fields, status: fields.status || 'Queued SIS' }, select });
    } else if (stage === 'memos') {
      const fields = data as Prisma.MemoUncheckedCreateInput;
      if (recordId) row = await tx.memo.update({ where: { id: recordId }, data: fields, select });
      else {
        const letter = await tx.memoLetter.findFirst({ where: { id: letterId as string, status: 'APPROVED', memo: null },
          select: { id: true, title: true, author: { select: { personnelId: true } } } });
        if (!letter) return fail(409, 'Choose an approved letter that has not been used');
        row = await tx.memo.create({ data: {
          ...fields, letterId: letter.id, title: fields.title || letter.title, status: fields.status || 'Queued',
          engineerId: fields.engineerId ?? letter.author.personnelId,
          dateAssigned: fields.dateAssigned ?? new Date(),
        }, select });
      }
    } else if (stage === 'tdp') {
      const fields = data as Prisma.TdpProjectUncheckedCreateInput;
      row = recordId ? await tx.tdpProject.update({ where: { id: recordId }, data: fields, select })
        : await tx.tdpProject.create({ data: fields, select });
    } else if (stage === 'component') {
      const fields = data as Prisma.TdpComponentUncheckedCreateInput;
      row = recordId ? await tx.tdpComponent.update({ where: { id: recordId }, data: fields, select })
        : await tx.tdpComponent.create({ data: fields, select });
    } else {
      const fields = data as Prisma.ConnectionRequirementUncheckedCreateInput;
      row = recordId ? await tx.connectionRequirement.update({ where: { id: recordId }, data: fields, select })
        : await tx.connectionRequirement.create({ data: fields, select });
    }

    await syncPlantLinks(tx, stage, row.id, plantIds as string[] | undefined);
    if (stage === 'memos') await syncMemoTypes(tx, row.id, typeIds as string[] | undefined);
    if (stage === 'cota') {
      const cota = await tx.otca.findUniqueOrThrow({ where: { id: row.id }, include: { plants: { select: { targetId: true } } } });
      const proceeds = cota.proceedToSisStage?.trim().toLowerCase();
      const status = cota.cotaReleasedDateToRra && cota.cotaDocumentLink && (proceeds === 'yes' || proceeds === 'no') ? 'Completed'
        : cota.cotaDashUploadingDate && cota.cotaDashLink ? 'Pending Approval'
        : cota.cotaSubmissionDateForReview ? 'Under Review'
        : cota.cotaStartDate ? 'Ongoing Assessment' : null;
      if (data.cotaStatus === undefined && changesAny('cotaStartDate', 'cotaSubmissionDateForReview', 'cotaDashUploadingDate', 'cotaReleasedDateToRra', 'proceedToSisStage') &&
          status && status !== cota.cotaStatus &&
          (cota.cotaStatus !== 'Completed' || status === 'Completed')) {
        await tx.otca.update({ where: { id: row.id }, data: { cotaStatus: status } });
      }
      if (data.proceedToSisStage !== undefined && proceeds === 'yes' && !cota.studyId) {
        const study = await tx.study.create({ data: {
          status: 'Queued SIS',
          powerPlantNameAsReflectedInTheSisReport: cota.powerPlantNameAsApplied,
          plantCapacityInMwacAsReflectedInTheSisReport: cota.plantCapacityInMwacAsApplied?.toString(),
        }, select });
        await syncPlantLinks(tx, 'sis-fs', study.id, cota.plants.map(link => link.targetId));
        await tx.otca.update({ where: { id: row.id }, data: { studyId: study.id } });
        await tx.activityEvent.create({ data: { studyId: study.id, actorId, kind: 'ASSIGNMENT_ADDED', occurredAt: new Date() } });
      }
    } else if (stage === 'connection' || (stage === 'sis-fs' && data.status === undefined &&
      changesAny('actualStartDateOfSisEngineer', 'sisSubmissionDateForReview', 'sisDashUploadingDate', 'sisReleasedDateToRra', 'categoryId'))) {
      const studyId = stage === 'sis-fs' ? row.id
        : (await tx.connectionRequirement.findUniqueOrThrow({ where: { id: row.id }, select: { studyId: true } })).studyId;
      if (studyId) {
        const study = await tx.study.findUniqueOrThrow({ where: { id: studyId }, include: {
          category: { select: { categories: true } },
          _count: { select: { connectionRequirementByStudy: true } },
        } });
        const noGridRequirement = /^no grid (project )?require(?:d|ment)$/i.test(study.category?.categories?.trim() ?? '');
        const status = study.sisReleasedDateToRra && study.sisDocumentLink && (study._count.connectionRequirementByStudy > 0 || noGridRequirement) ? 'Completed'
          : study.sisDashUploadingDate && study.sisDashLink ? 'Pending Approval'
          : study.sisSubmissionDateForReview ? 'Under Review'
          : study.actualStartDateOfSisEngineer ? 'Ongoing SIS' : null;
        if (status && status !== study.status && !['Completed', 'Exempted'].includes(study.status ?? '')) {
          await tx.study.update({ where: { id: studyId }, data: { status } });
        }
      }
    } else if (stage === 'memos' && data.status === undefined &&
      changesAny('dateAssigned', 'dateStartedByEngineer', 'dateSubmissionForReview', 'dateUploadedToDash', 'dateForwardedToRra')) {
      const memo = await tx.memo.findUniqueOrThrow({ where: { id: row.id } });
      const status = memo.dateForwardedToRra && memo.memoCopyLink ? 'Completed'
        : memo.dateUploadedToDash && memo.dashLink ? 'Pending Approval'
        : memo.dateSubmissionForReview ? 'Under Review'
        : memo.dateStartedByEngineer ? 'Ongoing Assessment'
        : memo.dateAssigned ? 'Queued' : null;
      if (status && status !== memo.status && memo.status !== 'Completed') {
        await tx.memo.update({ where: { id: row.id }, data: { status } });
      }
    }
    if (isActivity(stage)) {
      const reference = stage === 'pass' || stage === 'cota' ? { otcaId: row.id }
        : stage === 'sis-fs' ? { studyId: row.id } : { memoId: row.id };
      const after = await activitySnapshot(tx, stage, row.id);
      const changes = activityChanges(before, after, queueFields(stage, false));
      if (!recordId || changes.length) await tx.activityEvent.create({
        data: { ...reference, actorId, kind: recordId ? 'ASSIGNMENT_UPDATED' : stage === 'cota' ? 'COTA_STAGE_ADDED' : 'ASSIGNMENT_ADDED', occurredAt: new Date(), changes },
      });
    }
    await audit(tx, recordId ? 'WORK_QUEUE_UPDATED' : 'WORK_QUEUE_ADDED', actorId, row.id,
      JSON.parse(JSON.stringify({ stage, fields: Object.keys(parsed), changes: parsed })));
    return row;
  });
}

workQueue.post('/work-queue/:stage', async (req, res) => {
  const stage = stageSchema.parse(req.params.stage);
  res.status(201).json(await save(stage, req.body, actor(req).id));
});

workQueue.patch('/work-queue/:stage/:id', async (req, res) => {
  const stage = stageSchema.parse(req.params.stage);
  res.json(await save(stage, req.body, actor(req).id, param(req)));
});
