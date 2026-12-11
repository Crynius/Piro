/**
 * Selector LAFVIN / Piro.
 *
 * Servicio pequeño que arranca siempre con la Raspberry (puerto 8081). NO toca
 * motores, luces ni sensores: solo decide qué programa maneja el carro.
 *
 *  - Al encender, el carro queda con LAFVIN, como siempre (Piro no arranca solo).
 *  - "Activar Piro": pausa el programa de LAFVIN y arranca Piro.
 *  - "Volver a LAFVIN": detiene Piro y vuelve a arrancar LAFVIN.
 *    Si no se sabe cómo arrancarlo, reinicia la Raspberry (al reiniciar vuelve LAFVIN).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run, sleep, log } from './util.js';

const VERSION = '1.1.0';
const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');
const sim = process.argv.includes('--sim');
const cfg = JSON.parse(fs.readFileSync(path.join(serverDir, 'config.json'), 'utf8'));
const PORT = Number(process.env.SELECTOR_PORT) || cfg.selectorPort || 8081;
const PIRO_PORT = cfg.port || 8080;
const LAFVIN_PORTS = cfg.lafvinPorts ?? [5000, 8000];
const STATE_DIR = sim ? path.join(serverDir, '.sim-state') : '/var/lib/piro';
const STATE_FILE = path.join(STATE_DIR, 'lafvin.json');

let busy = false;
let simPiro = null; // proceso de Piro en modo simulación
let simLafvin = true;

// ---------- detección ----------

async function listeners() {
  const { stdout } = await run('ss', ['-ltnpH']);
  return stdout
    .split('\n')
    .map((line) => {
      const port = Number((/:(\d+)\s/.exec(line) || [])[1]);
      const pid = Number((/pid=(\d+)/.exec(line) || [])[1]);
      return { port, pid };
    })
    .filter((l) => l.port);
}

function unitOf(pid) {
  try {
    const cg = fs.readFileSync(`/proc/${pid}/cgroup`, 'utf8');
    const m = /system\.slice\/([^/\s]+\.service)/.exec(cg);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function readSaved() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function save(data) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify({ ...readSaved(), ...data }, null, 2));
}

/** Devuelve { pid, unit } del programa de LAFVIN si está corriendo. */
async function findLafvin() {
  if (sim) return simLafvin ? { pid: 1, unit: 'lafvin-sim.service' } : null;
  const l = (await listeners()).find((x) => LAFVIN_PORTS.includes(x.port) && x.pid);
  if (!l) return null;
  const unit = unitOf(l.pid);
  if (unit && unit !== 'piro.service') save({ unit });
  return { pid: l.pid, unit };
}

async function piroActive() {
  if (sim) return !!simPiro;
  try {
    const { stdout } = await run('systemctl', ['is-active', 'piro']);
    return stdout.trim() === 'active';
  } catch {
    return false;
  }
}

async function piroResponds() {
  try {
    const res = await fetch(`http://127.0.0.1:${PIRO_PORT}/api/ping`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function mode() {
  if (await piroActive()) return 'piro';
  if (await findLafvin()) return 'lafvin';
  return 'none';
}

// ---------- cambios de modo ----------

async function waitFor(check, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(500);
  }
  return false;
}

async function startPiro() {
  if (await piroActive()) return { ok: true, mode: 'piro' };
  const l = await findLafvin();
  if (l) {
    if (sim) {
      simLafvin = false;
    } else if (l.unit) {
      log.info(`Pausando ${l.unit}`);
      await run('systemctl', ['stop', l.unit]);
    } else {
      log.info(`Pausando el proceso ${l.pid} de LAFVIN`);
      save({ needsReboot: true });
      try {
        process.kill(l.pid, 'SIGTERM');
      } catch {
        /* ya terminó */
      }
      if (!(await waitFor(async () => !(await findLafvin()), 4000))) {
        try {
          process.kill(l.pid, 'SIGKILL');
        } catch {
          /* nada */
        }
      }
    }
    if (!(await waitFor(async () => !(await findLafvin()), 6000))) {
      throw new Error('No se pudo pausar el programa de LAFVIN');
    }
  }
  if (sim) {
    simPiro = spawn(process.execPath, [path.join(here, 'index.js'), '--sim'], { stdio: 'inherit' });
    simPiro.on('exit', () => (simPiro = null));
  } else {
    await run('systemctl', ['start', 'piro']);
  }
  if (!(await waitFor(piroResponds, 20000))) {
    let tail = '';
    if (!sim) tail = (await run('journalctl', ['-u', 'piro', '-n', '15', '--no-pager']).catch(() => ({ stdout: '' }))).stdout;
    // Piro falló: dejamos el carro otra vez con LAFVIN
    const back = await startLafvin().catch(() => ({}));
    const note = back.rebooting ? 'El carro se reinicia para volver a LAFVIN.' : 'El carro volvió a LAFVIN.';
    throw new Error(`Piro no arrancó. ${note} ${tail.split('\n').slice(-6).join(' | ')}`.trim());
  }
  log.info('Modo Piro activo');
  return { ok: true, mode: 'piro' };
}

async function startLafvin() {
  if (sim) {
    simPiro?.kill('SIGTERM');
    await waitFor(async () => !simPiro, 5000);
    simLafvin = true;
    return { ok: true, mode: 'lafvin' };
  }
  await run('systemctl', ['stop', 'piro']).catch(() => {});
  if (await findLafvin()) return { ok: true, mode: 'lafvin' };
  const saved = readSaved();
  if (saved.unit && !saved.needsReboot) {
    log.info(`Arrancando ${saved.unit}`);
    await run('systemctl', ['start', saved.unit]).catch((e) => log.warn(e.message));
    if (await waitFor(async () => !!(await findLafvin()), 25000)) {
      log.info('Modo LAFVIN activo');
      return { ok: true, mode: 'lafvin' };
    }
  }
  // Plan B seguro: al reiniciar, la Raspberry arranca con LAFVIN como siempre
  log.info('Reiniciando para volver a LAFVIN');
  save({ needsReboot: false });
  setTimeout(() => run('systemctl', ['reboot']).catch((e) => log.error(e.message)), 1000);
  return { ok: true, mode: 'lafvin', rebooting: true };
}

// ---------- HTTP ----------

function send(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Pin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => {
      try {
        resolve(d ? JSON.parse(d) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') return send(res, 204, {});
  try {
    if (url.pathname === '/api/info') {
      const saved = readSaved();
      const hasKit = sim || !!saved.unit || fs.existsSync('/opt/Code') || !!(await findLafvin());
      return send(res, 200, {
        app: 'piro-selector',
        name: cfg.name || 'Piro',
        version: VERSION,
        hasKit,
        kitName: cfg.kitName || (sim || fs.existsSync('/opt/Code') ? 'LAFVIN' : 'el programa del kit'),
        mode: busy ? 'switching' : await mode(),
        piroPort: PIRO_PORT,
        needsPin: !!cfg.pin,
        sim,
      });
    }
    if (url.pathname === '/api/mode' && req.method === 'POST') {
      if (cfg.pin && (req.headers['x-pin'] ?? url.searchParams.get('pin')) !== String(cfg.pin)) {
        return send(res, 401, { error: 'PIN incorrecto' });
      }
      if (busy) return send(res, 409, { error: 'Ya se está cambiando de modo, espera unos segundos' });
      const { to } = await readBody(req);
      if (!['piro', 'lafvin'].includes(to)) return send(res, 400, { error: 'Modo inválido' });
      busy = true;
      try {
        return send(res, 200, to === 'piro' ? await startPiro() : await startLafvin());
      } finally {
        busy = false;
      }
    }
    return send(res, 404, { error: 'Ruta desconocida' });
  } catch (e) {
    log.warn('Selector:', e.message);
    return send(res, 500, { error: e.message });
  }
});

server.listen(PORT, '0.0.0.0', () => log.info(`Selector Piro/LAFVIN en el puerto ${PORT}${sim ? ' (simulación)' : ''}`));

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    simPiro?.kill('SIGTERM');
    process.exit(0);
  });
}
