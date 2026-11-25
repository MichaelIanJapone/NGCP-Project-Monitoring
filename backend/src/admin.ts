import { Router } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { hashPassword } from './auth.js';
import { audit, db, transaction } from './db.js';
import { email, fail, id, page, param, password, title } from './http.js';
import { actor, roles, userSelect } from './security.js';
import { engineerScope } from './scope.js';

export const admin = Router();
const manager = roles('MANAGER');
const head = roles('MANAGER', 'SENIOR_HEAD');
const engineerInput = z.object({ engineerId: id }).strict();

admin.get('/users', head, async (req, res) => {
  const user = actor(req);
  res.json(await db.user.findMany({
    where: user.role === 'MANAGER' ? {} : engineerScope(user),
    select: userSelect, orderBy: { id: 'asc' }, ...page(req),
  }));
});

admin.post('/users', manager, async (req, res) => {
  const input = z.object({ email, name: title, password, role: z.nativeEnum(Role), personnelId: id.optional() }).strict().parse(req.body);
  const { password: secret, ...profile } = input;
  const passwordHash = await hashPassword(secret);
  const user = await transaction(async tx => {
    const result = await tx.user.create({ data: { ...profile, passwordHash }, select: userSelect });
    await audit(tx, 'USER_CREATED', actor(req).id, result.id, { role: result.role });
    return result;
  });
  res.status(201).json(user);
});

admin.patch('/users/:id', manager, async (req, res) => {
  const target = param(req);
  const input = z.object({ disabled: z.boolean().optional(), lockedUntil: z.string().datetime().nullable().optional() }).strict()
    .refine(value => Object.keys(value).length > 0).parse(req.body);
  if (target === actor(req).id) fail(400, 'Use another Manager account to change these controls');
  const result = await transaction(async tx => {
    const user = await tx.user.update({ where: { id: target }, data: input, select: userSelect });
    if (input.disabled || input.lockedUntil) await tx.session.deleteMany({ where: { userId: target } });
    await audit(tx, 'USER_ACCESS_UPDATED', actor(req).id, target, input);
    return user;
  });
  res.json(result);
});

admin.get('/teams', head, async (req, res) => {
  const user = actor(req);
  res.json(await db.user.findMany({
    where: { role: 'SENIOR_HEAD', ...(user.role === 'SENIOR_HEAD' ? { id: user.id } : {}) },
    select: { ...userSelect, _count: { select: { supervised: { where: { endedAt: null } } } } },
    orderBy: { id: 'asc' }, ...page(req),
  }));
});

admin.post('/teams/:id/engineers', manager, async (req, res) => {
  const headId = param(req);
  const { engineerId } = engineerInput.parse(req.body);
  const membership = await transaction(async tx => {
    const supervisor = await tx.user.findFirst({ where: { id: headId, role: 'SENIOR_HEAD', disabled: false } });
    const engineer = await tx.user.findFirst({ where: { id: engineerId, role: 'ENGINEER', disabled: false } });
    if (!supervisor || !engineer) fail(404, 'Senior Head or Engineer not found');
    const previous = await tx.teamMembership.findFirst({ where: { engineerId, endedAt: null } });
    if (previous?.headId === headId) return previous;
    const now = new Date();
    if (previous) await tx.teamMembership.update({ where: { id: previous.id }, data: { endedAt: now } });
    const row = await tx.teamMembership.create({ data: { headId, engineerId, startedAt: now } });
    await audit(tx, 'TEAM_ASSIGNMENT_UPDATED', actor(req).id, row.id, { engineerId, headId, previousHeadId: previous?.headId ?? null });
    return row;
  });
  res.status(201).json(membership);
});

admin.get('/assignments', async (req, res) => {
  res.json(await db.assignment.findMany({
    where: { engineer: engineerScope(actor(req)) },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], ...page(req),
  }));
});

admin.post('/plants/:id/assignments', manager, async (req, res) => {
  const plantId = param(req);
  const { engineerId } = engineerInput.parse(req.body);
  const row = await transaction(async tx => {
    if (!await tx.user.findFirst({ where: { id: engineerId, role: 'ENGINEER', disabled: false } })) fail(404, 'Engineer not found');
    const existing = await tx.assignment.findFirst({ where: { plantId, engineerId, endedAt: null } });
    if (existing) return existing;
    const result = await tx.assignment.create({ data: { plantId, engineerId } });
    await audit(tx, 'PLANT_ASSIGNED', actor(req).id, result.id, { plantId, engineerId });
    return result;
  });
  res.status(201).json(row);
});

admin.delete('/assignments/:id', manager, async (req, res) => {
  const target = param(req);
  await transaction(async tx => {
    const ended = await tx.assignment.updateMany({ where: { id: target, endedAt: null }, data: { endedAt: new Date() } });
    if (!ended.count) fail(404, 'Active assignment not found');
    await audit(tx, 'PLANT_ASSIGNMENT_ENDED', actor(req).id, target);
  });
  res.status(204).end();
});

admin.get('/audit', manager, async (req, res) => {
  res.json(await db.audit.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...page(req) }));
});

