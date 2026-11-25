import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { audit, db, type Database } from '../src/db.js';
import { mapping } from './access-mapping.js';

const inputFile = process.argv[2];
if (!inputFile) throw new Error('Pass the path to the Access JSON export');
const input = z.object({
  source: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
}).parse(JSON.parse((await readFile(inputFile, 'utf8')).replace(/^\uFEFF/, '')));
const legacyId = z.number().int();
type Loader = {
  count(args: { where: { legacyId: { not: null } } }): Promise<number>;
  create(args: { data: Record<string, unknown>; select: { id: true } }): Promise<{ id: string }>;
};
const checkFields = (table: string, row: Record<string, unknown>, expected: string[]) => {
  if (expected.some(key => !Object.hasOwn(row, key)) || Object.keys(row).length !== expected.length) {
    throw new Error(`Unexpected fields in ${table}. Use the authoritative Access schema.`);
  }
};
function loader(tx: Database, key: string) {
  return (tx as unknown as Record<string, Loader>)[key];
}
function scalar(value: unknown, type: number) {
  if (type === 109) return z.array(z.string()).parse(value);
  if (value === null) return null;
  if (type === 4) return legacyId.parse(value);
  if (type === 8) return new Date(z.string().datetime().parse(value));
  if (type === 20) return z.string().regex(/^[+-]?\d+(\.\d+)?$/).parse(value);
  return z.string().parse(value);
}

try {
  const counts = await db.$transaction(async tx => {
    checkFields('table catalog', input.tables, Object.values(mapping).map(entry => entry.table));
    const ids = new Map<string, Map<number, string>>();
    const inserted: Record<string, number> = {};
    for (const [key, entry] of Object.entries(mapping)) {
      const model = loader(tx, key);
      if (await model.count({ where: { legacyId: { not: null } } })) throw new Error('Legacy records already exist. Use a fresh import target.');
      const current = new Map<number, string>();
      ids.set(key, current);
      for (const row of input.tables[entry.table]) {
        checkFields(entry.table, row, ['ID', ...Object.keys(entry.fields)]);
        const id = legacyId.parse(row.ID);
        const data: Record<string, unknown> = { legacyId: id };
        for (const [access, field] of Object.entries(entry.fields)) {
          const value = row[access];
          if ('type' in field) {
            data[field.name] = scalar(value, field.type);
            continue;
          }
          const resolve = (target: number) => {
            const id = ids.get(field.parent)?.get(target);
            if (!id) throw new Error(`Unresolved reference in ${entry.table} / ${access}`);
            return id;
          };
          if (field.many) {
            const references = [...new Set(z.array(legacyId).parse(value))];
            if (references.length) data[field.name] = { createMany: { data: references.map(target => ({ targetId: resolve(target) })) } };
          } else if (value !== null) data[field.name + 'Id'] = resolve(legacyId.parse(value));
        }
        const created = await model.create({ data, select: { id: true } });
        current.set(id, created.id);
      }
      inserted[entry.table] = current.size;
    }
    await audit(tx, 'ACCESS_IMPORTED', undefined, undefined, { source: input.source, sha256: input.sha256, counts: inserted });
    return inserted;
  }, { isolationLevel: 'Serializable', timeout: 120000 });
  console.info(JSON.stringify(counts, null, 2));
} finally {
  await db.$disconnect();
}

