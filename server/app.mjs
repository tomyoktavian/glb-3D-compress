import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { inspectBuffer } from './inspect.mjs';
import { compressBuffer } from './compress.mjs';
import { ktx2Available } from './ktx2.mjs';
import { resultCache } from './cache.mjs';
import { cacheKey } from './hashKey.mjs';
import { PRESETS, ALL_TEXTURE_FORMATS, KTX2_MODES, MESH_METHODS, resolveConfig } from './presets.mjs';

const MAX_BYTES = 200 * 1024 * 1024;

// API-only app. In dev it's mounted inside Vite; in prod index.mjs adds static.
export const api = new Hono();

api.get('/health', (c) => c.json({ ok: true }));

api.get('/presets', async (c) =>
  c.json({
    presets: PRESETS.map(({ id, label, hint, quality }) => ({ id, label, hint, quality })),
    textureFormats: ALL_TEXTURE_FORMATS,
    ktx2Modes: KTX2_MODES,
    ktx2Available: await ktx2Available(),
    meshMethods: MESH_METHODS,
  }),
);

api.post('/inspect', async (c) => {
  try {
    const file = await readGlb(c);
    const stats = await inspectBuffer(file.buffer);
    return c.json({ fileName: file.name, fileSize: file.buffer.byteLength, ...stats });
  } catch (err) {
    return fail(c, err, 'Inspect failed');
  }
});

api.post('/compress', async (c) => {
  const body = await c.req.parseBody();
  const wantsStream =
    body.stream === '1' || (c.req.header('accept') || '').includes('text/event-stream');

  // ── SSE path: stream coarse progress then a final result event ──
  if (wantsStream) {
    return streamSSE(c, async (stream) => {
      try {
        const result = await produceResult(body, (stage) =>
          stream.writeSSE({ event: 'progress', data: stage }),
        );
        await stream.writeSSE({ event: 'result', data: JSON.stringify(result) });
      } catch (err) {
        await stream.writeSSE({
          event: 'error',
          data: err instanceof Error ? err.message : 'Compression failed',
        });
        if (!(err instanceof HttpError)) console.error('Compress failed:', err);
      }
      await stream.close();
    });
  }

  // ── Plain JSON path (unchanged contract, now cache-aware) ──
  try {
    const result = await produceResult(body);
    return c.json(result);
  } catch (err) {
    return fail(c, err, 'Compression failed');
  }
});

// Shared compress logic for both JSON and SSE paths, with caching.
async function produceResult(body, onStage = () => {}) {
  const file = await fileFromBody(body);
  const config = resolveConfig(body.config ?? { quality: body.quality });
  const key = cacheKey(file.buffer, config);

  const cached = resultCache.get(key);
  const entry =
    cached ??
    (await (async () => {
      const { buffer, stats } = await compressBuffer(file.buffer, config, onStage);
      const fresh = {
        buffer,
        stats,
        sourceSize: file.buffer.byteLength,
        fileName: file.name.replace(/\.glb$/i, '-shrink.glb'),
      };
      resultCache.set(key, fresh);
      return fresh;
    })());

  if (cached) onStage('cached');

  return {
    fileName: entry.fileName,
    sourceSize: entry.sourceSize,
    outputSize: entry.buffer.byteLength,
    cached: Boolean(cached),
    config,
    stats: entry.stats,
    data: entry.buffer.toString('base64'),
  };
}

async function readGlb(c) {
  const body = await c.req.parseBody();
  return fileFromBody(body);
}

async function fileFromBody(body) {
  const file = body.file;
  if (!(file instanceof File)) throw new HttpError(400, 'No file uploaded');
  if (!file.name.toLowerCase().endsWith('.glb')) {
    throw new HttpError(400, 'Only .glb files are supported');
  }
  if (file.size > MAX_BYTES) throw new HttpError(413, 'File exceeds the 200 MB limit');
  const buffer = Buffer.from(await file.arrayBuffer());
  return { name: file.name, buffer };
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(c, err, fallback) {
  const status = err instanceof HttpError ? err.status : 500;
  if (status >= 500) console.error(`${fallback}:`, err);
  return c.json({ error: err instanceof Error ? err.message : fallback }, status);
}

// Root app: API mounted under /api.
const app = new Hono();
app.route('/api', api);

export default app;
