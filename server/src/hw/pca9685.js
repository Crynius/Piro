import { sleepSync, clamp } from '../util.js';

const MODE1 = 0x00;
const PRESCALE = 0xfe;
const LED0_ON_L = 0x06;

/** Driver mínimo del PCA9685 (16 canales PWM) que mueve motores y servos. */
export class PCA9685 {
  constructor(bus, address = 0x40) {
    this.bus = bus;
    this.addr = address;
    this.freq = 50;
  }

  init(freq = 50) {
    const { bus, addr } = this;
    this.freq = freq;
    bus.writeByteSync(addr, MODE1, 0x00);
    const prescale = Math.round(25_000_000 / 4096 / freq) - 1;
    const old = bus.readByteSync(addr, MODE1);
    bus.writeByteSync(addr, MODE1, (old & 0x7f) | 0x10); // dormir para cambiar la frecuencia
    bus.writeByteSync(addr, PRESCALE, prescale);
    bus.writeByteSync(addr, MODE1, old);
    sleepSync(5);
    bus.writeByteSync(addr, MODE1, old | 0xa0); // reinicio + auto-incremento
  }

  setPwm(channel, on, off) {
    const buf = Buffer.from([on & 0xff, (on >> 8) & 0x1f, off & 0xff, (off >> 8) & 0x1f]);
    this.bus.writeI2cBlockSync(this.addr, LED0_ON_L + 4 * channel, 4, buf);
  }

  /** duty de 0 a 4095 */
  setDuty(channel, duty) {
    this.setPwm(channel, 0, clamp(Math.round(duty), 0, 4095));
  }

  /** Pulso en microsegundos (para servos). */
  setPulseUs(channel, us) {
    const period = 1_000_000 / this.freq;
    this.setDuty(channel, (us * 4096) / period);
  }
}
