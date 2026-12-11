import { Motors } from './motors.js';
import { HwPwm } from './hwpwm.js';
import { log } from '../util.js';

/**
 * Motores con un puente H conectado directo a la Raspberry (perfil "genérico").
 * Un canal por lado: en un 4WD se conectan los dos motores de cada lado en paralelo.
 *
 *  - tb6612 / l298n: IN1 e IN2 dan la dirección y PWM (o ENA/ENB) la velocidad.
 *  - drv8833: no tiene pin de velocidad; el PWM va a IN1 e IN2 da la dirección.
 *
 * El PWM sale por hardware en GPIO12 y GPIO13, así que funciona igual en Pi 3, 4 y 5.
 */
export class HBridgeMotors extends Motors {
  constructor(gpio, cfg, hb, sim) {
    super(null, cfg);
    this.gpio = gpio;
    this.hb = hb;
    this.type = (hb.type || 'tb6612').toLowerCase();
    this.simMode = sim;
    this.lastDir = { left: null, right: null };
    this.pwm = {};
    if (!sim) {
      for (const side of ['left', 'right']) this.pwm[side] = new HwPwm(hb[side].pwm, hb.pwmFrequency ?? 1000);
    }
  }

  get sim() {
    return this.simMode;
  }

  get wheelCount() {
    return 2;
  }

  get ready() {
    return !this.sim && this.pwm.left?.ok && this.pwm.right?.ok;
  }

  async init() {
    if (this.sim) return;
    if (this.hb.standby != null) await this.gpio.write(this.hb.standby, 1); // TB6612: sacar del modo reposo
    for (const side of ['left', 'right']) {
      const s = this.hb[side];
      if (s.in1 != null) await this.gpio.write(s.in1, 0);
      if (s.in2 != null) await this.gpio.write(s.in2, 0);
    }
    log.info(`Motores: puente H ${this.type.toUpperCase()} (${this.ready ? 'PWM listo' : 'sin PWM: revisa el overlay y reinicia'})`);
  }

  output(dl, dr) {
    if (this.sim) return;
    this.side('left', dl / 4095);
    this.side('right', dr / 4095);
  }

  side(name, v) {
    const s = this.hb[name];
    const pwm = this.pwm[name];
    const dir = v > 0 ? 1 : v < 0 ? -1 : 0;
    const mag = Math.abs(v);
    if (this.type === 'drv8833') {
      // adelante: IN1 = PWM, IN2 = 0 · atrás: IN1 = PWM invertido, IN2 = 1 · quieto: todo 0
      if (dir !== this.lastDir[name]) {
        this.gpio.write(s.in2, dir < 0 ? 1 : 0);
        this.lastDir[name] = dir;
      }
      pwm.set(dir < 0 ? 1 - mag : mag);
      return;
    }
    // TB6612 y L298N
    if (dir !== this.lastDir[name]) {
      if (dir === 0) {
        pwm.set(0);
        this.gpio.write(s.in1, 0);
        this.gpio.write(s.in2, 0);
      } else {
        pwm.set(0); // cambiar de dirección con el motor sin fuerza
        this.gpio.write(s.in1, dir > 0 ? 1 : 0);
        this.gpio.write(s.in2, dir > 0 ? 0 : 1);
      }
      this.lastDir[name] = dir;
    }
    pwm.set(mag);
  }
}
