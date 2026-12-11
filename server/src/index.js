import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

import { log, run, clamp } from './util.js';
import { openI2c, probe } from './hw/i2c.js';
import { PCA9685 } from './hw/pca9685.js';
import { Motors } from './hw/motors.js';
import { HBridgeMotors } from './hw/hbridge.js';
import { Servos } from './hw/servos.js';
import { Gpio } from './hw/gpio.js';
import { Buzzer, Ultrasonic, LineSensors } from './hw/sensors.js';
import { Leds, LED_MODES } from './hw/leds.js';
import { Adc } from './hw/adc.js';
import { Oled } from './hw/oled.js';
import { Camera } from './camera.js';
import { Wifi, mainIp, localIps } from './network.js';
import { Autopilot, MODES } from './autopilot.js';

const VERSION = '1.1.0';
const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');

// ---------- configuración ----------
const args = process.argv.slice(2);
const argSim = args.includes('--sim');
const cfgPath = path.resolve(serverDir, args.find((a) => a.startsWith('--config='))?.slice(9) ?? 'config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
// Ajustes hechos desde la app (Calibración). Se guardan aparte para que `git pull` nunca choque.
const localPath = path.join(serverDir, 'config.local.json');
function deepMerge(base, extra) {
  for (const [k, v] of Object.entries(extra ?? {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') deepMerge(base[k], v);
    else base[k] = v;
  }
  return base;
}
let local = {};
try {
  if (fs.existsSync(localPath)) local = JSON.parse(fs.readFileSync(localPath, 'utf8'));
} catch (e) {
  log.warn('config.local.json inválido:', e.message);
}
// Perfil de hardware: "lafvin" (placa con PCA9685, el de siempre) o "generico" (puente H directo)
const PROFILE = String(local.profile || cfg.profile || 'lafvin');
const profilePath = path.join(serverDir, 'profiles', `${PROFILE}.json`);
if (fs.existsSync(profilePath)) deepMerge(cfg, JSON.parse(fs.readFileSync(profilePath, 'utf8')));
else log.warn(`No existe el perfil "${PROFILE}", uso el de LAFVIN`);
deepMerge(cfg, local);
cfg.profile = PROFILE;
log.info(`Perfil: ${cfg.profileName || PROFILE}`);
const PORT = Number(process.env.PORT) || cfg.port || 8080;

// ---------- hardware ----------
const HBRIDGE = cfg.motorDriver === 'hbridge';
const bus = argSim ? null : await openI2c(cfg.i2cBus ?? 1);
// el perfil genérico no necesita I2C para moverse
const sim = argSim || (!bus && !HBRIDGE);
if (sim) log.warn('MODO SIMULACIÓN: no se mueve nada de verdad, solo se registran los comandos.');

let pca = null;
if (bus && probe(bus, cfg.pca9685.address)) {
  try {
    pca = new PCA9685(bus, cfg.pca9685.address);
    pca.init(cfg.pca9685.frequency ?? 50);
    log.info(HBRIDGE ? 'PCA9685 detectado: cámara con servos activada' : 'PCA9685 (motores y servos) detectado');
  } catch (e) {
    log.error('PCA9685:', e.message);
    pca = null;
  }
} else if (bus && !HBRIDGE) {
  log.warn('No se encontró el PCA9685 en I2C: motores y servos desactivados');
}

const gpio = await Gpio.create(sim);
const motors = HBRIDGE ? new HBridgeMotors(gpio, cfg.motors, cfg.hbridge, sim) : new Motors(pca, cfg.motors);
await motors.init?.();
// genérico: los servos de cámara solo existen si se agregó un PCA9685
if (HBRIDGE && pca && !cfg.servos.length && cfg.optionalServos) cfg.servos = cfg.optionalServos;
const servos = new Servos(pca, cfg.servos);
const buzzer = new Buzzer(gpio, cfg.buzzer);
const ultrasonic = new Ultrasonic(gpio, cfg.ultrasonic);
const line = new LineSensors(gpio, cfg.lineSensors);
const leds = new Leds(cfg.leds);
const adc = new Adc(bus, cfg.adc);
const oled = new Oled(bus, cfg.oled ?? {});
const camera = new Camera(cfg.camera, sim);
const wifi = new Wifi(sim);

await ultrasonic.init();
await buzzer.set(false);
await gpio.monitor([cfg.ultrasonic.echo, ...line.pins]);
await leds.init(sim);
const hasAdc = bus ? adc.init() : false;
if (bus && cfg.oled?.enabled !== false) oled.init();
await camera.detect();
await wifi.init();
servos.home();
motors.stop(); // por si el programa anterior dejó algo moviéndose

// ---------- estado ----------
const state = {
  speedLevel: 2,
  safety: true,
  lowBattery: false,
  battery: { volts: null, pct: null },
  distance: null,
  lineValues: [0, 0, 0],
  light: [null, null],
  cpuTemp: null,
  lastDriveAt: 0,
  driving: { x: 0, y: 0 },
  horn: false,
};

const autopilot = new Autopilot({
  motors,
  cfg: cfg.autopilot,
  // Lento / Normal / Rápido también cambian la velocidad de los modos automáticos
  speedScale: () => {
    const lv = cfg.motors.speedLevels;
    return lv[clamp(state.speedLevel, 1, lv.length) - 1] / lv[Math.min(1, lv.length - 1)];
  },
  sensors: {
    distance: () => state.distance,
    line: () => state.lineValues,
    light: () => state.light,
  },
});

const speedFactor = () => cfg.motors.speedLevels[clamp(state.speedLevel, 1, cfg.motors.speedLevels.length) - 1];

function applyDrive() {
  let { x, y } = state.driving;
  // freno anti-choque: no deja avanzar si hay algo muy cerca
  if (state.safety && y > 0 && state.distance != null && state.distance < 15) y = 0;
  motors.drive(x, y, speedFactor());
}

// ---------- ciclos ----------
const clients = new Set();

setInterval(async () => {
  // sensores
  if (clients.size || autopilot.active || leds.mode === 'radar') {
    await ultrasonic.measure();
    state.distance = ultrasonic.distance;
  }
  state.lineValues = line.read();
  if (hasAdc) state.light = [adc.volts(cfg.adc.lightLeftChannel), adc.volts(cfg.adc.lightRightChannel)];
  else if (sim) state.light = [1.2, 1.1];
}, 120);

setInterval(() => {
  // modo automático y vigilancia del control manual
  if (autopilot.active) autopilot.tick();
  else if (motors.moving && Date.now() - state.lastDriveAt > (cfg.motors.watchdogMs ?? 700)) {
    state.driving = { x: 0, y: 0 };
    motors.stop();
  } else if (motors.moving && state.safety && state.driving.y > 0) {
    applyDrive();
  }
  leds.setDrive(motors.left, motors.right);
  leds.setSensors(state.distance, state.battery.pct);
}, 100);

let lastLowBeep = 0;
async function batteryLoop() {
  let v = null;
  if (hasAdc) {
    const raw = adc.volts(cfg.adc.batteryChannel);
    if (raw != null) v = raw * cfg.battery.multiplier;
  } else if (sim) {
    v = 11.4;
  }
  if (v != null && v > 3) {
    const pct = clamp(Math.round(((v - cfg.battery.empty) / (cfg.battery.full - cfg.battery.empty)) * 100), 0, 100);
    state.battery = { volts: Math.round(v * 100) / 100, pct };
    const low = v < cfg.battery.cutoff;
    if (low !== state.lowBattery) {
      state.lowBattery = low;
      motors.enabled = !low;
      if (low) {
        motors.stop();
        autopilot.setMode('manual');
        broadcast({ t: 'toast', level: 'error', msg: 'Batería baja: motores desactivados' });
      }
      broadcastState();
    }
    if (low && Date.now() - lastLowBeep > 30000) {
      lastLowBeep = Date.now();
      buzzer.pattern([120, 120, 120, 120]);
    }
  }
  try {
    const t = fs.readFileSync('/sys/class/thermal/thermal_zone0/temp', 'utf8');
    state.cpuTemp = Math.round(Number(t) / 100) / 10;
  } catch {
    state.cpuTemp = null;
  }
}
setInterval(batteryLoop, 2000);
batteryLoop();

function oledLoop() {
  const b = state.battery.volts != null ? `${state.battery.volts.toFixed(1)}V ${state.battery.pct}%` : '--';
  oled.show([
    `${cfg.name}`.slice(0, 21),
    `IP:${mainIp()}`,
    `Puerto: ${PORT}`,
    `Bat: ${b}`,
    `Modo: ${autopilot.mode}`,
    `Apps: ${clients.size}`,
    state.cpuTemp != null ? `CPU: ${state.cpuTemp}C` : '',
    sim ? 'SIMULACION' : '',
  ]);
}
setInterval(oledLoop, 3000).unref();

setInterval(() => {
  if (!clients.size) return;
  broadcast({
    t: 'tel',
    battery: state.battery,
    distance: state.distance,
    line: state.lineValues,
    light: state.light,
    cpuTemp: state.cpuTemp,
    fps: camera.fps,
    motors: [Math.round(motors.left * 100) / 100, Math.round(motors.right * 100) / 100],
    mode: autopilot.mode,
  });
}, 400);

// ---------- estado y difusión ----------
function fullState() {
  return {
    t: 'state',
    name: cfg.name,
    version: VERSION,
    sim,
    speedLevel: state.speedLevel,
    speedLevels: cfg.motors.speedLevels.length,
    safety: state.safety,
    lowBattery: state.lowBattery,
    mode: autopilot.mode,
    modes: MODES,
    leds: leds.state,
    ledModes: LED_MODES,
    servos: servos.state,
    servoLimits: servos.limits,
    calib: calibState(),
    camera: { available: camera.available, source: camera.source, profile: camera.profile, profiles: camera.profiles },
    profile: cfg.profileName || PROFILE,
    hw: {
      motors: HBRIDGE ? !!motors.ready || sim : !!pca,
      leds: !!leds.backend || sim,
      adc: hasAdc,
      oled: oled.ok,
      gpio: gpio.hasGpiod || sim,
      wifi: wifi.available,
    },
  };
}

function calibState() {
  const pan = cfg.servos.find((x) => x.name === 'pan');
  const tilt = cfg.servos.find((x) => x.name === 'tilt');
  return {
    invertLeft: !!cfg.motors.invertLeft,
    invertRight: !!cfg.motors.invertRight,
    swapSides: !!cfg.motors.swapSides,
    wheels: motors.wheelCount,
    invertLF: !!cfg.motors.leftFront?.invert,
    invertLR: !!cfg.motors.leftRear?.invert,
    invertRF: !!cfg.motors.rightFront?.invert,
    invertRR: !!cfg.motors.rightRear?.invert,
    swapCam: !!cfg.servosSwapped,
    invertPan: !!pan?.userInvert,
    invertTilt: !!tilt?.userInvert,
  };
}

/** Aplica la calibración enviada por la app y la guarda en config.local.json */
function applyCalib(c) {
  motors.stop();
  for (const k of ['invertLeft', 'invertRight', 'swapSides']) if (k in c) cfg.motors[k] = !!c[k];
  const WHEEL = { invertLF: 'leftFront', invertLR: 'leftRear', invertRF: 'rightFront', invertRR: 'rightRear' };
  for (const [k, w] of Object.entries(WHEEL)) if (k in c && cfg.motors[w]) cfg.motors[w].invert = !!c[k];
  if ('swapCam' in c && !!c.swapCam !== !!cfg.servosSwapped) {
    // intercambia qué servo físico es "pan" y cuál "tilt" (sus límites viajan con él)
    for (const sv of cfg.servos) sv.name = sv.name === 'pan' ? 'tilt' : sv.name === 'tilt' ? 'pan' : sv.name;
    cfg.servosSwapped = !!c.swapCam;
  }
  // Invertir solo cambia hacia dónde mueve cada flecha (la app lo aplica); el rango del servo no cambia
  for (const [key, name] of [['invertPan', 'pan'], ['invertTilt', 'tilt']]) {
    if (!(key in c)) continue;
    const sv = cfg.servos.find((x) => x.name === name);
    if (sv) sv.userInvert = !!c[key];
  }
  servos.home();
  const saved = {
    ...local,
    profile: PROFILE,
    motors: {
      ...(local.motors || {}),
      invertLeft: cfg.motors.invertLeft,
      invertRight: cfg.motors.invertRight,
      swapSides: cfg.motors.swapSides,
      leftFront: cfg.motors.leftFront,
      leftRear: cfg.motors.leftRear,
      rightFront: cfg.motors.rightFront,
      rightRear: cfg.motors.rightRear,
    },
    servos: cfg.servos,
    servosSwapped: !!cfg.servosSwapped,
  };
  try {
    fs.writeFileSync(localPath, JSON.stringify(saved, null, 2));
    local = saved;
  } catch (e) {
    log.warn('No se pudo guardar la calibración:', e.message);
  }
  log.info('Calibración actualizada', JSON.stringify(calibState()));
}

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}
function broadcast(obj) {
  const data = JSON.stringify(obj);
  for (const ws of clients) if (ws.readyState === 1) ws.send(data);
}
function broadcastState() {
  broadcast(fullState());
}

// ---------- mensajes de la app ----------
function handleMessage(ws, msg) {
  switch (msg.t) {
    case 'ping':
      return send(ws, { t: 'pong', ts: msg.ts });
    case 'drive':
      if (autopilot.active) return;
      state.lastDriveAt = Date.now();
      state.driving = { x: clamp(Number(msg.x) || 0, -1, 1), y: clamp(Number(msg.y) || 0, -1, 1) };
      return applyDrive();
    case 'stop':
      state.driving = { x: 0, y: 0 };
      autopilot.setMode('manual');
      motors.stop();
      return broadcastState();
    case 'speed':
      state.speedLevel = clamp(Math.round(Number(msg.level) || 1), 1, cfg.motors.speedLevels.length);
      return broadcastState();
    case 'safety':
      state.safety = !!msg.on;
      return broadcastState();
    case 'mode':
      if (state.lowBattery && msg.name !== 'manual') {
        return send(ws, { t: 'toast', level: 'error', msg: 'Batería baja' });
      }
      if (msg.name === 'light' && !hasAdc && !sim) {
        return send(ws, { t: 'toast', level: 'error', msg: 'Para Seguir luz hace falta el módulo de sensores de luz (PCF8591)' });
      }
      if (msg.name === 'avoid' && !sim) {
        return ultrasonic.measure().then((d) => {
          if (d == null) return send(ws, { t: 'toast', level: 'error', msg: 'No detecto el sensor de distancia (HC-SR04): Esquivar no se puede usar' });
          state.distance = d;
          if (autopilot.setMode('avoid')) broadcastState();
        });
      }
      if (autopilot.setMode(msg.name)) broadcastState();
      return;
    case 'servo':
      for (const [name, angle] of Object.entries(msg.angles ?? {})) servos.setByName(name, angle);
      return;
    case 'calib':
      applyCalib(msg);
      return broadcastState();
    case 'servoHome':
      servos.home();
      return broadcastState();
    case 'led':
      leds.setMode(msg.mode ?? leds.mode, msg.color, msg.brightness);
      return broadcastState();
    case 'horn':
      state.horn = !!msg.on;
      return buzzer.set(state.horn);
    case 'beep':
      return buzzer.pattern([80, 60, 80]);
    case 'camera':
      camera.setProfile(msg.profile);
      return broadcastState();
    default:
      log.debug('Mensaje desconocido', msg);
  }
}

// ---------- HTTP ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const webRoot = path.resolve(serverDir, cfg.webRoot ?? '../app/www');

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Pin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
}

function json(res, code, obj) {
  cors(res);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e5) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function authorized(req, url) {
  if (!cfg.pin) return true;
  return (req.headers['x-pin'] ?? url.searchParams.get('pin')) === String(cfg.pin);
}

function serveStream(req, res) {
  cors(res);
  if (!camera.available) {
    res.writeHead(404);
    return res.end('Sin cámara');
  }
  res.writeHead(200, {
    'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    Connection: 'close',
  });
  const onFrame = (frame) => {
    if (res.writableNeedDrain) return; // cliente lento: saltamos este cuadro
    res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
    res.write(frame);
    res.write('\r\n');
  };
  camera.on('frame', onFrame);
  camera.addViewer();
  req.on('close', () => {
    camera.off('frame', onFrame);
    camera.removeViewer();
  });
}

function serveStatic(url, res) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.resolve(webRoot, '.' + rel);
  if (!file.startsWith(webRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('No encontrado');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (req.method === 'OPTIONS') {
    cors(res);
    res.writeHead(204);
    return res.end();
  }
  try {
    if (p === '/api/ping') return json(res, 200, { app: 'pirover', name: cfg.name });
    if (p === '/api/info') {
      return json(res, 200, {
        app: 'pirover',
        name: cfg.name,
        version: VERSION,
        sim,
        needsPin: !!cfg.pin,
        selectorPort: cfg.selectorPort || 8081,
        hostname: os.hostname(),
        ips: localIps(),
        camera: camera.available,
      });
    }
    if (p === '/stream.mjpg') {
      if (!authorized(req, url)) return json(res, 401, { error: 'PIN incorrecto' });
      return serveStream(req, res);
    }
    if (p === '/snapshot.jpg') {
      if (!authorized(req, url)) return json(res, 401, { error: 'PIN incorrecto' });
      cors(res);
      if (!camera.lastFrame) return json(res, 404, { error: 'Aún no hay imagen' });
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
      return res.end(camera.lastFrame);
    }
    if (p.startsWith('/api/')) {
      if (!authorized(req, url)) return json(res, 401, { error: 'PIN incorrecto' });
      if (p === '/api/wifi' && req.method === 'GET') {
        if (!wifi.available) return json(res, 501, { error: 'NetworkManager (nmcli) no está disponible' });
        return json(res, 200, { networks: await wifi.list(), ip: mainIp() });
      }
      if (p === '/api/wifi/scan') {
        if (!wifi.available) return json(res, 501, { error: 'NetworkManager (nmcli) no está disponible' });
        return json(res, 200, { networks: await wifi.scan() });
      }
      if (p === '/api/wifi' && req.method === 'POST') {
        const body = await readBody(req);
        const r = await wifi.add(body.ssid, body.password, Number(body.priority) || 10);
        if (body.connectNow) wifi.connectLater(r.name);
        return json(res, 200, { ok: true, ...r });
      }
      if (p === '/api/wifi' && req.method === 'DELETE') {
        await wifi.remove(url.searchParams.get('name'));
        return json(res, 200, { ok: true });
      }
      if (p === '/api/system' && req.method === 'POST') {
        const { action } = await readBody(req);
        if (!['reboot', 'shutdown'].includes(action)) return json(res, 400, { error: 'Acción inválida' });
        json(res, 200, { ok: true });
        motors.stop();
        leds.off();
        if (!sim) setTimeout(() => run('systemctl', [action === 'reboot' ? 'reboot' : 'poweroff']).catch((e) => log.error(e.message)), 800);
        else log.info(`(simulación) ${action}`);
        return;
      }
      return json(res, 404, { error: 'Ruta desconocida' });
    }
    return serveStatic(url, res);
  } catch (e) {
    log.warn('HTTP', p, e.message);
    return json(res, 500, { error: e.message });
  }
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') return socket.destroy();
  if (!authorized(req, url)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws, req) => {
  clients.add(ws);
  log.info(`App conectada desde ${req.socket.remoteAddress} (${clients.size} en total)`);
  send(ws, fullState());
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    try {
      handleMessage(ws, msg);
    } catch (e) {
      log.warn('Mensaje', msg?.t, e.message);
    }
  });
  ws.on('close', () => {
    clients.delete(ws);
    log.info(`App desconectada (${clients.size} restantes)`);
    if (!clients.size) {
      // seguridad: si nadie controla el carro, se detiene
      autopilot.setMode('manual');
      motors.stop();
      buzzer.set(false);
    }
  });
});

setInterval(() => {
  for (const ws of clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 3000);

server.listen(PORT, '0.0.0.0', () => {
  log.info(`Piro ${VERSION} escuchando en http://${mainIp()}:${PORT}`);
  oledLoop();
  buzzer.pattern([60, 80, 60]);
});

// ---------- apagado limpio ----------
async function shutdown() {
  log.info('Deteniendo...');
  try {
    motors.stop();
    leds.off();
    await buzzer.set(false);
    camera.stop();
    gpio.close();
    oled.show(['Piro detenido']);
  } catch {
    /* nada */
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
