import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import argon2 from 'argon2';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { audit, db, transaction } from './db.js';
import { email, fail, password } from './http.js';
import { actor, authenticate, cookies, digest, origin, sessionCookie, token, userSelect } from './security.js';

export const hashPassword = (value: string) => argon2.hash(value, { type: argon2.argon2id });
const dummyHash = hashPassword(token());
const sessionAge = 8 * 60 * 60 * 1000;
const resetAge = 30 * 60 * 1000;

export function authRouter(loginLimit = 10) {
  const router = Router();
  const throttle = (limit: number) => rateLimit({
    windowMs: 15 * 60 * 1000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => { res.status(429).json({ error: 'Too many authentication attempts' }); },
  });

  router.post('/login', throttle(loginLimit), async (req, res) => {
    const input = z.object({ email, password: z.string().min(1).max(256) }).strict().parse(req.body);
    const user = await db.user.findUnique({ where: { email: input.email } });
    const valid = await argon2.verify(user?.passwordHash ?? await dummyHash, input.password);
    if (!user || !valid || user.disabled || (user.lockedUntil && user.lockedUntil > new Date())) {
      await audit(db, 'LOGIN_DENIED', user?.id);
      return fail(401, 'Invalid credentials');
    }
    const raw = token();
    const profile = await transaction(async tx => {
      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      if (current.passwordHash !== user.passwordHash || current.disabled ||
          (current.lockedUntil && current.lockedUntil > new Date())) fail(401, 'Invalid credentials');
      const prior = req.cookies[sessionCookie];
      if (typeof prior === 'string') await tx.session.deleteMany({ where: { digest: digest(prior) } });
      await tx.session.create({ data: { digest: digest(raw), userId: user.id, expiresAt: new Date(Date.now() + sessionAge) } });
      await audit(tx, 'LOGIN', user.id);
      return tx.user.findUniqueOrThrow({ where: { id: user.id }, select: userSelect });
    });
    res.cookie(sessionCookie, raw, { ...cookies, maxAge: sessionAge }).json(profile);
  });

  router.post('/logout', authenticate, async (req, res) => {
    await transaction(async tx => {
      await tx.session.deleteMany({ where: { digest: req.sessionDigest! } });
      await audit(tx, 'LOGOUT', actor(req).id);
    });
    res.clearCookie(sessionCookie, cookies).status(204).end();
  });

  router.get('/me', authenticate, async (req, res) => {
    res.json(await db.user.findUniqueOrThrow({ where: { id: actor(req).id }, select: userSelect }));
  });

  router.post('/forgot-password', throttle(5), async (req, res) => {
    const input = z.object({ email }).strict().parse(req.body);
    const user = await db.user.findUnique({ where: { email: input.email } });
    if (user && !user.disabled && process.env.SMTP_URL && process.env.RESET_MAIL_FROM) {
      const raw = token();
      await transaction(async tx => {
        await tx.passwordReset.deleteMany({ where: { userId: user.id } });
        await tx.passwordReset.create({ data: { digest: digest(raw), userId: user.id, expiresAt: new Date(Date.now() + resetAge) } });
        await audit(tx, 'PASSWORD_RESET_REQUESTED', user.id);
      });
      const link = new URL('/reset-password', origin);
      link.hash = new URLSearchParams({ token: raw }).toString();
      const smtp = new URL(process.env.SMTP_URL);
      const secure = smtp.protocol === 'smtps:';
      void nodemailer.createTransport({
        host: smtp.hostname, port: Number(smtp.port || (secure ? 465 : 587)), secure, requireTLS: !secure,
        auth: smtp.username ? { user: decodeURIComponent(smtp.username), pass: decodeURIComponent(smtp.password) } : undefined,
        connectionTimeout: 10000, socketTimeout: 15000,
      })
        .sendMail({ from: process.env.RESET_MAIL_FROM, to: user.email, subject: 'NGCP password reset', text: link.href })
        .catch(() => console.error('Password reset email delivery failed'));
    }
    res.status(202).json({ message: 'If the account is eligible, reset instructions will be sent.' });
  });

  router.post('/reset-password', throttle(10), async (req, res) => {
    const input = z.object({ token: z.string().regex(/^[\w-]{43}$/), password }).strict().parse(req.body);
    const key = digest(input.token);
    const reset = await db.passwordReset.findUnique({ where: { digest: key }, include: { user: true } });
    if (!reset || reset.consumedAt || reset.expiresAt <= new Date() || reset.user.disabled) return fail(400, 'Invalid or expired token');
    const passwordHash = await hashPassword(input.password);
    await transaction(async tx => {
      const now = new Date();
      const used = await tx.passwordReset.updateMany({
        where: { digest: key, expiresAt: { gt: now }, consumedAt: null, user: { disabled: false } },
        data: { consumedAt: now },
      });
      if (!used.count) fail(400, 'Invalid or expired token');
      await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } });
      await tx.session.deleteMany({ where: { userId: reset.userId } });
      await audit(tx, 'PASSWORD_RESET', reset.userId);
    });
    res.clearCookie(sessionCookie, cookies).status(204).end();
  });
  return router;
}

