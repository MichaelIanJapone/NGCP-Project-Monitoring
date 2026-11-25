import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { db } from './db.js';
import { fail, id, page, param } from './http.js';
import { actor } from './security.js';
import { engineerScope } from './scope.js';

import { getReadiness, listReadiness } from './readiness-repository.js';
import { scopedSummary, timeline } from './readiness-service.js';

const filters = z.object({ typeId: id.optional(), locationId: id.optional() });
function dashboardWhere(req: Parameters<typeof actor>[0]): Prisma.PlantWhereInput {
  const { typeId, locationId } = filters.parse(req.query);
  return { typeId, locations: locationId ? { some: { targetId: locationId } } : undefined };
}

export const dashboard = Router();
dashboard.get('/summary', async (req, res) => {
  const counts = await scopedSummary(dashboardWhere(req));
  res.json(counts);
});

dashboard.get('/readiness-timeline', async (req, res) => {
  const rows = await listReadiness(dashboardWhere(req), page(req));
  res.json(rows.flatMap(timeline));
});

dashboard.get('/filters', async (req, res) => {
  const [types, locations] = await Promise.all([
    db.plantType.findMany({ where: { plantByType: { some: {} } }, orderBy: { id: 'asc' }, ...page(req) }),
    db.location.findMany({ where: { plantByLocations: { some: {} } }, orderBy: { id: 'asc' }, ...page(req) }),
  ]);
  res.json({ types, locations });
});

dashboard.get('/plant/:id', async (req, res) => {
  const plant = await getReadiness({ id: param(req) });
  if (!plant) return fail(404, 'Plant not found');
  res.json(timeline(plant));
});

dashboard.get('/engineer-summary', async (req, res) => {
  const users = await db.user.findMany({
    where: engineerScope(actor(req)), orderBy: { id: 'asc' }, ...page(req),
    select: { id: true, name: true, _count: { select: { engineerAssignments: { where: { endedAt: null } } } } },
  });
  res.json(users.map(({ id, name, _count }) => ({ id, name, activeAssignments: _count.engineerAssignments })));
});

dashboard.get('/team-summary', async (req, res) => {
  const user = actor(req);
  const engineer = user.role === 'ENGINEER';
  const visibleMemberships = { endedAt: null, ...(engineer ? { engineerId: user.id } : {}) };
  const teams = await db.user.findMany({
    where: { role: 'SENIOR_HEAD', id: user.role === 'SENIOR_HEAD' ? user.id : undefined, supervised: engineer ? { some: visibleMemberships } : undefined },
    select: { id: true, name: true, _count: { select: { supervised: { where: visibleMemberships } } } },
    orderBy: { id: 'asc' }, ...page(req),
  });
  res.json(teams.map(({ id, name, _count }) => ({ id, name, activeEngineers: _count.supervised })));
});

