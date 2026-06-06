import { createHash } from 'node:crypto';

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

// Deterministic JSON with sorted keys, so equivalent configs produce one key.
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

// Key on the RESOLVED config so partial inputs and explicit defaults collide.
export function cacheKey(fileBuffer, resolvedConfig) {
  return `${sha256(fileBuffer)}:${sha256(stableStringify(resolvedConfig))}`;
}
