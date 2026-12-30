import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentToken, buildApp } from './app.ts';
import { DemoContainers } from './demo-containers.ts';
import { Demo } from './demo.ts';
import { mdiFolder } from './library.ts';
import { Store } from './store.ts';

const env = process.env;
const demo = env.LAMPLIGHT_DEMO === '1';
const data = env.LAMPLIGHT_DATA || 'data';
const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const store = new Store(data);
const app = await buildApp({
  store,
  demo: demo ? { source: new Demo(), containers: new DemoContainers() } : undefined,
  services: env.LAMPLIGHT_SERVICES || local('../../../services'),
  keyFile: join(data, 'secret.key'),
  icons: { brand: env.LAMPLIGHT_ICONS || local('../../../icons/brands'), mdi: mdiFolder(), own: join(data, 'icons') },
  token: demo ? undefined : agentToken(env.LAMPLIGHT_TOKEN_FILE || join(data, 'agent-token')),
  web: env.LAMPLIGHT_WEB || local('../../web/dist'),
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
