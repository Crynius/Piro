export const MODES = ['manual', 'avoid', 'line', 'light'];

/**
 * Modos automáticos:
 *  - avoid: esquiva obstáculos con el ultrasónico
 *  - line: sigue una línea negra con los 3 sensores infrarrojos
 *  - light: sigue una linterna con las 2 fotorresistencias
 */
export class Autopilot {
  constructor({ motors, sensors, cfg, speedScale = () => 1 }) {
    this.motors = motors;
    this.speedScale = speedScale;
    this.sensors = sensors; // { distance(), line(), light() }
    this.cfg = cfg;
    this.mode = 'manual';
    this.phase = null;
    this.phaseUntil = 0;
    this.turnDir = 1;
    this.lastLine = [0, 0];
    this.lightBase = null;
  }

  setMode(mode) {
    if (!MODES.includes(mode)) return false;
    this.mode = mode;
    this.phase = null;
    this.lightBase = null;
    this.motors.stop();
    return true;
  }

  get active() {
    return this.mode !== 'manual';
  }

  tick() {
    if (this.mode === 'avoid') this.avoid();
    else if (this.mode === 'line') this.line();
    else if (this.mode === 'light') this.light();
  }

  avoid() {
    const now = Date.now();
    const s = this.cfg.avoidSpeed * this.speedScale();
    if (this.phase === 'back' && now < this.phaseUntil) return this.motors.set(-s, -s);
    if (this.phase === 'back') {
      this.phase = 'turn';
      this.phaseUntil = now + 450;
    }
    if (this.phase === 'turn' && now < this.phaseUntil) return this.motors.set(s * this.turnDir, -s * this.turnDir);
    this.phase = null;
    const d = this.sensors.distance();
    if (d == null) return this.motors.stop(); // sin sensor no avanza a ciegas
    if (d != null && d < this.cfg.avoidDistanceCm) {
      this.phase = 'back';
      this.phaseUntil = now + 350;
      this.turnDir = Math.random() < 0.5 ? -1 : 1;
      return this.motors.set(-s, -s);
    }
    const slow = d != null && d < this.cfg.avoidDistanceCm * 2 ? 0.6 : 1;
    this.motors.set(s * slow, s * slow);
  }

  line() {
    const [l, c, r] = this.sensors.line();
    const s = this.cfg.lineSpeed * this.speedScale();
    const code = l * 4 + c * 2 + r;
    let cmd;
    switch (code) {
      case 2: case 5: cmd = [s, s]; break;          // centrado
      case 4: cmd = [-0.6 * s, 1.0 * s]; break;     // línea a la izquierda
      case 6: cmd = [-0.3 * s, 1.1 * s]; break;
      case 1: cmd = [1.0 * s, -0.6 * s]; break;     // línea a la derecha
      case 3: cmd = [1.1 * s, -0.3 * s]; break;
      case 7: cmd = [0, 0]; break;                  // cruce o fin: parar
      default: cmd = this.lastLine;                 // perdió la línea: sigue con lo último
    }
    this.lastLine = cmd;
    this.motors.set(cmd[0], cmd[1]);
  }

  light() {
    const v = this.sensors.light();
    if (!v || v[0] == null || v[1] == null) return this.motors.stop();
    const [L, R] = v;
    if (this.lightBase == null) this.lightBase = (L + R) / 2;
    const s = this.cfg.lightSpeed * this.speedScale();
    if (Math.max(L, R) < this.lightBase + 0.25) return this.motors.stop(); // no hay linterna
    const diff = L - R;
    if (Math.abs(diff) < this.cfg.lightDiffVolts) this.motors.set(s, s);
    else if (diff > 0) this.motors.set(-0.5 * s, s);
    else this.motors.set(s, -0.5 * s);
  }
}
