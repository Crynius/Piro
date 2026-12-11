import fs from 'node:fs';
import path from 'node:path';
import { sleepSync, clamp, log } from '../util.js';

const ROOT = process.env.PIRO_PWM_ROOT || '/sys/class/pwm';
// Con dtoverlay=pwm-2chan,pin=12,func=4,pin2=13,func2=4: GPIO12 = canal 0 y GPIO13 = canal 1 (Pi 3, 4 y 5)
const PIN_TO_CHANNEL = { 12: 0, 13: 1, 18: 0, 19: 1 };

/** Busca el bloque PWM del header (no el del ventilador de la Pi 5). */
function findChip() {
  if (!fs.existsSync(ROOT)) return null;
  const chips = fs.readdirSync(ROOT).filter((c) => c.startsWith('pwmchip'));
  const info = chips.map((c) => {
    let dev = '';
    try {
      dev = path.basename(fs.realpathSync(path.join(ROOT, c, 'device')));
    } catch {
      /* nada */
    }
    const npwm = Number(fs.readFileSync(path.join(ROOT, c, 'npwm'), 'utf8')) || 0;
    return { chip: c, dev, npwm };
  });
  // bcm2835/bcm2711: *20c000.pwm   ·   Pi 5 (RP1 pwm0): 1f00098000.pwm
  return (
    info.find((i) => /(20c000|98000)\.pwm$/.test(i.dev) && i.npwm >= 2) ||
    info.find((i) => i.npwm >= 2 && !/9c000/.test(i.dev)) ||
    null
  );
}

/** Un canal de PWM por hardware manejado desde /sys/class/pwm (sin librerías nativas). */
export class HwPwm {
  constructor(pin, freqHz = 1000, channel = null) {
    this.pin = pin;
    this.channel = channel ?? PIN_TO_CHANNEL[pin];
    this.period = Math.round(1e9 / freqHz);
    this.ok = false;
    const chip = findChip();
    if (!chip || this.channel == null) {
      log.warn(`PWM por hardware no disponible para GPIO${pin}. ¿Falta "dtoverlay=pwm-2chan,pin=12,func=4,pin2=13,func2=4" en config.txt?`);
      return;
    }
    this.dir = path.join(ROOT, chip.chip, `pwm${this.channel}`);
    try {
      if (!fs.existsSync(this.dir)) fs.writeFileSync(path.join(ROOT, chip.chip, 'export'), String(this.channel));
      for (let i = 0; i < 40 && !fs.existsSync(path.join(this.dir, 'period')); i++) sleepSync(25);
      this.write('enable', 0);
      this.write('duty_cycle', 0);
      this.write('period', this.period);
      this.write('duty_cycle', 0);
      this.write('enable', 1);
      this.ok = true;
      log.info(`PWM GPIO${pin} -> ${chip.chip}/pwm${this.channel} (${freqHz} Hz)`);
    } catch (e) {
      log.warn(`PWM GPIO${pin}:`, e.message);
    }
  }

  write(file, value) {
    // al recién exportar, el archivo puede tardar en tener permisos: reintentamos un poco
    for (let i = 0; ; i++) {
      try {
        fs.writeFileSync(path.join(this.dir, file), String(value));
        return;
      } catch (e) {
        if (i >= 10) throw e;
        sleepSync(20);
      }
    }
  }

  /** fracción de 0 a 1 */
  set(fraction) {
    if (!this.ok) return;
    try {
      this.write('duty_cycle', Math.round(clamp(fraction, 0, 1) * this.period));
    } catch (e) {
      log.debug('PWM:', e.message);
    }
  }

  off() {
    this.set(0);
  }
}
