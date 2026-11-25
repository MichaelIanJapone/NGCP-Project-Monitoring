import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { audit, db, transaction } from './db.js';
import { fail, id, page, param, title } from './http.js';
import { actor, roles, type Actor } from './security.js';
import { engineerScope, plantScope } from './scope.js';

export const memos = Router();
const engineer = roles('ENGINEER');
const reviewer = roles('MANAGER', 'SENIOR_HEAD');
const letterInput = z.object({ title, body: z.string().trim().min(1).max(20000) }).strict();

function letterScope(user: Actor): Prisma.MemoLetterWhereInput {
  if (user.role === 'MANAGER') return {};
  return { author: engineerScope(user) };
}

memos.get('/memo-types', async (req, res) => {
  res.json(await db.memoType.findMany({ orderBy: { id: 'asc' }, ...page(req) }));
});

memos.get('/memos', async (req, res) => {
  const user = actor(req);
  const where: Prisma.MemoWhereInput = user.role === 'MANAGER' ? {} : {
    OR: [{ letter: letterScope(user) }, { engineer: { user: engineerScope(user) } }],
  };
  res.json(await db.memo.findMany({
    where, orderBy: { id: 'asc' }, ...page(req),
    select: { id: true, legacyId: true, title: true, status: true, letterId: true, engineerId: true,
      dateAssigned: true, dateStartedByEngineer: true, dateSubmissionForReview: true, dateUploadedToDash: true,
      dateForwardedToRra: true, memoCounter: true, remarks: true,
      engineer: { select: { name: true } },
      plants: { where: { target: plantScope(user) }, select: { target: { select: { id: true, name: true } } } },
    },
  }));
});

memos.get('/plants/:id/memos', async (req, res) => {
  const plantId = param(req);
  if (!await db.plant.findUnique({ where: { id: plantId }, select: { id: true } })) return fail(404, 'Plant not found');
  res.json(await db.memo.findMany({
    where: { plants: { some: { targetId: plantId } } },
    select: { id: true, title: true, status: true, dateAssigned: true },
    orderBy: { id: 'asc' }, ...page(req),
  }));
});


memos.get('/memo-letters', async (req, res) => {
  res.json(await db.memoLetter.findMany({ where: letterScope(actor(req)), orderBy: { id: 'asc' }, ...page(req) }));
});

memos.get('/memo-letters/:id/reviews', async (req, res) => {
  const letterId = param(req);
  if (!await db.memoLetter.findFirst({ where: { id: letterId, ...letterScope(actor(req)) } })) fail(404, 'Letter not found');
  res.json(await db.letterReview.findMany({
    where: { letterId, letter: letterScope(actor(req)) }, orderBy: { letterVersion: 'desc' }, ...page(req),
  }));
});

memos.post('/memo-letters', engineer, async (req, res) => {
  const user = actor(req);
  const input = letterInput.parse(req.body);
  const result = await transaction(async tx => {
    const row = await tx.memoLetter.create({ data: { ...input, authorId: user.id } });
    await audit(tx, 'MEMO_LETTER_CREATED', user.id, row.id);
    return row;
  });
  res.status(201).json(result);
});

memos.patch('/memo-letters/:id', engineer, async (req, res) => {
  const user = actor(req);
  const letterId = param(req);
  const input = letterInput.parse(req.body);
  const result = await transaction(async tx => {
    const row = await tx.memoLetter.update({
      where: { id: letterId, authorId: user.id, status: { in: ['DRAFT', 'RETURNED'] } }, data: input,
    });
    await audit(tx, 'MEMO_LETTER_REVISED', user.id, letterId);
    return row;
  });
  res.json(result);
});

memos.post('/memo-letters/:id/submit', engineer, async (req, res) => {
  const user = actor(req);
  const letterId = param(req);
  const result = await transaction(async tx => {
    const row = await tx.memoLetter.update({
      where: { id: letterId, authorId: user.id, status: { in: ['DRAFT', 'RETURNED'] } },
      data: { status: 'SUBMITTED', version: { increment: 1 } },
    });
    await audit(tx, 'MEMO_LETTER_SUBMITTED', user.id, letterId, { version: row.version });
    return row;
  });
  res.json(result);
});

memos.post('/memo-letters/:id/reviews', reviewer, async (req, res) => {
  const user = actor(req);
  const letterId = param(req);
  const input = z.object({ decision: z.enum(['RETURNED', 'APPROVED']), comment: z.string().trim().min(1).max(5000).optional() })
    .strict().refine(value => value.decision !== 'RETURNED' || Boolean(value.comment)).parse(req.body);
  const result = await transaction(async tx => {
    const letter = await tx.memoLetter.findFirst({ where: { id: letterId, ...letterScope(user) } });
    if (!letter) return fail(404, 'Letter not found');
    if (letter.authorId === user.id || letter.status !== 'SUBMITTED') return fail(409, 'Letter is ineligible for review');
    await tx.memoLetter.update({ where: { id: letter.id, status: 'SUBMITTED', version: letter.version }, data: { status: input.decision } });
    const row = await tx.letterReview.create({ data: {
      ...input, letterId, reviewerId: user.id, letterVersion: letter.version, letterTitle: letter.title, letterBody: letter.body,
    } });
    await audit(tx, 'MEMO_LETTER_REVIEWED', user.id, letterId, { reviewId: row.id, decision: row.decision });
    return row;
  });
  res.status(201).json(result);
});

memos.post('/memos', engineer, async (req, res) => {
  const user = actor(req);
  const input = z.object({ letterId: id, plantIds: z.array(id).min(1).max(30), typeIds: z.array(id).min(1).max(10) }).strict().parse(req.body);
  const result = await transaction(async tx => {
    const letter = await tx.memoLetter.findFirst({ where: { id: input.letterId, authorId: user.id } });
    if (!letter) return fail(404, 'Letter not found');
    if (letter.status !== 'APPROVED') return fail(409, 'An approved letter is required');
    const plantIds = [...new Set(input.plantIds)];
    const typeIds = [...new Set(input.typeIds)];
    if (await tx.plant.count({ where: { id: { in: plantIds }, ...plantScope(user) } }) !== plantIds.length) fail(404, 'Plant not found');
    const profile = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { personnelId: true } });
    const row = await tx.memo.create({ data: {
      title: letter.title, status: 'Queued', letterId: letter.id, engineerId: profile.personnelId, dateAssigned: new Date(),
      plants: { createMany: { data: plantIds.map(targetId => ({ targetId })) } },
      types: { createMany: { data: typeIds.map(targetId => ({ targetId })) } },
    } });
    await audit(tx, 'MEMO_OPENED', user.id, row.id, { letterId: letter.id });
    return row;
  });
  res.status(201).json(result);
});

