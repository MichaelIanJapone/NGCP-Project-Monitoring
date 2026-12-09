import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { audit, db, transaction, type Database } from './db.js';
import { fail, page, param } from './http.js';
import { actor, type Actor } from './security.js';
import { engineerScope } from './scope.js';
import { activityChanges } from './activity-changes.js';
import { stageFields } from './work-queue-fields.js';
import { calculateCotaStatus, cotaMilestones } from './cota-status.js';
import { refreshSisStatus, sisMilestones, sisReleaseFields, validateSisReleaseLinks } from './sis-status.js';

export const activityRecords = Router();
const kinds = ['otca', 'sis-fs', 'memos'] as const;
type Kind = typeof kinds[number];
const routes = { otca: 'otcaId', 'sis-fs': 'studyId', memos: 'memoId' } as const;
const calendar = z.string().date().transform(value => new Date(value));
const status = z.string().trim().min(1).max(255);
const otcaInput = z.object({
  activePassDeadline: calendar.optional(), cotaStartDate: calendar.optional(),
  cotaSubmissionDateForReview: calendar.optional(), cotaDashUploadingDate: calendar.optional(),
  cotaReleasedDateToRra: calendar.optional(), status: status.optional(),
}).strict();
const studyInput = z.object({
  targetStartDateInOos: calendar.optional(), actualStartDateOfSisEngineer: calendar.optional(),
  finalSubmissionDateOfQsp: calendar.optional(), sisSubmissionDateForReview: calendar.optional(),
  sisDashUploadingDate: calendar.optional(), sisReleasedDateToRra: calendar.optional(),
  status: status.optional(), fsStatus: status.optional(),
}).strict();
const memoInput = z.object({
  dateStartedByEngineer: calendar.optional(), dateSubmissionForReview: calendar.optional(),
  dateUploadedToDash: calendar.optional(), dateForwardedToRra: calendar.optional(),
  status: status.optional(),
}).strict();

async function requireActivity(tx: Database, kind: Kind, identifier: string, user: Actor, mode: 'read' | 'write' = 'write') {
  const shared = mode === 'read';
  const personnel = user.role === 'MANAGER' || shared ? {} : { engineer: { user: engineerScope(user) } };
  const scope: Prisma.MemoWhereInput = user.role === 'MANAGER' || shared ? {} : {
    OR: [personnel, { letter: { author: engineerScope(user) } }],
  };
  const where = { id: identifier };
  const select = { id: true } as const;
  const record = kind === 'otca' ? await tx.otca.findFirst({ where: { ...where, ...personnel }, select })
    : kind === 'sis-fs' ? await tx.study.findFirst({ where: { ...where, ...personnel }, select })
    : await tx.memo.findFirst({ where: { ...where, ...scope }, select });
  if (!record) fail(404, 'Activity not found');
}

for (const kind of kinds) {
  const route = '/' + kind + '/:id';
  activityRecords.patch(route, async (req, res) => {
    const user = actor(req);
    const identifier = param(req);
    const input = (kind === 'otca' ? otcaInput : kind === 'sis-fs' ? studyInput : memoInput).parse(req.body);
    const keys = Object.keys(input);
    if (!keys.length) fail(400, 'Specify at least one milestone or status');
    if (user.role === 'ENGINEER' && keys.some(key => key.toLowerCase().endsWith('status'))) fail(403, 'Status changes require a reviewer');
    if (user.role === 'ENGINEER' && keys.some(key => /dash|released|forwarded/i.test(key))) fail(403, 'Release milestones require a reviewer');
    await transaction(async tx => {
      await requireActivity(tx, kind, identifier, user);
      const where = { id: identifier };
      const before = kind === 'otca' ? await tx.otca.findUniqueOrThrow({ where })
        : kind === 'sis-fs' ? await tx.study.findUniqueOrThrow({ where }) : await tx.memo.findUniqueOrThrow({ where });
      let current: Record<string, unknown> = input;
      if (kind === 'otca') {
        const updated = await tx.otca.update({ where, data: otcaInput.parse(req.body) });
        if (cotaMilestones.some(key => key in input)) {
          const cotaStatus = calculateCotaStatus(updated);
          if (cotaStatus !== updated.cotaStatus) {
            await tx.otca.update({ where, data: { cotaStatus } });
            current = { ...input, cotaStatus };
          }
        }
      }
      else if (kind === 'sis-fs') {
        const { status: manualStatus, ...milestones } = studyInput.parse(req.body);
        if (Object.keys(milestones).length) await tx.study.update({ where, data: milestones });
        if (sisReleaseFields.some(key => key in milestones)) await validateSisReleaseLinks(tx, identifier);
        current = manualStatus !== undefined || sisMilestones.some(key => key in milestones)
          ? { ...milestones, status: await refreshSisStatus(tx, identifier) }
          : milestones;
      }
      else await tx.memo.update({ where, data: memoInput.parse(req.body) });
      const previous = Object.fromEntries(Object.keys(current).map(key => [key, (before as Record<string, unknown>)[key]]));
      const fields = (kind === 'otca' ? [...stageFields.pass, ...stageFields.cota,
        { key: 'cotaStatus', label: 'COTA status', kind: 'choice' } as const] : stageFields[kind])
        .filter(field => field.key in current);
      const changes = activityChanges(previous, current, fields);
      if (changes.length) await tx.activityEvent.create({
        data: { [routes[kind]]: identifier, actorId: user.id, kind: 'MILESTONE_UPDATED', occurredAt: new Date(), changes },
      });
      await audit(tx, 'ACTIVITY_UPDATED', user.id, identifier, JSON.parse(JSON.stringify({ kind, previous, changes: current })) as Prisma.InputJsonValue);
    });
    res.status(204).end();
  });

  activityRecords.get(route + '/events', async (req, res) => {
    const identifier = param(req);
    const user = actor(req);
    const result = await transaction(async tx => {
      await requireActivity(tx, kind, identifier, user, 'read');
      return tx.activityEvent.findMany({ where: { [routes[kind]]: identifier }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], ...page(req) });
    });
    res.json(result);
  });

  if (kind !== 'memos') activityRecords.post(route + '/events', async (req, res) => {
    const identifier = param(req);
    const user = actor(req);
    const input = z.object({
      kind: z.enum(['STOP', 'RESUME', 'SUBMIT', 'APPROVE', 'RETURN']),
      occurredAt: z.string().datetime().transform(value => new Date(value)),
      comment: z.string().trim().min(1).max(5000).optional(),
    }).strict().parse(req.body);
    const isReview = input.kind === 'APPROVE' || input.kind === 'RETURN';
    const isPause = input.kind === 'STOP' || input.kind === 'RESUME';
    if (isReview && user.role === 'ENGINEER') fail(403, 'A reviewer must decide submissions');
    if (input.kind === 'RETURN' && !input.comment) fail(400, 'A return requires a comment');
    if (input.kind === 'SUBMIT' && user.role !== 'ENGINEER') fail(403, 'The assigned engineer must submit the activity');
    const event = await transaction(async tx => {
      await requireActivity(tx, kind, identifier, user);
      const parent = { [routes[kind]]: identifier };
      if (isPause) {
        const prior = await tx.activityEvent.findFirst({
          where: { ...parent, kind: { in: ['STOP', 'RESUME'] } }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        });
        if (prior && input.occurredAt <= prior.occurredAt) fail(409, 'Event must follow the previous stop or resume');
        if ((prior?.kind === 'STOP') !== (input.kind === 'RESUME')) fail(409, 'Invalid stop or resume transition');
      }
      if (!isPause) {
        const previous = await tx.activityEvent.findFirst({
          where: { ...parent, kind: { in: ['SUBMIT', 'APPROVE', 'RETURN'] } },
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        });
        if (previous && input.occurredAt <= previous.occurredAt) fail(409, 'Event must follow the previous review event');
        if (isReview && (previous?.kind !== 'SUBMIT' || previous.actorId === user.id)) fail(409, 'A pending submission is required');
        if (!isReview && previous && previous.kind !== 'RETURN') fail(409, 'Only returned work can be resubmitted');
      }
      const { comment, ...event } = input;
      const row = await tx.activityEvent.create({ data: { ...parent, ...event, actorId: user.id } });
      await audit(tx, 'ACTIVITY_EVENT_RECORDED', user.id, identifier, { kind, event: input.kind, comment: comment ?? null });
      return row;
    });
    res.status(201).json(event);
  });
}
