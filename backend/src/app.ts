import express, { type ErrorRequestHandler } from 'express';
import { join } from 'node:path';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { authRouter } from './auth.js';
import { admin } from './admin.js';
import { plants } from './plants.js';
import { dashboard } from './dashboard.js';
import { engineering } from './engineering.js';
import { memos } from './memos.js';
import { workQueue } from './work-queue.js';
import { activityRecords } from './activity-records.js';
import { HttpError } from './http.js';
import { authenticate, csrf, origin } from './security.js';

export function createApp(options: { loginLimit?: number; frontendDir?: string } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY_HOPS) {
    const hops = Number(process.env.TRUST_PROXY_HOPS);
    if (!Number.isInteger(hops) || hops < 1) throw new Error('Invalid TRUST_PROXY_HOPS');
    app.set('trust proxy', hops);
  }
  app.use(helmet({
    contentSecurityPolicy: options.frontendDir ? { directives: {
      connectSrc: ["'self'", 'https://tiles.openfreemap.org'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      workerSrc: ["'self'"],
    } } : undefined,
  }), cors({ origin, credentials: true }), express.json({ limit: '128kb' }), cookieParser());
  app.get('/health', (_req, res) => { res.json({ status: 'ok' }); });
  const api = express.Router();
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, csrf);
  api.use('/auth', authRouter(options.loginLimit));
  api.use(authenticate);
  api.use(admin, plants, engineering, memos, activityRecords, workQueue);
  api.use('/dashboard', dashboard);
  app.use('/api/v1', api);
  if (options.frontendDir) {
    const frontendDir = options.frontendDir;
    const staticFiles = express.static(frontendDir);
    app.use((req, res, next) => {
      if (/^\/api(?:\/|$)/i.test(req.path)) return next();
      staticFiles(req, res, error => {
        if (error) return next(error);
        if (!['GET', 'HEAD'].includes(req.method) || !req.get('Accept')?.includes('text/html')) return next();
        res.sendFile(join(frontendDir, 'index.html'), error => {
          if (error) next(error);
        });
      });
    });
  }
  app.use((_req, res) => { res.status(404).json({ error: 'Not found' }); });
  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) { res.status(error.status).json({ error: error.message }); return; }
    if (error instanceof ZodError) {
      res.status(400).json({ error: 'Invalid request', fields: error.issues.map(issue => ({ path: issue.path, code: issue.code })) });
      return;
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') { res.status(404).json({ error: 'Record not found' }); return; }
      if (['P2002', 'P2003', 'P2004', 'P2034'].includes(error.code)) { res.status(409).json({ error: 'Record conflicts with existing data' }); return; }
    }
    if (error.type === 'entity.parse.failed') { res.status(400).json({ error: 'Invalid JSON' }); return; }
    if (error.type === 'entity.too.large') { res.status(413).json({ error: 'Request too large' }); return; }
    console.error('Request failed', error instanceof Error ? error.name : 'UnknownError');
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(errors);
  return app;
}

