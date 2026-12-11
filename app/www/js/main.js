import { Car } from './car.js';
import { Joystick } from './joystick.js';
import { scanForCars } from './scan.js';
import { store } from './store.js';
import { isNative, saveImage, vibrate } from './native.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------------------------------------------------------------------------
// Utilidades de interfaz
// ---------------------------------------------------------------------------
let toastTimer;
function toast(msg, level = 'info', ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast show ${level}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), ms);
}

function showScreen(id) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

const isIp = (s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) || /^[\w.-]+\.local$/.test(s) || /^[\w-]+$/.test(s);

// ---------------------------------------------------------------------------
// Pantalla de conexión
// ---------------------------------------------------------------------------
const foundCars = new Map(); // host:port -> {host, port, info}

function renderCarList() {
  const list = $('#car-list');
  list.innerHTML = '';
  const saved = store.cars();
  const items = [...saved.map((c) => ({ ...c, saved: true }))];
  for (const f of foundCars.values()) {
    const s = items.find((i) => i.host === f.host && i.port === f.port);
    if (s) s.found = true;
    else items.push({ host: f.host, port: f.port, name: f.info.name, found: true });
    const it = items.find((i) => i.host === f.host && i.port === f.port);
    it.lafvin = !!f.info.viaSelector && f.info.mode !== 'piro';
    it.kitName = f.info.mode === 'none' ? 'Piro apagado' : f.info.kitName;
  }
  $('#car-empty').classList.toggle('hidden', items.length > 0);
  for (const c of items) {
    const li = document.createElement('li');
    li.className = 'car-item' + (c.found ? ' found' : '') + (c.lafvin ? ' lafvin' : '');
    li.innerHTML = `
      <div class="ci-ico"><svg><use href="#i-car"/></svg></div>
      <div class="ci-main"><b></b><small></small></div>
      ${c.saved ? '<button class="ci-del" aria-label="Olvidar"><svg><use href="#i-close"/></svg></button>' : ''}
      <button class="btn primary">${c.lafvin ? 'Activar Piro' : 'Conectar'}</button>`;
    $('b', li).textContent = c.name || 'Piro';
    $('small', li).textContent = `${c.host}:${c.port}${c.lafvin ? ` · usando ${c.kitName || 'su programa original'}` : c.found ? ' · en línea' : ''}`;
    $('.btn', li).onclick = () => connectTo({ host: c.host, port: c.port, pin: c.pin || '' });
    const del = $('.ci-del', li);
    if (del) {
      del.onclick = () => {
        store.removeCar(c.host, c.port);
        renderCarList();
      };
    }
    list.appendChild(li);
  }
}

let scanCtrl = null;
async function runScan() {
  if (scanCtrl) {
    scanCtrl.abort();
    return;
  }
  scanCtrl = new AbortController();
  const btn = $('#btn-scan');
  $('span', btn).textContent = 'Detener';
  const bar = $('#scan-progress');
  const status = $('#scan-status');
  bar.classList.remove('hidden');
  status.classList.remove('hidden');
  status.textContent = 'Buscando carros en tu red…';
  const port = Number($('#in-port').value) || 8080;
  try {
    const res = await scanForCars({
      port,
      known: store.cars().map((c) => c.host),
      signal: scanCtrl.signal,
      onProgress: (p) => ($('div', bar).style.width = `${Math.round(p * 100)}%`),
      onFound: (f) => {
        foundCars.set(`${f.host}:${f.port}`, f);
        renderCarList();
        vibrate(30);
      },
    });
    status.textContent = res.length
      ? `Encontré ${res.length} carro${res.length > 1 ? 's' : ''}.`
      : 'No encontré ningún carro. Revisa que el carro esté encendido y conectado al mismo Wi-Fi o punto de acceso que el celular.';
  } finally {
    scanCtrl = null;
    $('span', btn).textContent = 'Buscar';
    setTimeout(() => bar.classList.add('hidden'), 600);
  }
}

$('#btn-scan').onclick = runScan;

$('#connect-form').onsubmit = (e) => {
  e.preventDefault();
  const host = $('#in-ip').value.trim();
  if (!isIp(host)) return toast('Escribe una IP válida, ej. 192.168.43.120', 'error');
  connectTo({ host, port: Number($('#in-port').value) || 8080, pin: $('#in-pin').value.trim() });
};

// ---------------------------------------------------------------------------
// Pantalla de control
// ---------------------------------------------------------------------------
let car = null;
let carState = null;
const prefs = store.prefs();
const cam = { pan: 90, tilt: 90, sentPan: null, sentTilt: null, limits: { pan: [0, 180, 90], tilt: [0, 180, 90] } };
const keys = new Set();
let lastDriveSent = { x: 0, y: 0 };
let tilt = { on: false, g: null, base: null };
let loopTimer = null;
let videoTimer = null;

const driveJoy = new Joystick($('#joy-drive'), {
  onMove: () => tickControls(true),
  onEnd: () => tickControls(true),
});
// Flechas de la cámara: mantener presionado = seguir moviendo
const camDir = { x: 0, y: 0 };
const DIRS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };
$$('#dpad [data-dir]').forEach((b) => {
  const [dx, dy] = DIRS[b.dataset.dir];
  const on = (e) => {
    e.preventDefault();
    b.setPointerCapture?.(e.pointerId);
    b.classList.add('pressed');
    camDir.x = dx;
    camDir.y = dy;
    vibrate(8);
  };
  const off = () => {
    if (!b.classList.contains('pressed')) return;
    b.classList.remove('pressed');
    if (camDir.x === dx && camDir.y === dy) camDir.x = camDir.y = 0;
  };
  b.addEventListener('pointerdown', on);
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => b.addEventListener(ev, off));
});

const SELECTOR_PORT = 8081;

function showDiag(text, host, port) {
  const d = $('#diag');
  if (!text) return d.classList.add('hidden');
  $('#diag-text').textContent = text;
  d.dataset.url = `http://${host}:${port}`;
  d.classList.remove('hidden');
}

$('#btn-open-browser').onclick = () => {
  const url = $('#diag').dataset.url;
  if (!url) return;
  // En el APK, Capacitor abre las direcciones externas en el navegador del celular
  if (isNative) window.location.href = url;
  else window.open(url, '_blank');
};

async function connectTo({ host, port, pin }) {
  const btn = $('#btn-connect');
  btn.disabled = true;
  btn.textContent = 'Conectando…';
  showDiag(null);
  try {
    let [{ info, error }, sel] = await Promise.all([Car.probeDetailed(host, port, 3500), Car.probeSelector(host, SELECTOR_PORT, 3500)]);

    // El carro está con su programa original (p. ej. LAFVIN) o Piro está apagado: ofrecer activar Piro
    if (!info && sel) {
      if (sel.mode === 'switching') return toast('El carro está cambiando de modo, espera unos segundos.', 'info', 3500);
      const kit = sel.kitName || 'el programa del kit';
      const ok =
        sel.mode === 'none'
          ? confirm(`Piro está apagado en ${sel.name}. ¿Encenderlo?`)
          : confirm(
              `${sel.name} está usando ${kit}.\n\n` +
                `¿Activar Piro? ${kit} se pausa mientras usas Piro. Para volver toca "Volver a ${kit}" en Ajustes, o apaga y prende el carro.`
            );
      if (!ok) return;
      btn.textContent = 'Activando Piro…';
      toast('Activando Piro… (unos 10 a 20 segundos)', 'info', 20000);
      try {
        await Car.setMode(host, SELECTOR_PORT, 'piro', pin);
      } catch (e) {
        showDiag(`No se pudo activar Piro: ${e.message}`, host, port);
        return toast('No se pudo activar Piro', 'error');
      }
      ({ info, error } = await Car.probeDetailed(host, port, 5000));
    }

    if (!info) {
      const why = sel
        ? `El selector responde pero Piro (puerto ${port}) ${error}.`
        : `${host}:${port} ${error}. Revisa la IP y que el celular y el carro estén en la misma red.`;
      showDiag(why + ' Toca "Probar en el navegador": si allá abre, avísame que el problema es de la app.', host, port);
      toast(`No encontré el carro en ${host}:${port}`, 'error', 3500);
      return;
    }
    if (info.needsPin && !pin) {
      toast('Este carro pide PIN. Escríbelo y vuelve a conectar.', 'error', 3500);
      $('#in-ip').value = host;
      $('#in-pin').focus();
      return;
    }
    store.saveCar({ host, port, pin, name: info.name });
    startControl({ host, port, pin, info });
  } finally {
    btn.disabled = false;
    btn.textContent = 'Conectar';
  }
}

function startControl({ host, port, pin, info }) {
  car?.close();
  car = new Car({ host, port, pin });
  carState = null;
  $('#car-name').textContent = info?.name || 'Piro';
  setStatus('connecting');
  showScreen('screen-control');
  history.pushState({ screen: 'control' }, '');

  car.addEventListener('status', (e) => {
    if (e.detail.connected) {
      setStatus('ok');
      startVideo();
    } else {
      setStatus('bad');
      if (e.detail.was) toast('Se perdió la conexión. Reintentando…', 'error');
    }
  });
  car.addEventListener('latency', (e) => setStatus('ok', e.detail));
  car.addEventListener('state', (e) => applyState(e.detail));
  car.addEventListener('tel', (e) => applyTelemetry(e.detail));
  car.addEventListener('toast', (e) => toast(e.detail.msg, e.detail.level));
  car.connect();

  // ¿Este carro tiene un programa original al que se pueda volver?
  const kitBtn = $('#btn-lafvin');
  kitBtn.classList.add('hidden');
  $('#kit-hint').classList.add('hidden');
  Car.probeSelector(host, SELECTOR_PORT, 2500).then((sel) => {
    if (!sel || !sel.hasKit) return;
    kitBtn.textContent = `Volver a ${sel.kitName}`;
    kitBtn.dataset.kit = sel.kitName;
    kitBtn.classList.remove('hidden');
    $('#kit-hint').textContent = `"Volver a ${sel.kitName}" deja el carro con su programa original. Apagar y prender el carro también lo devuelve, si está en modo compartido.`;
    $('#kit-hint').classList.remove('hidden');
  });

  clearInterval(loopTimer);
  loopTimer = setInterval(() => tickControls(false), 66);
}

function stopControl() {
  clearInterval(loopTimer);
  clearTimeout(videoTimer);
  loopTimer = null;
  car?.close();
  car = null;
  const img = $('#video');
  img.removeAttribute('src');
  img.src = 'data:,';
  closeSheets();
  setTilt(false);
  showScreen('screen-connect');
  renderCarList();
}

$('#btn-back').onclick = () => history.back();
window.addEventListener('popstate', () => {
  if ($('#screen-control').classList.contains('active')) stopControl();
});

function setStatus(kind, latency) {
  const dot = $('#status-dot');
  dot.className = 'dot ' + (kind === 'ok' ? 'ok' : kind === 'bad' ? 'bad' : '');
  $('#status-text').textContent =
    kind === 'ok' ? (latency != null ? `Conectado · ${latency} ms` : 'Conectado') : kind === 'bad' ? 'Sin conexión' : 'Conectando…';
}

// ---------- Video ----------
function startVideo() {
  const img = $('#video');
  const empty = $('#video-empty');
  clearTimeout(videoTimer);
  if (carState && !carState.camera?.available) {
    empty.classList.remove('hidden');
    $('#video-empty-text').textContent = 'El carro no tiene cámara disponible';
    return;
  }
  empty.classList.remove('hidden');
  $('#video-empty-text').textContent = 'Conectando cámara…';
  img.onerror = () => {
    if (!car) return;
    empty.classList.remove('hidden');
    $('#video-empty-text').textContent = 'Sin video, reintentando…';
    videoTimer = setTimeout(startVideo, 2500);
  };
  img.src = car.streamUrl;
  // con MJPEG el evento load no es fiable: revisamos si ya llegó una imagen
  const check = () => {
    if (!car) return;
    if (img.naturalWidth > 0) empty.classList.add('hidden');
    else videoTimer = setTimeout(check, 400);
  };
  check();
}

// ---------- Estado del carro ----------
function applyState(s) {
  const first = !carState;
  carState = s;
  $('#car-name').textContent = s.name + (s.sim ? ' (simulación)' : '');
  $$('#speed-menu button').forEach((b) => b.classList.toggle('active', Number(b.dataset.speed) === s.speedLevel));
  $('#speed-label').textContent = SPEED_NAMES[s.speedLevel] || `Nivel ${s.speedLevel}`;
  // lo que el carro no tiene, no se muestra
  $('[data-mode="light"]').classList.toggle('hidden', !s.hw?.adc && !s.sim);
  const hasCam = s.servoLimits && Object.keys(s.servoLimits).length > 0;
  $('#dpad').classList.toggle('hidden', !hasCam);
  $$('[data-calib="swapCam"], [data-calib="invertPan"], [data-calib="invertTilt"]').forEach((i) => i.closest('label').classList.toggle('hidden', !hasCam));
  if (s.calib) {
    $('.wheels').classList.toggle('hidden', s.calib.wheels === 2);
    $('.wheels').previousElementSibling.classList.toggle('hidden', s.calib.wheels === 2);
    $$('[data-calib]').forEach((i) => (i.checked = !!s.calib[i.dataset.calib]));
    if (resetCamOnState && s.servos) {
      cam.pan = s.servos.pan ?? 90;
      cam.tilt = s.servos.tilt ?? 90;
      cam.sentPan = Math.round(cam.pan);
      cam.sentTilt = Math.round(cam.tilt);
      resetCamOnState = false;
    }
  }
  $$('#modes .mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === s.mode));
  $('#tg-safety').classList.toggle('active', !!s.safety);
  $$('#led-modes button').forEach((b) => b.classList.toggle('active', b.dataset.led === s.leds.mode));
  $$('.swatch[data-color]').forEach((b) => b.classList.toggle('active', b.dataset.color.toLowerCase() === s.leds.color.toLowerCase()));
  $('#in-bright').value = Math.round(s.leds.brightness * 100);
  $('#bright-val').textContent = `${Math.round(s.leds.brightness * 100)}%`;
  $$('#quality-seg button').forEach((b) => b.classList.toggle('active', b.dataset.q === s.camera?.profile));
  const auto = s.mode !== 'manual';
  driveJoy.setEnabled(!auto);
  // STOP solo hace falta en los modos automáticos (en Manual basta con soltar el joystick)
  $('#btn-stop').classList.toggle('manual-hidden', !auto);
  if (s.servoLimits) cam.limits = s.servoLimits;
  if (first && s.servos) {
    cam.pan = s.servos.pan ?? 90;
    cam.tilt = s.servos.tilt ?? 90;
  }
  if (first && !s.camera?.available) startVideo(); // muestra el aviso de "sin cámara"
  const hw = s.hw || {};
  const names = { motors: 'Motores', leds: 'LEDs', adc: 'Batería/ADC', oled: 'Pantalla OLED', gpio: 'Sensores GPIO', wifi: 'Wi-Fi (nmcli)' };
  $('#hw-info').innerHTML = Object.entries(names)
    .map(([k, label]) => `<span class="${hw[k] ? 'ok' : 'no'}">${label}</span>`)
    .join('') + `<span>v${s.version}</span>` + (s.profile ? `<span>${s.profile}</span>` : '');
  $('#banner').classList.toggle('hidden', !s.lowBattery);
  if (s.lowBattery) $('#banner').textContent = 'Batería baja: motores desactivados';
}

function applyTelemetry(t) {
  const b = t.battery || {};
  const chip = $('#chip-battery');
  if (b.pct != null) {
    $('#batt-text').textContent = `${b.pct}% · ${b.volts.toFixed(1)}V`;
    const fill = $('#batt-fill');
    fill.style.width = `${b.pct}%`;
    fill.style.background = b.pct < 20 ? 'var(--bad)' : b.pct < 45 ? 'var(--warn)' : 'var(--ok)';
    chip.classList.toggle('bad', b.pct < 15);
  } else {
    $('#batt-text').textContent = '--';
  }
  const d = t.distance;
  $('#dist-text').textContent = d != null ? `${Math.round(d)} cm` : '--';
  $('#chip-dist').classList.toggle('warn', d != null && d < 40 && d >= 20);
  $('#chip-dist').classList.toggle('bad', d != null && d < 20);
  const ring = $('#dist-ring');
  const moving = t.motors && (t.motors[0] + t.motors[1]) / 2 > 0.05;
  ring.classList.toggle('hidden', d == null);
  ring.classList.toggle('near', d != null && d < 40 && d >= 20 && moving);
  ring.classList.toggle('danger', d != null && d < 20);
  $('#fps-text').textContent = t.fps ?? '--';
  $('#temp-text').textContent = t.cpuTemp != null ? `${Math.round(t.cpuTemp)}°` : '--';
}

// ---------- Bucle de controles (15 veces por segundo) ----------
let lastTick = performance.now();
let lastSendAt = 0;
function tickControls(immediate) {
  if (!car) return;
  const now = performance.now();
  const dt = Math.min(0.2, (now - lastTick) / 1000);
  if (!immediate) lastTick = now;

  // --- manejo ---
  let x = 0;
  let y = 0;
  let source = null;
  const gp = readGamepad();
  if (driveJoy.active) {
    x = driveJoy.x;
    y = driveJoy.y;
    source = 'touch';
  } else if (tilt.on && tilt.g) {
    [x, y] = tiltValues();
    source = 'tilt';
  } else if (gp && (Math.abs(gp.lx) > 0.12 || Math.abs(gp.ly) > 0.12)) {
    x = gp.lx;
    y = -gp.ly;
    source = 'pad';
  } else if (keys.size) {
    y = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
    x = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
    source = 'keys';
  }
  if (source && source !== 'touch') driveJoy.show(x, y);
  else if (!source && !driveJoy.active) driveJoy.show(0, 0);
  x *= (Number(prefs.turn) || 75) / 100;
  if (source === 'touch') x *= 1 - 0.35 * Math.abs(y); // giros más suaves mientras avanza
  const moving = Math.abs(x) > 0.02 || Math.abs(y) > 0.02;
  const wasMoving = Math.abs(lastDriveSent.x) > 0.02 || Math.abs(lastDriveSent.y) > 0.02;
  if (carState?.mode === 'manual' && (moving || wasMoving)) {
    if (immediate && moving && now - lastSendAt < 45) return; // no saturar la red
    lastSendAt = now;
    const q = (v) => Math.round(v * 100) / 100;
    car.send({ t: 'drive', x: q(x), y: q(y) });
    lastDriveSent = { x, y };
  }
  if (immediate) return;

  // --- cámara (control por velocidad: mantener = seguir girando) ---
  let cx = camDir.x;
  let cy = camDir.y;
  const pressing = cx !== 0 || cy !== 0;
  if (!pressing && gp) {
    cx = Math.abs(gp.rx) > 0.15 ? gp.rx : 0;
    cy = Math.abs(gp.ry) > 0.15 ? -gp.ry : 0;
  }
  if (!pressing && keys.size) {
    cx = (keys.has('arrowright') ? 1 : 0) - (keys.has('arrowleft') ? 1 : 0) || cx;
    cy = (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0) || cy;
  }
  if (carState?.calib?.invertPan) cx = -cx;
  if (carState?.calib?.invertTilt) cy = -cy;
  const rate = 90; // grados por segundo a tope
  const [pmin, pmax] = cam.limits.pan || [0, 180];
  const [tmin, tmax] = cam.limits.tilt || [0, 180];
  cam.pan = Math.min(pmax, Math.max(pmin, cam.pan + cx * rate * dt));
  cam.tilt = Math.min(tmax, Math.max(tmin, cam.tilt + cy * rate * dt));
  const rp = Math.round(cam.pan);
  const rt = Math.round(cam.tilt);
  if (rp !== cam.sentPan || rt !== cam.sentTilt) {
    if (car.send({ t: 'servo', angles: { pan: rp, tilt: rt } })) {
      cam.sentPan = rp;
      cam.sentTilt = rt;
    }
  }
}

// ---------- Control Bluetooth (Gamepad API) ----------
const gpPrev = {};
function readGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const p = [...pads].find(Boolean);
  if (!p) return null;
  const pressed = (i) => !!p.buttons[i]?.pressed;
  const edge = (i) => {
    const now = pressed(i);
    const was = gpPrev[i];
    gpPrev[i] = now;
    return now && !was;
  };
  if (edge(0)) car?.send({ t: 'horn', on: true });
  if (!pressed(0) && gpPrev.hornOn) car?.send({ t: 'horn', on: false });
  gpPrev.hornOn = pressed(0);
  if (edge(1)) doStop();
  if (edge(4)) changeSpeed(-1);
  if (edge(5)) changeSpeed(1);
  return { lx: p.axes[0] || 0, ly: p.axes[1] || 0, rx: p.axes[2] || 0, ry: p.axes[3] || 0 };
}

// ---------- Manejo por inclinación ----------
function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null) return;
  const a = ((screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180;
  // gravedad en coordenadas de la pantalla
  const sx = g.x * Math.cos(a) - g.y * Math.sin(a);
  const sy = g.x * Math.sin(a) + g.y * Math.cos(a);
  tilt.g = { roll: Math.atan2(sx, Math.hypot(sy, g.z)), pitch: Math.atan2(g.z, sy) };
  if (!tilt.base) tilt.base = { ...tilt.g };
}
function tiltValues() {
  const max = (25 * Math.PI) / 180;
  const dz = (4 * Math.PI) / 180;
  const f = (v) => (Math.abs(v) < dz ? 0 : Math.max(-1, Math.min(1, (v - Math.sign(v) * dz) / (max - dz))));
  const steer = -f(tilt.g.roll - tilt.base.roll);
  const throttle = f(tilt.g.pitch - tilt.base.pitch);
  return [steer, throttle];
}
function setTilt(on) {
  tilt.on = on;
  tilt.base = null;
  tilt.g = null;
  $('#tg-tilt').classList.toggle('active', on);
  if (on) {
    window.addEventListener('devicemotion', onMotion);
    toast('Inclinación activada: sostén el celular cómodo, esa es la posición "quieto".');
  } else {
    window.removeEventListener('devicemotion', onMotion);
  }
}

// ---------- Botones ----------
function changeSpeed(delta) {
  const max = carState?.speedLevels ?? 3;
  const cur = carState?.speedLevel ?? 2;
  const next = Math.max(1, Math.min(max, cur + delta));
  car?.send({ t: 'speed', level: next });
}

function doStop() {
  vibrate(40);
  car?.send({ t: 'stop' });
  lastDriveSent = { x: 0, y: 0 };
}

const SPEED_NAMES = { 1: 'Lento', 2: 'Normal', 3: 'Rápido' };
const speedMenu = $('#speed-menu');
$('#btn-speed').onclick = (e) => {
  e.stopPropagation();
  vibrate();
  speedMenu.classList.toggle('hidden');
};
document.addEventListener('pointerdown', (e) => {
  if (!speedMenu.contains(e.target) && e.target.closest('#btn-speed') === null) speedMenu.classList.add('hidden');
});
$$('#speed-menu button').forEach((b) => {
  b.onclick = () => {
    vibrate();
    car?.send({ t: 'speed', level: Number(b.dataset.speed) });
    speedMenu.classList.add('hidden');
  };
});

// Calibración (se guarda en el carro)
let resetCamOnState = false;
$$('[data-calib]').forEach((input) => {
  input.onchange = () => {
    vibrate();
    resetCamOnState = true;
    car?.send({ t: 'calib', [input.dataset.calib]: input.checked });
    toast('Calibración guardada en el carro');
  };
});
$$('#modes .mode').forEach((b) => {
  b.onclick = () => {
    vibrate();
    car?.send({ t: 'mode', name: b.dataset.mode });
  };
});
$('#btn-stop').onclick = doStop;
$('#tg-safety').onclick = () => {
  vibrate();
  car?.send({ t: 'safety', on: !carState?.safety });
};
$('#tg-tilt').onclick = () => {
  vibrate();
  setTilt(!tilt.on);
};
$('#btn-cam-center').onclick = () => {
  vibrate();
  cam.pan = cam.limits.pan?.[2] ?? 90;
  cam.tilt = cam.limits.tilt?.[2] ?? 90;
  car?.send({ t: 'servoHome' });
  cam.sentPan = Math.round(cam.pan);
  cam.sentTilt = Math.round(cam.tilt);
};

const horn = $('#btn-horn');
const hornOn = (e) => {
  e.preventDefault();
  horn.classList.add('on');
  vibrate(20);
  car?.send({ t: 'horn', on: true });
};
const hornOff = () => {
  if (!horn.classList.contains('on')) return;
  horn.classList.remove('on');
  car?.send({ t: 'horn', on: false });
};
horn.addEventListener('pointerdown', hornOn);
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => horn.addEventListener(ev, hornOff));

$('#btn-shot').onclick = async () => {
  if (!car) return;
  vibrate();
  try {
    const res = await fetch(car.url('/snapshot.jpg'), { cache: 'no-store' });
    if (!res.ok) throw new Error('aún no hay imagen');
    const blob = await res.blob();
    const name = `pirover_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.jpg`;
    const where = await saveImage(blob, name);
    toast(`Captura guardada en ${where}`);
  } catch (e) {
    toast(`No se pudo tomar la captura: ${e.message}`, 'error');
  }
};

// ---------- Paneles ----------
function openSheet(id) {
  closeSheets();
  $(id).classList.add('open');
  $('#scrim').classList.add('show');
}
function closeSheets() {
  $$('.sheet').forEach((s) => s.classList.remove('open'));
  $('#scrim').classList.remove('show');
}
$('#scrim').onclick = closeSheets;
$$('[data-close]').forEach((b) => (b.onclick = closeSheets));
$('#btn-lights').onclick = () => openSheet('#sheet-lights');
$('#btn-settings').onclick = () => {
  openSheet('#sheet-settings');
  loadWifi();
};

// Luces
const COLORS = ['#00aaff', '#ffffff', '#ff2a2a', '#ff8800', '#ffe600', '#22ff55', '#a040ff', '#ff3ec8'];
const sw = $('#swatches');
for (const c of COLORS) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.style.background = c;
  b.dataset.color = c;
  b.onclick = () => sendLed({ color: c, mode: ['off', 'rainbow', 'fire', 'police', 'radar', 'battery', 'signals'].includes(carState?.leds.mode) ? 'solid' : undefined });
  sw.appendChild(b);
}
// Barra de color propia (el selector de color del sistema no funciona dentro de la app en Android)
function hueToHex(h) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return '#' + [f(5), f(3), f(1)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
const hue = $('#in-hue');
let hueT;
hue.oninput = () => {
  const c = hueToHex(Number(hue.value));
  hue.style.setProperty('--thumb', c);
  clearTimeout(hueT);
  hueT = setTimeout(() => sendLed({ color: c, mode: ['off', 'rainbow', 'fire', 'police', 'radar', 'battery', 'signals'].includes(carState?.leds.mode) ? 'solid' : undefined }), 50);
};
hue.style.setProperty('--thumb', hueToHex(Number(hue.value)));

function sendLed(patch) {
  vibrate();
  const cur = carState?.leds ?? { mode: 'solid', color: '#00aaff', brightness: 0.6 };
  const msg = { t: 'led', mode: patch.mode ?? cur.mode, color: patch.color ?? cur.color, brightness: patch.brightness ?? cur.brightness };
  if (patch.color) store.setPref('ledColor', patch.color);
  car?.send(msg);
}
$$('#led-modes button').forEach((b) => (b.onclick = () => sendLed({ mode: b.dataset.led })));
let brightT;
$('#in-bright').oninput = (e) => {
  $('#bright-val').textContent = `${e.target.value}%`;
  clearTimeout(brightT);
  brightT = setTimeout(() => sendLed({ brightness: Number(e.target.value) / 100 }), 60);
};

// Ajustes
$$('#quality-seg button').forEach((b) => (b.onclick = () => car?.send({ t: 'camera', profile: b.dataset.q })));
$('#opt-vibrate').checked = prefs.vibrate !== false;
$('#opt-vibrate').onchange = (e) => store.setPref('vibrate', (prefs.vibrate = e.target.checked));
$('#opt-turn').value = prefs.turn;
$('#opt-turn').oninput = (e) => store.setPref('turn', (prefs.turn = Number(e.target.value)));

async function loadWifi() {
  const ul = $('#wifi-list');
  if (!car) return;
  ul.innerHTML = '<li><span class="muted">Cargando redes guardadas…</span></li>';
  try {
    const { networks } = await car.api('/api/wifi');
    ul.innerHTML = '';
    if (!networks.length) ul.innerHTML = '<li><span class="muted">No hay redes guardadas</span></li>';
    for (const n of networks) {
      const li = document.createElement('li');
      li.innerHTML = '<svg><use href="#i-wifi"/></svg><span></span><small></small><button aria-label="Borrar"><svg><use href="#i-close"/></svg></button>';
      $('span', li).textContent = n.ssid;
      $('small', li).textContent = n.active ? 'conectado' : '';
      $('button', li).onclick = async () => {
        if (n.active && !confirm(`El carro está conectado a "${n.ssid}". Si la borras puede desconectarse. ¿Seguir?`)) return;
        try {
          await car.api(`/api/wifi?name=${encodeURIComponent(n.name)}`, { method: 'DELETE' });
          loadWifi();
        } catch (e) {
          toast(e.message, 'error');
        }
      };
      ul.appendChild(li);
    }
  } catch (e) {
    ul.innerHTML = '';
    const li = document.createElement('li');
    li.innerHTML = '<span class="muted"></span>';
    $('span', li).textContent = `No se pudo leer: ${e.message}`;
    ul.appendChild(li);
  }
}

$('#btn-wifi-scan').onclick = async () => {
  if (!car) return;
  toast('Buscando redes desde el carro…');
  try {
    const { networks } = await car.api('/api/wifi/scan', { timeout: 25000 });
    $('#wifi-scan-list').innerHTML = networks.map((n) => `<option value="${n.ssid.replace(/"/g, '&quot;')}">${n.signal}%</option>`).join('');
    toast(`${networks.length} redes encontradas: toca el campo del nombre para elegir`);
    $('#wifi-ssid').focus();
  } catch (e) {
    toast(e.message, 'error');
  }
};

$('#wifi-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!car) return;
  const body = { ssid: $('#wifi-ssid').value.trim(), password: $('#wifi-pass').value, connectNow: $('#wifi-now').checked };
  try {
    await car.api('/api/wifi', { method: 'POST', body });
    toast(body.connectNow ? 'Guardada. El carro se cambiará de red ahora.' : 'Red guardada en el carro');
    $('#wifi-pass').value = '';
    loadWifi();
  } catch (err) {
    toast(err.message, 'error', 3500);
  }
};

async function system(action, question) {
  if (!car || !confirm(question)) return;
  try {
    await car.api('/api/system', { method: 'POST', body: { action } });
    toast(action === 'reboot' ? 'Reiniciando el carro…' : 'Apagando el carro… espera 20 s antes de quitar la batería');
  } catch (e) {
    toast(e.message, 'error');
  }
}
$('#btn-lafvin').onclick = async () => {
  if (!car) return;
  const kit = $('#btn-lafvin').dataset.kit || 'el programa del kit';
  if (!confirm(`¿Volver a ${kit}? La app Piro se desconectará del carro.`)) return;
  const { host, pin } = car;
  toast(`Volviendo a ${kit}…`, 'info', 20000);
  try {
    const r = await Car.setMode(host, SELECTOR_PORT, 'lafvin', pin);
    history.back();
    toast(r.rebooting ? `El carro se está reiniciando: en un minuto queda con ${kit}.` : `Listo: el carro volvió a ${kit}.`, 'info', 5000);
  } catch (e) {
    toast(`No se pudo: ${e.message}. Apaga y prende el carro para volver a ${kit}.`, 'error', 6000);
  }
};

$('#btn-reboot').onclick = () => system('reboot', '¿Reiniciar la Raspberry del carro?');
$('#btn-poweroff').onclick = () => system('shutdown', '¿Apagar la Raspberry del carro?');

// ---------- Teclado (para probar en el PC) ----------
const KEYMAP = { w: 'w', a: 'a', s: 's', d: 'd', arrowup: 'arrowup', arrowdown: 'arrowdown', arrowleft: 'arrowleft', arrowright: 'arrowright' };
window.addEventListener('keydown', (e) => {
  if (!car || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (KEYMAP[k]) {
    keys.add(KEYMAP[k]);
    e.preventDefault();
  } else if (k === ' ' && !e.repeat) car.send({ t: 'horn', on: true });
  else if (['1', '2', '3'].includes(k)) car.send({ t: 'speed', level: Number(k) });
  else if (k === 'escape') doStop();
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (KEYMAP[k]) keys.delete(KEYMAP[k]);
  else if (k === ' ') car?.send({ t: 'horn', on: false });
});
window.addEventListener('blur', () => keys.clear());

// ---------------------------------------------------------------------------
// Inicio
// ---------------------------------------------------------------------------
history.replaceState({ screen: 'connect' }, '');
const last = store.cars()[0];
if (last) {
  $('#in-ip').value = last.host;
  $('#in-port').value = last.port;
  $('#in-pin').value = last.pin || '';
}
renderCarList();

// Si esta página la sirve el propio carro (abierta en un navegador), conectar directo
if (!isNative && /^\d+\.\d+\.\d+\.\d+$|\.local$/.test(location.hostname) && location.port) {
  Car.probe(location.hostname, Number(location.port)).then((info) => {
    if (info) connectTo({ host: location.hostname, port: Number(location.port), pin: store.cars().find((c) => c.host === location.hostname)?.pin || '' });
  });
}
