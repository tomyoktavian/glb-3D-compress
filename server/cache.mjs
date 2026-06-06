// In-memory LRU for compression results, bounded by total bytes + entry count.
// Stores the raw output Buffer (not base64 JSON) so hits are cheap to serve.
// Process-local — fine for single-node; swap for Redis/disk if scaling out.

class LRU {
  constructor({ maxBytes, maxEntries }) {
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
    this.bytes = 0;
    this.map = new Map(); // insertion order = LRU order
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // Mark most-recently-used.
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  has(key) {
    return this.map.has(key);
  }

  set(key, entry) {
    const size = entry.buffer.byteLength;
    if (size > this.maxBytes) return; // too big to cache meaningfully
    if (this.map.has(key)) this.bytes -= this.map.get(key).buffer.byteLength;
    this.map.set(key, entry);
    this.bytes += size;
    this.evict();
  }

  evict() {
    while (this.bytes > this.maxBytes || this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.bytes -= this.map.get(oldest).buffer.byteLength;
      this.map.delete(oldest);
    }
  }
}

const MAX_BYTES = Number(process.env.CACHE_MAX_BYTES) || 256 * 1024 * 1024;
const MAX_ENTRIES = Number(process.env.CACHE_MAX_ENTRIES) || 64;

export const resultCache = new LRU({ maxBytes: MAX_BYTES, maxEntries: MAX_ENTRIES });
