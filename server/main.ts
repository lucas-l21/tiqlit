import { mkdirSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Context } from 'hono';
import { Accounts } from './accounts.ts';
import { createApp } from './app.ts';
import { Store } from './store.ts';

const dataDir = process.env.DATA_DIR ?? 'data';
mkdirSync(dataDir, { recursive: true });

const store = new Store(`${dataDir}/tiqlit.db`);
const accounts = new Accounts(store.db);
const cleanUp = () => {
  store.deleteExpired();
  accounts.deleteExpired();
};
cleanUp();
setInterval(cleanUp, 3_600_000).unref();

// Detrás de un proxy propio, la IP real es la última que añade él. Sin proxy la cabecera se puede falsificar.
const clientIp = (c: Context) =>
  (process.env.TRUST_PROXY === '1' && c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim()) ||
  getConnInfo(c).remote.address ||
  'desconocida';

const app = createApp(store, clientIp);
// Lo que lleva versión en la ruta se guarda para siempre; el resto se comprueba en cada visita.
app.use('*', async (c, next) => {
  await next();
  const versioned = /^\/(assets|ocr)\//.test(c.req.path) && c.res.ok && !c.res.headers.get('content-type')?.includes('html');
  if (!c.req.path.startsWith('/api/')) c.header('Cache-Control', versioned ? 'public, max-age=31536000, immutable' : 'no-cache');
});
app.use('*', serveStatic({ root: './dist' }));
app.on('GET', ['/assets/*', '/ocr/*'], (c) => c.notFound());
app.get('*', serveStatic({ path: './dist/index.html' }));

const port = Number(process.argv[2] ?? process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => console.log(`tiqlit en http://localhost:${port}`));

// Al actualizar el contenedor, se cierra la base de datos en orden y sin esperas.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    store.close();
    process.exit(0);
  });
}
