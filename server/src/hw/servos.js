import { clamp, log } from '../util.js';

/** Servos de la cámara (paneo/inclinación) en el PCA9685. */
export class Servos {
  constructor(pca, list) {
    this.pca = pca;
    this.list = list;
    this.angles = list.map((s) => s.home ?? 90);
  }

  setAngle(index, angle) {
    const s = this.list[index];
    if (!s) return;
    angle = clamp(Math.round(Number(angle) || 0), s.min ?? 0, s.max ?? 180);
    this.angles[index] = angle;
    if (!this.pca) return;
    // 0..180 grados -> 500..2500 microsegundos (offset = corrección del centro, LAFVIN usa 10)
    const base = (angle + (s.offset ?? 0)) / 0.09;
    const us = s.invert ? 2500 - base : 500 + base;
    try {
      this.pca.setPulseUs(s.channel, us);
    } catch (e) {
      log.warn(`Servo ${s.name}:`, e.message);
    }
  }

  setByName(name, angle) {
    const i = this.list.findIndex((s) => s.name === name);
    if (i >= 0) this.setAngle(i, angle);
  }

  home() {
    this.list.forEach((s, i) => this.setAngle(i, s.home ?? 90));
  }

  get state() {
    return Object.fromEntries(this.list.map((s, i) => [s.name, this.angles[i]]));
  }

  get limits() {
    return Object.fromEntries(this.list.map((s) => [s.name, [s.min ?? 0, s.max ?? 180, s.home ?? 90]]));
  }
}
