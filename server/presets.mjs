// Compression config layer.
//
// A single quality slider (0–100) drives three "feel" presets, while the full
// `config` object lets the UI override every knob. The DEFAULTS below reproduce
// the original pipeline exactly, so leaving everything untouched yields the same
// output quality as before.

const SMALLEST = {
  id: 'smallest',
  label: 'Smallest file',
  hint: 'Far away or tiny on screen',
  simplifyRatio: 0.004,
  simplifyError: 0.02,
  textureEdge: 256,
  quality: 0,
};

const BALANCED = {
  id: 'balanced',
  label: 'Balanced',
  hint: 'Recommended for most projects',
  simplifyRatio: 0.008,
  simplifyError: 0.02,
  textureEdge: 384,
  quality: 50,
};

const SHARPEST = {
  id: 'sharpest',
  label: 'Sharpest look',
  hint: 'Close-up or hero objects',
  simplifyRatio: 0.035,
  simplifyError: 0.01,
  textureEdge: 512,
  quality: 100,
};

export const PRESETS = [SMALLEST, BALANCED, SHARPEST];

export const TEXTURE_FORMATS = ['webp', 'jpeg', 'png', 'avif'];
// KTX2/Basis is a terminal GPU format encoded by the external `toktx` binary,
// not by sharp — listed separately but accepted as a `texture.format` value.
export const KTX2_MODES = ['uastc', 'etc1s'];
export const ALL_TEXTURE_FORMATS = [...TEXTURE_FORMATS, 'ktx2'];
export const MESH_METHODS = ['draco', 'meshopt', 'quantize', 'none'];

const lerp = (a, b, t) => a + (b - a) * t;

function lerpPreset(from, to, t) {
  return {
    simplifyRatio: lerp(from.simplifyRatio, to.simplifyRatio, t),
    simplifyError: lerp(from.simplifyError, to.simplifyError, t),
    textureEdge: Math.round(lerp(from.textureEdge, to.textureEdge, t)),
  };
}

// Slider position → base geometry/texture targets (the original behaviour).
function baseFromQuality(qualityInput) {
  const quality = clamp(qualityInput, 0, 100, 50);
  const t = quality / 100;
  const tuned =
    t <= 0.5
      ? lerpPreset(SMALLEST, BALANCED, t * 2)
      : lerpPreset(BALANCED, SHARPEST, (t - 0.5) * 2);
  return { quality, ...tuned };
}

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function bool(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  return value === 'true' || value === '1' || value === 1;
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

// Full normalized config consumed by compressBuffer(). Defaults == original pipeline.
export function resolveConfig(input = {}) {
  const cfg = typeof input === 'string' ? safeParse(input) : input || {};
  const base = baseFromQuality(cfg.quality ?? 50);

  return {
    quality: base.quality,
    hint: getPresetHint(base.quality),

    mesh: {
      method: oneOf(cfg.mesh?.method, MESH_METHODS, 'draco'),
      draco: {
        position: clamp(cfg.mesh?.draco?.position, 8, 16, 14),
        normal: clamp(cfg.mesh?.draco?.normal, 8, 16, 10),
        texcoord: clamp(cfg.mesh?.draco?.texcoord, 8, 16, 12),
        color: clamp(cfg.mesh?.draco?.color, 8, 16, 8),
        generic: clamp(cfg.mesh?.draco?.generic, 8, 16, 12),
      },
    },

    simplify: {
      enabled: bool(cfg.simplify?.enabled, true),
      ratio: clamp(cfg.simplify?.ratio, 0, 1, base.simplifyRatio),
      error: clamp(cfg.simplify?.error, 0, 0.5, base.simplifyError),
      lockBorder: bool(cfg.simplify?.lockBorder, false),
    },

    texture: {
      enabled: bool(cfg.texture?.enabled, true),
      format: oneOf(cfg.texture?.format, ALL_TEXTURE_FORMATS, 'webp'),
      quality: clamp(cfg.texture?.quality, 1, 100, 75),
      maxSize: clamp(cfg.texture?.maxSize, 16, 4096, base.textureEdge),
      // Only consumed when format === 'ktx2'; defaults leave other paths untouched.
      ktx2: {
        mode: oneOf(cfg.texture?.ktx2?.mode, KTX2_MODES, 'etc1s'),
        quality: clamp(cfg.texture?.ktx2?.quality, 1, 255, 128),
      },
    },

    cleanup: {
      weld: bool(cfg.cleanup?.weld, true),
      prune: bool(cfg.cleanup?.prune, true),
      dedup: bool(cfg.cleanup?.dedup, true),
      flatten: bool(cfg.cleanup?.flatten, false),
      join: bool(cfg.cleanup?.join, false),
      recomputeNormals: bool(cfg.cleanup?.recomputeNormals, true),
    },
  };
}

function safeParse(str) {
  try {
    return JSON.parse(str);
  } catch {
    return {};
  }
}

export function getPresetHint(quality) {
  const q = clamp(quality, 0, 100, 50);
  if (q <= 20) return 'Tiny file — best for background props you barely notice.';
  if (q <= 40) return 'Small file — good for distant scene objects.';
  if (q <= 60) return 'Balanced — the sweet spot for most projects.';
  if (q <= 80) return 'More detail — edges and textures stay sharper.';
  return 'Maximum detail — for close-up viewing, larger file size.';
}
