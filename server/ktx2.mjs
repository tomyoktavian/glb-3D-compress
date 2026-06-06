// KTX2 / Basis Universal texture encoding via the external `toktx` binary
// (KTX-Software). gltf-transform has no programmatic encoder, so we shell out
// to `toktx` per-texture and attach the result with KHR_texture_basisu.
//
// NOTE (simplification): a single mode (uastc|etc1s) is applied to ALL textures.
// Per-slot routing (UASTC for normal/metalRough, ETC1S for baseColor) is a
// future enhancement.

import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { KHRTextureBasisu } from '@gltf-transform/extensions';

let availablePromise;

// Detect `toktx` once and cache the result for the process lifetime.
export function ktx2Available() {
  if (!availablePromise) {
    availablePromise = run('toktx', ['--version'])
      .then(({ code }) => code === 0)
      .catch(() => false);
  }
  return availablePromise;
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function floorPOT(n) {
  return Math.max(4, 2 ** Math.floor(Math.log2(n)));
}

function encodeArgs(mode, quality, outFile, inFile) {
  // toktx v4 flag set. ETC1S = small + BasisLZ; UASTC = higher quality.
  const args = ['--t2', '--genmipmap', '--encode'];
  if (mode === 'uastc') {
    // Map 1..255 quality onto UASTC level 0..4.
    const level = Math.max(0, Math.min(4, Math.round((quality / 255) * 4)));
    args.push('uastc', '--uastc_quality', String(level), '--zcmp', '18');
  } else {
    // ETC1S: clevel = compression effort, qlevel = quality (1..255).
    args.push('etc1s', '--clevel', '2', '--qlevel', String(quality));
  }
  args.push(outFile, inFile);
  return args;
}

export async function encodeTexturesToKTX2(doc, root, textureCfg) {
  const textures = root.listTextures().filter((t) => t.getImage());
  if (!textures.length) return;

  const dir = await mkdtemp(path.join(tmpdir(), 'glb-ktx2-'));
  try {
    for (let i = 0; i < textures.length; i++) {
      const tex = textures[i];
      if (tex.getMimeType() === 'image/ktx2') continue;

      const src = Buffer.from(tex.getImage());
      const meta = await sharp(src).metadata();
      const cap = textureCfg.maxSize;
      const w = floorPOT(Math.min(meta.width ?? cap, cap));
      const h = floorPOT(Math.min(meta.height ?? cap, cap));

      const png = await sharp(src).resize(w, h, { fit: 'fill' }).png().toBuffer();
      const inFile = path.join(dir, `tex-${i}.png`);
      const outFile = path.join(dir, `tex-${i}.ktx2`);
      await writeFile(inFile, png);

      const { code, stderr } = await run(
        'toktx',
        encodeArgs(textureCfg.ktx2.mode, textureCfg.ktx2.quality, outFile, inFile),
      );
      if (code !== 0) {
        throw new Error(`toktx failed for texture ${i}: ${stderr.trim().split('\n').pop() || code}`);
      }

      const ktx2 = await readFile(outFile);
      tex.setImage(new Uint8Array(ktx2)).setMimeType('image/ktx2');
    }

    // Required: textures are now KTX2-only with no PNG/JPEG fallback.
    doc.createExtension(KHRTextureBasisu).setRequired(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
