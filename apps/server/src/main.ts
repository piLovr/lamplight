import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { Demo } from './demo.ts';
import { emptySource } from './source.ts';
import { Store } from './store.ts';

const env = process.env;
const demo = env.LAMPLIGHT_DEMO === '1';
const store = new Store(env.LAMPLIGHT_DATA || 'data');
const app = await buildApp({
  store,
  source: demo ? new Demo() : emptySource,
  web: env.LAMPLIGHT_WEB || fileURLToPath(new URL('../../web/dist', import.meta.url)),
  logger: true,
});

const port = Number(env.LAMPLIGHT_PORT || 8420);
await app.listen({ port, host: env.LAMPLIGHT_HOST || '0.0.0.0' });
console.log(`Lamplight listens on port ${port}${demo ? ', showing demo data' : ''}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    store.close();
    process.exit(0);
  });
}
