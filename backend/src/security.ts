import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { Role } from '@prisma/client';
import { db } from './db.js';
import { fail } from './http.js';

export const production = process.env.NODE_ENV === 'production';
export const origin = new URL(process.env.APP_ORIGIN ?? 'http://localhost:5173').origin;
if (production && (!process.env.APP_ORIGIN || !origin.startsWith('https://'))) {
  throw new Error('Production requires an HTTPS APP_ORIGIN');
}
const sameSite = process.env.COOKIE_SAME_SITE ?? 'lax';
if (sameSite !== 'lax' && sameSite !== 'strict' && sameSite !== 'none') throw new Error('Invalid COOKIE_SAME_SITE');
if (sameSite === 'none' && !production) throw new Error('SameSite=None requires Secure cookies');
export const cookies = { httpOnly: true, secure: production, sameSite, path: '/' } as const;
export const sessionCookie = production ? '__Host-ngcp_session' : 'ngcp_session';
export const token = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const userSelect = { id: true, email: true, name: true, role: true, disabled: true, personnelId: true } as const;
export type Actor = { id: string; role: Role };
declare global {
  namespace Express {
    interface Request { actor?: Actor; sessionDigest?: string }
  }
}

export function csrf(req: Request, _res: Response, next: NextFunction) {
  if (/^(GET|HEAD|OPTIONS)$/.test(req.method)) return next();
  const source = req.get('Origin');
  if ((source && source !== origin) || req.get('X-NGCP-CSRF') !== '1') fail(403, 'Invalid request origin or CSRF header');
  next();
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const raw = req.cookies[sessionCookie];
  if (typeof raw !== 'string' || !/^[\w-]{43}$/.test(raw)) return fail(401, 'Authentication required');
  const key = digest(raw);
  const session = await db.session.findUnique({ where: { digest: key }, include: { user: true } });
  if (!session || session.expiresAt <= new Date() || session.user.disabled ||
      (session.user.lockedUntil && session.user.lockedUntil > new Date())) return fail(401, 'Authentication required');
  req.actor = { id: session.userId, role: session.user.role };
  req.sessionDigest = key;
  next();
}

export const actor = (req: Request): Actor => req.actor ?? fail(401, 'Authentication required');
export const roles = (...allowed: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!allowed.includes(actor(req).role)) fail(403, 'Forbidden');
  next();
};

