import 'dotenv/config';
import { PrismaClient, type Prisma } from '@prisma/client';

import { PrismaPg } from '@prisma/adapter-pg';

export const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
export type Database = Prisma.TransactionClient;

export async function transaction<T>(run: (tx: Database) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(run, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (attempt >= 2 || (error as { code?: string }).code !== 'P2034') throw error;
    }
  }
}

export function audit(tx: Database, event: string, actorId?: string, targetId?: string, details?: Prisma.InputJsonValue) {
  return tx.audit.create({ data: { event, actorId, targetId, details } });
}

