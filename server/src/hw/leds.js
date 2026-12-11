import fs from 'node:fs';
import { hexToRgb, hsvToRgb, log } from '../util.js';

export const LED_MODES = ['off', 'solid', 'rainbow', 'breathe', 'police', 'chase', 'signals', 'scanner', 'strobe', 'twinkle', 'fire', 'wave', 'heartbeat', 'radar', 'battery'];
const ANIMATED = LED_MODES.filter((m) => !['off', 'solid'].includes(m));

/**
 * Tira de LEDs WS2812.
 *  - driver "spi": usa /dev/spidev0.0 (MOSI, GPIO10). Funciona en Pi 3, 4 y 5.
 *  - driver "ws281x": usa GPIO18 con rpi-ws281x-native (solo Pi 3/4).
 */
export class Leds {
  constructor(cfg) {
    this.cfg = cfg;
    this.count = cfg.count ?? 8;
    this.mode = 'off';
    this.color = '#00aaff';
    this.brightness = 0.6;
    this.backend = null;
    this.timer = null;
    this.frame = 0;
    this.drive = { left: 0, right: 0 };
    this.braking = false;
    this.sparkle = [];
    this.sensors = { distance: null, battery: null };
  }

  /** Datos para los modos Radar y Batería. */
  setSensors(distance, batteryPct) {
    this.sensors = { distance, battery: batteryPct };
  }

  async init(sim) {
    if (sim) return;
    try {
      if (this.cfg.driver === 'ws281x') {
        const mod = await import('rpi-ws281x-native');
        const ws281x = mod.default ?? mod;
        const channel = ws281x(this.count, { gpio: this.cfg.gpio ?? 18, stripType: 'ws2812' });
        this.backend = {
          show: (px) => {
            px.forEach(([r, g, b], i) => (channel.array[i] = (r << 16) | (g << 8) | b));
            ws281x.render();
          },
        };
      } else {
        const dev = `/dev/spidev${this.cfg.spiBus ?? 0}.${this.cfg.spiDevice ?? 0}`;
        if (!fs.existsSync(dev)) {
          log.warn(`No existe ${dev}. Activa SPI con: sudo raspi-config nonint do_spi 0`);
          return;
        }
        const mod = await import('spi-device');
        const spi = mod.default ?? mod;
        const speedHz = 6_400_000;
        const device = spi.openSync(this.cfg.spiBus ?? 0, this.cfg.spiDevice ?? 0, { mode: 0, maxSpeedHz: speedHz });
        this.backend = {
          show: (px) => {
            const buf = encodeSpi(px, this.cfg.order ?? 'GRB');
            device.transferSync([{ sendBuffer: buf, byteLength: buf.length, speedHz }]);
          },
        };
      }
      log.info(`LEDs: ${this.count} con driver ${this.cfg.driver}`);
    } catch (e) {
      log.warn('LEDs no disponibles:', e.message);
      this.backend = null;
    }
  }

  setMode(mode, color, brightness) {
    if (LED_MODES.includes(mode)) this.mode = mode;
    if (color) this.color = color;
    if (brightness != null) this.brightness = Math.min(1, Math.max(0, Number(brightness)));
    clearInterval(this.timer);
    this.timer = null;
    if (ANIMATED.includes(this.mode)) {
      this.timer = setInterval(() => this.render(), 40);
    }
    this.render();
  }

  setDrive(left, right) {
    const wasMoving = Math.abs(this.drive.left) + Math.abs(this.drive.right) > 0.05;
    const nowMoving = Math.abs(left) + Math.abs(right) > 0.05;
    if (wasMoving && !nowMoving) this.brakeUntil = Date.now() + 800;
    this.drive = { left, right };
  }

  render() {
    this.frame++;
    const n = this.count;
    const f = this.frame;
    const base = hexToRgb(this.color);
    let px = new Array(n).fill([0, 0, 0]);
    switch (this.mode) {
      case 'solid':
        px = px.map(() => base);
        break;
      case 'rainbow':
        px = px.map((_, i) => hsvToRgb(f * 6 + (i * 360) / n));
        break;
      case 'breathe': {
        const k = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(f / 8));
        px = px.map(() => base.map((c) => c * k));
        break;
      }
      case 'police': {
        // rojo a la izquierda, azul a la derecha, alternando con destellos
        const phase = Math.floor(f / 3) % 6;
        const redOn = phase === 0 || phase === 2;
        const blueOn = phase === 3 || phase === 5;
        px = px.map((_, i) => (i < n / 2 ? (redOn ? [255, 0, 0] : [0, 0, 0]) : blueOn ? [0, 0, 255] : [0, 0, 0]));
        break;
      }
      case 'chase': {
        const pos = Math.floor(f / 2) % n;
        px = px.map((_, i) => {
          const d = (i - pos + n) % n;
          const k = d === 0 ? 1 : d === n - 1 ? 0.35 : d === n - 2 ? 0.1 : 0;
          return base.map((c) => c * k);
        });
        break;
      }
      case 'signals': {
        // Luces "inteligentes": blancas al avanzar, rojas al frenar/retroceder,
        // intermitentes ámbar hacia el lado del giro.
        const { left, right } = this.drive;
        const fwd = (left + right) / 2;
        const turn = left - right;
        const blink = Math.floor(f / 6) % 2 === 0;
        const half = Math.floor(n / 2);
        px = px.map((_, i) => {
          const isLeft = i < half;
          if (Math.abs(turn) > 0.4 && blink && (turn < 0 ? isLeft : !isLeft)) return [255, 140, 0];
          if (fwd < -0.05 || (this.brakeUntil && Date.now() < this.brakeUntil)) return [255, 0, 0];
          if (fwd > 0.05) return [255, 255, 255];
          return [40, 40, 40];
        });
        break;
      }
      case 'scanner': {
        // luz que va y vuelve, con estela
        const span = Math.max(1, n - 1);
        const t = (f / 3) % (2 * span);
        const pos = t <= span ? t : 2 * span - t;
        px = px.map((_, i) => {
          const k = Math.max(0, 1 - Math.abs(i - pos) / 1.6);
          return base.map((c) => c * k * k);
        });
        break;
      }
      case 'strobe':
        px = px.map(() => (f % 5 === 0 ? base : [0, 0, 0]));
        break;
      case 'twinkle': {
        if (this.sparkle.length !== n) this.sparkle = new Array(n).fill(0);
        this.sparkle = this.sparkle.map((v) => v * 0.82);
        if (Math.random() < 0.35) this.sparkle[Math.floor(Math.random() * n)] = 1;
        px = this.sparkle.map((k) => base.map((c) => c * k));
        break;
      }
      case 'fire':
        px = px.map(() => {
          const k = 0.45 + Math.random() * 0.55;
          return [255 * k, (40 + Math.random() * 90) * k, 0];
        });
        break;
      case 'wave':
        px = px.map((_, i) => ((i + Math.floor(f / 3)) % 3 === 0 ? base : base.map((c) => c * 0.08)));
        break;
      case 'heartbeat': {
        const t = f % 30; // ~1,2 s por latido
        const k = t < 3 ? 1 : t < 6 ? 0.25 : t < 9 ? 0.85 : Math.max(0.05, 0.85 - (t - 9) * 0.06);
        px = px.map(() => base.map((c) => c * k));
        break;
      }
      case 'radar': {
        // verde lejos, amarillo a media distancia, rojo cerca; más LEDs cuanto más cerca
        const d = this.sensors.distance;
        if (d == null) {
          px = px.map((_, i) => (i === Math.floor(f / 4) % n ? [0, 60, 0] : [0, 0, 0]));
          break;
        }
        const near = Math.min(1, Math.max(0, (100 - d) / 85)); // 0 = 100 cm o más, 1 = 15 cm
        const lit = Math.max(1, Math.round(near * n));
        const color = d < 20 ? [255, 0, 0] : d < 50 ? [255, 160, 0] : [0, 255, 40];
        const blinkOff = d < 15 && Math.floor(f / 2) % 2 === 0;
        const mid = (n - 1) / 2;
        px = px.map((_, i) => (!blinkOff && Math.abs(i - mid) < lit / 2 ? color : [0, 0, 0]));
        break;
      }
      case 'battery': {
        const p = this.sensors.battery;
        if (p == null) {
          px = px.map(() => (Math.floor(f / 10) % 2 ? [40, 40, 40] : [0, 0, 0]));
          break;
        }
        const lit = Math.max(1, Math.round((p / 100) * n));
        const color = p < 20 ? [255, 0, 0] : p < 50 ? [255, 160, 0] : [0, 255, 40];
        px = px.map((_, i) => (i < lit ? color : [0, 0, 0]));
        break;
      }
      default:
        break;
    }
    const b = this.brightness;
    this.pixels = px.map((c) => c.map((v) => Math.round(v * b)));
    try {
      this.backend?.show(this.pixels);
    } catch (e) {
      log.warn('LEDs:', e.message);
    }
  }

  get state() {
    return { mode: this.mode, color: this.color, brightness: this.brightness };
  }

  off() {
    clearInterval(this.timer);
    this.mode = 'off';
    this.render();
  }
}

/** Cada bit del WS2812 se convierte en un byte SPI a 6,4 MHz. */
function encodeSpi(pixels, order) {
  const pad = 64;
  const out = Buffer.alloc(pad + pixels.length * 24 + pad);
  let o = pad;
  for (const [r, g, b] of pixels) {
    const map = { R: r, G: g, B: b };
    for (const ch of order) {
      const v = map[ch] & 0xff;
      for (let bit = 7; bit >= 0; bit--) out[o++] = (v >> bit) & 1 ? 0xf8 : 0xc0;
    }
  }
  return out;
}
