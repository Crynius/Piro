/**
 * Joystick táctil. onMove(x, y) con valores de -1 a 1 (y positivo = arriba).
 *
 * Pensado para manejar sin tanta precisión:
 *  - Centro flotante: donde pones el dedo es el punto neutro (tocar un poco
 *    abajo del centro ya no hace que el carro retroceda).
 *  - Zona muerta en el centro.
 *  - "Imán" a los ejes: si empujas casi recto, va recto.
 *  - Curva suave: movimientos pequeños = poca velocidad.
 */
export class Joystick {
  constructor(el, { onMove, onEnd, snapDeg = 20, deadzone = 0.12, expo = 1.6 } = {}) {
    this.el = el;
    this.knob = el.querySelector('.joy-knob');
    this.onMove = onMove;
    this.onEnd = onEnd;
    this.snap = (snapDeg * Math.PI) / 180;
    this.deadzone = deadzone;
    this.expo = expo;
    this.pointerId = null;
    this.origin = null;
    this.x = 0;
    this.y = 0;
    this.enabled = true;
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', (e) => this.up(e));
    el.addEventListener('lostpointercapture', (e) => this.up(e));
  }

  setEnabled(on) {
    this.enabled = on;
    this.el.classList.toggle('disabled', !on);
    if (!on) this.reset();
  }

  down(e) {
    if (!this.enabled || this.pointerId !== null) return;
    this.pointerId = e.pointerId;
    this.el.setPointerCapture(e.pointerId);
    this.el.classList.add('active');
    this.origin = { x: e.clientX, y: e.clientY };
    this.move(e);
  }

  move(e) {
    if (e.pointerId !== this.pointerId) return;
    const r = this.el.getBoundingClientRect();
    const max = (r.width / 2) * 0.62; // recorrido del dedo para llegar al 100 %
    let dx = e.clientX - this.origin.x;
    let dy = e.clientY - this.origin.y;
    const d = Math.hypot(dx, dy);
    if (d > max) {
      dx = (dx / d) * max;
      dy = (dy / d) * max;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;

    let x = dx / max;
    let y = -dy / max;
    let mag = Math.min(1, Math.hypot(x, y));
    if (mag < this.deadzone) {
      x = y = 0;
    } else {
      let ang = Math.atan2(y, x);
      // imán a los 4 ejes
      for (const axis of [0, Math.PI / 2, Math.PI, -Math.PI / 2, -Math.PI]) {
        if (Math.abs(ang - axis) < this.snap) ang = axis;
      }
      mag = (mag - this.deadzone) / (1 - this.deadzone);
      mag = Math.pow(mag, this.expo);
      x = Math.round(Math.cos(ang) * mag * 100) / 100;
      y = Math.round(Math.sin(ang) * mag * 100) / 100;
    }
    this.x = x;
    this.y = y;
    this.onMove?.(this.x, this.y);
  }

  up(e) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.reset();
  }

  /** Mueve la perilla por código (control Bluetooth o inclinación). */
  show(x, y) {
    if (this.pointerId !== null) return;
    const max = (this.el.clientWidth / 2) * 0.62;
    this.knob.style.transition = 'none';
    this.knob.style.transform = `translate(${x * max}px, ${-y * max}px)`;
  }

  reset() {
    this.el.classList.remove('active');
    this.knob.style.transition = '';
    this.knob.style.transform = 'translate(0, 0)';
    this.x = 0;
    this.y = 0;
    this.origin = null;
    this.onEnd?.();
  }

  get active() {
    return this.pointerId !== null;
  }
}
