import type { Prisma } from '@prisma/client';

export function activityChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  fields: { key: string; label: string; kind?: string }[],
): Prisma.InputJsonArray {
  return fields.flatMap(({ key, label, kind }) => {
    const previous = JSON.stringify(before?.[key] ?? null);
    const current = JSON.stringify(after[key] ?? null);
    if (previous === current) return [];
    return [{ field: key, label, kind: kind ?? null, previous: JSON.parse(previous), current: JSON.parse(current) }];
  });
}
