import { sleep } from '../util.js';

/** Bocina (buzzer activo). */
export class Buzzer {
  constructor(gpio, cfg) {
    this.gpio = gpio;
    this.cfg = cfg;
    this.on = false;
    this.busy = false;
  }

  async set(on) {
    this.on = !!on;
    const level = this.cfg.activeHigh === false ? !this.on : this.on;
    await this.gpio.write(this.cfg.pin, level);
  }

  /** Secuencia de pitidos: [ms encendido, ms apagado, ...] */
  async pattern(seq) {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let i = 0; i < seq.length; i++) {
        await this.set(i % 2 === 0);
        await sleep(seq[i]);
      }
    } finally {
      await this.set(false);
      this.busy = false;
    }
  }
}

/** Sensor ultrasónico HC-SR04 con marcas de tiempo del kernel. */
export class Ultrasonic {
  constructor(gpio, cfg) {
    this.gpio = gpio;
    this.cfg = cfg;
    this.distance = null; // cm
    this.riseTs = null;
    this.pending = null;
    gpio.onEdge((pin, value, ts) => {
      if (pin !== cfg.echo) return;
      if (value === 1) this.riseTs = ts;
      else if (this.riseTs != null) {
        const cm = ((ts - this.riseTs) * 34300) / 2;
        this.riseTs = null;
        if (this.pending) this.pending(cm);
      }
    });
  }

  async init() {
    await this.gpio.write(this.cfg.trigger, 0);
  }

  measure(timeoutMs = 80) {
    if (this.gpio.sim) {
      const t = Date.now() / 1000;
      this.distance = Math.round(60 + 40 * Math.sin(t / 3));
      return Promise.resolve(this.distance);
    }
    if (!this.gpio.hasGpiod) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending = null;
        resolve(this.distance);
      }, timeoutMs);
      this.pending = (cm) => {
        clearTimeout(timer);
        this.pending = null;
        // lecturas válidas del HC-SR04: 2 cm a 400 cm
        if (cm >= 2 && cm <= 400) this.distance = Math.round(cm * 10) / 10;
        resolve(this.distance);
      };
      this.gpio.pulse(this.cfg.trigger);
    });
  }
}

/** Tres sensores infrarrojos de seguimiento de línea. */
export class LineSensors {
  constructor(gpio, cfg) {
    this.gpio = gpio;
    this.cfg = cfg;
  }

  get pins() {
    return [this.cfg.left, this.cfg.center, this.cfg.right];
  }

  /** [izquierda, centro, derecha] con 1 = línea detectada */
  read() {
    if (this.gpio.sim) return [0, 1, 0];
    return this.pins.map((p) => {
      const v = this.gpio.get(p);
      return this.cfg.activeHigh === false ? 1 - v : v;
    });
  }
}
