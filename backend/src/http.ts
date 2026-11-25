import type { Request } from 'express';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export const fail = (status: number, message: string): never => { throw new HttpError(status, message); };
export const id = z.string().uuid();
export const pagination = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export function page(req: Request) {
  const { page, limit } = pagination.parse(req.query);
  return { skip: (page - 1) * limit, take: limit };
}
export function param(req: Request, key = 'id') { return id.parse(req.params[key]); }
export const email = z.string().trim().toLowerCase().email().max(254);
export const password = z.string().min(12).max(256);
export const title = z.string().trim().min(1).max(255);

