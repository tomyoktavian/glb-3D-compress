import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { fileURLToPath } from 'node:url';
import app from './app.mjs';

const PORT = Number(process.env.PORT) || 3847;
const distRoot = fileURLToPath(new URL('../dist/', import.meta.url));

// Serve the built frontend, with SPA fallback to index.html for unknown routes.
app.use('/*', serveStatic({ root: distRoot }));
app.notFound((c) => serveStatic({ root: distRoot, path: 'index.html' })(c, async () => {}));

serve({ fetch: app.fetch, port: PORT }, ({ port }) => {
  console.log(`GLB Shrink running on http://localhost:${port}`);
});
