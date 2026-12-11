import { clamp, log } from '../util.js';

const WHEELS = ['leftFront', 'leftRear', 'rightFront', 'rightRear'];

/**
 * Cuatro motores DC conectados al PCA9685 (cada motor usa 2 canales).
 * Los valores van de -1 (atrás a tope) a 1 (adelante a tope).
 */
export class Motors {
  constructor(pca, cfg) {
    this.pca = pca;
    this.cfg = cfg;
    this.left = 0;
    this.right = 0;
    this.enabled = true;
  }

  get sim() {
    return !this.pca;
  }

  /** Mezcla tipo "arcade": joystick x (giro) e y (avance). */
  drive(x, y, speedFactor = 1) {
    x = clamp(Number(x) || 0, -1, 1);
    y = clamp(Number(y) || 0, -1, 1);
    const dz = 0.08;
    if (Math.abs(x) < dz) x = 0;
    if (Math.abs(y) < dz) y = 0;
    let l = y + x;
    let r = y - x;
    const m = Math.max(1, Math.abs(l), Math.abs(r));
    this.set((l / m) * speedFactor, (r / m) * speedFactor);
  }

  set(left, right) {
    left = clamp(Number(left) || 0, -1, 1);
    right = clamp(Number(right) || 0, -1, 1);
    if (!this.enabled) left = right = 0;
    if (this.cfg.invertLeft) left = -left;
    if (this.cfg.invertRight) right = -right;
    if (this.cfg.swapSides) [left, right] = [right, left];
    if (this.sim && (left !== this.left || right !== this.right)) {
      log.debug(`(sim) motores izq=${left.toFixed(2)} der=${right.toFixed(2)}`);
    }
    this.left = left;
    this.right = right;
    const toDuty = (v) => {
      if (v === 0) return 0;
      const min = this.cfg.minDuty ?? 0;
      return Math.sign(v) * (min + Math.abs(v) * (4095 - min));
    };
    this.output(toDuty(left), toDuty(right));
  }

  /** Envía la potencia (-4095..4095) a cada lado. Los perfiles con otra placa la reemplazan. */
  output(dl, dr) {
    this.wheel('leftFront', dl);
    this.wheel('leftRear', dl);
    this.wheel('rightFront', dr);
    this.wheel('rightRear', dr);
  }

  get wheelCount() {
    return 4;
  }

  wheel(name, duty) {
    const w = this.cfg[name];
    if (w.invert) duty = -duty; // rueda cableada al revés
    if (this.sim) return;
    try {
      if (duty > 0) {
        this.pca.setDuty(w.reverse, 0);
        this.pca.setDuty(w.forward, duty);
      } else if (duty < 0) {
        this.pca.setDuty(w.forward, 0);
        this.pca.setDuty(w.reverse, -duty);
      } else {
        // freno activo (igual que el código original del kit)
        this.pca.setDuty(w.forward, 4095);
        this.pca.setDuty(w.reverse, 4095);
      }
    } catch (e) {
      log.warn(`Motor ${name}:`, e.message);
    }
  }

  stop() {
    this.set(0, 0);
  }

  get moving() {
    return this.left !== 0 || this.right !== 0;
  }
}

export { WHEELS };
