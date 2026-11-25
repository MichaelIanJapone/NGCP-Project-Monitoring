import { createApp } from './app.js';
import { db } from './db.js';

await db.$connect();
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3000);
const server = createApp().listen(port, host, () => console.info(`NGCP API listening on ${host}:${port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => { void db.$disconnect(); }));
}

