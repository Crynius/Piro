import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const run = promisify(execFile);

const sab = new Int32Array(new SharedArrayBuffer(4));
/** Pausa sincrónica corta (solo para inicializar chips). */
export function sleepSync(ms) {
  Atomics.wait(sab, 0, 0, ms);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Devuelve true si el comando existe en el PATH. */
export async function hasCommand(cmd) {
  try {
    await run('sh', ['-c', `command -v ${cmd}`]);
    return true;
  } catch {
    return false;
  }
}

function stamp() {
  return new Date().toISOString().slice(11, 19);
}

export const log = {
  info: (...a) => console.log(stamp(), '[i]', ...a),
  warn: (...a) => console.warn(stamp(), '[!]', ...a),
  error: (...a) => console.error(stamp(), '[x]', ...a),
  debug: (...a) => {
    if (process.env.DEBUG) console.log(stamp(), '[d]', ...a);
  },
};

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hsvToRgb(h, s = 1, v = 1) {
  h = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
