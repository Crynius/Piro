/**
 * Joystick táctil. onMove(x, y) con valores de -1 a 1 (y positivo = arriba).
 * Admite varios dedos a la vez (un joystick por dedo).
 */
export class Joystick {
  constructor(el, { onMove, onEnd } = {}) {
    this.el = el;
    this.knob = el.querySelector('.joy-knob');
    this.onMove = onMove;
    this.onEnd = onEnd;
    this.pointerId = null;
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
    this.move(e);
  }

  move(e) {
    if (e.pointerId !== this.pointerId) return;
    const r = this.el.getBoundingClientRect();
    const radius = r.width / 2;
    let dx = e.clientX - (r.left + radius);
    let dy = e.clientY - (r.top + radius);
    const max = radius * 0.72;
    const d = Math.hypot(dx, dy);
    if (d > max) {
      dx = (dx / d) * max;
      dy = (dy / d) * max;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.x = dx / max;
    this.y = -dy / max;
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
    const max = (this.el.clientWidth / 2) * 0.72;
    this.knob.style.transition = 'none';
    this.knob.style.transform = `translate(${x * max}px, ${-y * max}px)`;
  }

  reset() {
    this.el.classList.remove('active');
    this.knob.style.transition = '';
    this.knob.style.transform = 'translate(0, 0)';
    this.x = 0;
    this.y = 0;
    this.onEnd?.();
  }

  get active() {
    return this.pointerId !== null;
  }
}
