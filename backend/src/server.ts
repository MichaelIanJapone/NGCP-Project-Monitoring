import { access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createApp } from './app.js';
import { db } from './db.js';

const frontendDir = process.env.FRONTEND_DIST_DIR ? resolve(process.env.FRONTEND_DIST_DIR) : undefined;
if (frontendDir) await access(join(frontendDir, 'index.html'));
await db.$connect();
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
const server = createApp({ frontendDir }).listen(port, host, () => console.info(`NGCP API listening on ${host}:${port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => { void db.$disconnect(); }));
}

