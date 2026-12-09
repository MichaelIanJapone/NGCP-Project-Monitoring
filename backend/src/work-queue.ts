import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { audit, db, transaction, type Database } from './db.js';
import { fail, id, page, param } from './http.js';
import { actor } from './security.js';
import { cotaStarted, parseFields, queueFields, stageSchema, type Stage } from './work-queue-fields.js';
import { activityChanges } from './activity-changes.js';
import { calculateCotaStatus, cotaMilestones } from './cota-status.js';
import { refreshSisStatus, sisMilestones, sisReleaseFields, validateSisReleaseLinks } from './sis-status.js';

export const workQueue = Router();
const plantLinks = { select: { targetId: true, target: { select: { id: true, name: true } } }, orderBy: { targetId: 'asc' } } as const;
const componentRequirements = { select: { study: { select: { plants: {
  select: { target: { select: { id: true, name: true, ratedMwacCapacityAsPerDoeFile: true } } },
} } } } } as const;
const assignment = { engineer: { select: { name: true } }, plants: plantLinks } as const;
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
    case 'studies': {
      const plantId = id.optional().parse(req.query.plantId);
      return res.json((await db.study.findMany({
        ...args, where: plantId ? { plants: { some: { targetId: plantId } } } : undefined,
        select: { id: true, sisCode: true, legacyId: true },
      })).map(row => ({ id: row.id, label: fallback(row.sisCode, row.legacyId) })));
    }
    case 'providers': return res.json((await db.provider.findMany({ ...args, select: { id: true, qspName: true, legacyId: true } })).map(row => ({ id: row.id, label: fallback(row.qspName, row.legacyId) })));
    case 'categories': return res.json((await db.connectionCategory.findMany({
      ...args,
      orderBy: [{ legacyId: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      select: { id: true, categories: true, legacyId: true },
    })).map(row => ({ id: row.id, label: fallback(row.categories, row.legacyId) })));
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
    case 'cota': {
      // Keep direct OTCA links available after the record moves to the COTA list.
      const stageFilter = stage === 'cota' ? cotaStarted : record ? {} : { cotaStartDate: null };
      return res.json(await db.otca.findMany({
        ...args, where: { ...args.where, ...stageFilter }, include: assignment,
      }));
    }
    case 'sis-fs': return res.json(await db.study.findMany({ ...args,
      include: { ...assignment, category: { select: { categories: true } }, connectionRequirementByStudy: {
        orderBy: { id: 'asc' }, include: { component: { select: { name: true, etc: true, project: { select: { id: true, name: true } } } } },
      } } }));
    case 'memos': return res.json(await db.memo.findMany({ ...args,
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
    case 'connection': return res.json(await db.connectionRequirement.findMany({
      ...args, include: {
        study: { select: { sisCode: true, plants: plantLinks } },
        component: { select: { name: true, etc: true, project: { select: { id: true, name: true } } } },
      },
    }));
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

async function save(stage: Stage, raw: unknown, actorId: string, recordId?: string, existingTx?: Database) {
  const parsed = parseFields(stage, raw, !recordId);
  if (!Object.keys(parsed).length) return fail(400, 'Provide at least one changed field');
  const { plantIds, typeIds, typeNames, otcaId, letterId, ...data } = parsed;
  const changesAny = (...fields: string[]) => !recordId || fields.some(field => field in data);
  if (stage === 'memos' && ((plantIds as string[] | undefined)?.length === 0 ||
    (typeIds as string[] | undefined)?.length === 0 || (!recordId && !typeIds && !typeNames))) {
    return fail(400, 'A memo requires a plant and request type');
  }
  const select = { id: true } as const;
  const write = async (tx: Database) => {
    if (stage === 'cota' && !recordId &&
        !await tx.otca.findFirst({ where: { id: otcaId as string, NOT: cotaStarted }, select })) {
      return fail(409, 'This OTCA record already has a COTA stage or no longer exists');
    }
    const previousId = recordId ?? (stage === 'cota' ? otcaId as string : undefined);
    const before = previousId && isActivity(stage)
      ? await activitySnapshot(tx, stage, previousId)
      : null;
    const previousRequirement = stage === 'connection' && recordId && 'studyId' in data
      ? await tx.connectionRequirement.findUnique({ where: { id: recordId }, select: { studyId: true } })
      : null;
    let row: { id: string };
    if (stage === 'pass' || stage === 'cota') {
      const fields = data as Prisma.OtcaUncheckedCreateInput;
      if (stage === 'cota' && !recordId) {
        row = await tx.otca.update({ where: { id: otcaId as string }, data: fields, select });
      } else if (recordId) row = await tx.otca.update({ where: { id: recordId, ...(stage === 'cota' ? { AND: [cotaStarted] } : {}) }, data: fields, select });
      else row = await tx.otca.create({ data: { ...fields, status: fields.status || 'Ongoing Ticket' }, select });
    } else if (stage === 'sis-fs') {
      const { status: _manualStatus, ...fields } = data as Prisma.StudyUncheckedCreateInput;
      row = recordId ? await tx.study.update({ where: { id: recordId }, data: fields, select })
        : await tx.study.create({ data: fields, select });
    } else if (stage === 'memos') {
      const fields = data as Prisma.MemoUncheckedCreateInput;
      if (recordId) row = await tx.memo.update({ where: { id: recordId }, data: fields, select });
      else {
        const letter = typeof letterId === 'string' ? await tx.memoLetter.findFirst({
          where: { id: letterId, status: 'APPROVED', memo: null },
          select: { id: true, title: true, author: { select: { personnelId: true } } },
        }) : null;
        if (letterId && !letter) return fail(409, 'Choose an approved letter that has not been used');
        row = await tx.memo.create({ data: {
          ...fields, letterId: letter?.id, title: fields.title || letter?.title, status: fields.status || 'Queued',
          engineerId: fields.engineerId ?? letter?.author.personnelId,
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
    if (stage === 'sis-fs' && changesAny(...sisReleaseFields)) await validateSisReleaseLinks(tx, row.id);
    if (stage === 'memos') {
      let selectedTypes = typeIds as string[] | undefined;
      if (typeNames) {
        selectedTypes = [];
        const names = new Map((typeNames as string[]).map(name => [name.toLowerCase(), name]));
        for (const name of names.values()) {
          const existing = await tx.memoType.findFirst({
            where: { memoType: { equals: name, mode: 'insensitive' } },
            orderBy: { id: 'asc' }, select,
          });
          const type = existing ?? await tx.memoType.create({ data: { memoType: name }, select });
          selectedTypes.push(type.id);
        }
      }
      await syncMemoTypes(tx, row.id, selectedTypes);
    }
    if (stage === 'cota') {
      const cota = await tx.otca.findUniqueOrThrow({ where: { id: row.id }, include: { plants: { select: { targetId: true } } } });
      if (cota.cotaDashUploadingDate && !cota.cotaDashLink?.trim()) {
        return fail(400, 'Enter the COTA DASH link when a DASH upload date is set.');
      }
      if (cota.cotaReleasedDateToRra && !cota.cotaDocumentLink?.trim()) {
        return fail(400, 'Enter the COTA document link when a release-to-RRA date is set.');
      }
      const proceeds = cota.proceedToSisStage?.trim().toLowerCase();
      const status = calculateCotaStatus(cota);
      if (changesAny(...cotaMilestones) && status !== cota.cotaStatus) {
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
      if (cota.studyId && 'proceedToSisStage' in data) await refreshSisStatus(tx, cota.studyId);
    } else if (stage === 'connection' || (stage === 'sis-fs' &&
      changesAny(...sisMilestones, 'status'))) {
      const studyId = stage === 'sis-fs' ? row.id
        : (await tx.connectionRequirement.findUniqueOrThrow({ where: { id: row.id }, select: { studyId: true } })).studyId;
      if (studyId) {
        const study = stage === 'sis-fs' && data.categoryId === undefined && changesAny('actualStartDateOfSisEngineer')
          ? await tx.study.findUniqueOrThrow({ where: { id: studyId }, select: { categoryId: true, actualStartDateOfSisEngineer: true } })
          : null;
        if (study && !study.categoryId && study.actualStartDateOfSisEngineer) {
          const category = await tx.connectionCategory.findFirst({
            where: { categories: { equals: 'No assessment yet', mode: 'insensitive' } },
            orderBy: { id: 'asc' }, select: { id: true },
          });
          if (category) await tx.study.update({ where: { id: studyId }, data: { categoryId: category.id } });
        }
        await refreshSisStatus(tx, studyId);
      }
      if (previousRequirement?.studyId && previousRequirement.studyId !== studyId)
        await refreshSisStatus(tx, previousRequirement.studyId);
    } else if (stage === 'memos' && data.status === undefined &&
      changesAny('dateAssigned', 'dateStartedByEngineer', 'dateSubmissionForReview', 'dateUploadedToDash', 'dateForwardedToRra', 'dashLink', 'memoCopyLink')) {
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
      const fields = queueFields(stage, false);
      if (stage === 'cota') fields.push({ key: 'cotaStatus', label: 'COTA status', kind: 'choice' });
      const changes = activityChanges(before, after, fields);
      if (!recordId || changes.length) await tx.activityEvent.create({
        data: { ...reference, actorId, kind: recordId ? 'ASSIGNMENT_UPDATED' : stage === 'cota' ? 'COTA_STAGE_ADDED' : 'ASSIGNMENT_ADDED', occurredAt: new Date(), changes },
      });
    }
    await audit(tx, recordId ? 'WORK_QUEUE_UPDATED' : 'WORK_QUEUE_ADDED', actorId, row.id,
      JSON.parse(JSON.stringify({ stage, fields: Object.keys(parsed), changes: parsed })));
    return row;
  };
  return existingTx ? write(existingTx) : transaction(write);
}

workQueue.post('/work-queue/:stage', async (req, res) => {
  const stage = stageSchema.parse(req.params.stage);
  const actorId = actor(req).id;
  if (stage === 'connection' && Array.isArray(req.body)) {
    const requirements = z.array(z.unknown()).min(1).max(50).parse(req.body);
    const rows = await transaction(async tx => {
      const created = [];
      for (const requirement of requirements) {
        created.push(await save(stage, requirement, actorId, undefined, tx));
      }
      return created;
    });
    return res.status(201).json(rows);
  }
  res.status(201).json(await save(stage, req.body, actorId));
});

workQueue.patch('/work-queue/:stage/:id', async (req, res) => {
  const stage = stageSchema.parse(req.params.stage);
  res.json(await save(stage, req.body, actor(req).id, param(req)));
});
