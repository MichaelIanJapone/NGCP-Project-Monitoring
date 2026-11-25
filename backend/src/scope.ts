import type { Prisma } from '@prisma/client';
import type { Actor } from './security.js';

export function engineerScope(user: Actor): Prisma.UserWhereInput {
  switch (user.role) {
    case 'MANAGER': return { role: 'ENGINEER' };
    case 'ENGINEER': return { role: 'ENGINEER', id: user.id };
    case 'SENIOR_HEAD': return { role: 'ENGINEER', teamHistory: { some: { headId: user.id, endedAt: null } } };
  }
}

export function plantScope(user: Actor): Prisma.PlantWhereInput {
  if (user.role === 'MANAGER') return {};
  return { assignments: { some: { endedAt: null, engineer: engineerScope(user) } } };
}

