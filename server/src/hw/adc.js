import { probe } from './i2c.js';
import { log } from '../util.js';

/**
 * Convertidor analógico (ADS7830 o PCF8591, ambos en 0x48 en estos kits).
 * Mide la batería y las fotorresistencias del modo "seguir la luz".
 */
export class Adc {
  constructor(bus, cfg) {
    this.bus = bus;
    this.cfg = cfg;
    this.addr = cfg.address ?? 0x48;
    this.type = null;
  }

  init() {
    if (!probe(this.bus, this.addr)) return false;
    try {
      // misma detección que el código original del kit
      this.bus.sendByteSync(this.addr, 0);
      const v = this.bus.receiveByteSync(this.addr);
      this.type = v < 150 ? 'PCF8591' : 'ADS7830';
      log.info(`ADC detectado: ${this.type}`);
      return true;
    } catch (e) {
      log.warn('ADC:', e.message);
      return false;
    }
  }

  readRaw(ch) {
    const { bus, addr } = this;
    if (this.type === 'ADS7830') {
      const cmd = 0x84 | ((((ch << 2) | (ch >> 1)) & 0x07) << 4);
      bus.sendByteSync(addr, cmd);
      return bus.receiveByteSync(addr);
    }
    bus.readByteSync(addr, 0x40 | ch); // la primera lectura del PCF8591 es la anterior
    return bus.readByteSync(addr, 0x40 | ch);
  }

  /** Voltaje en el pin del ADC (mediana de 5 lecturas). */
  volts(ch) {
    if (!this.type) return null;
    try {
      const vals = [];
      for (let i = 0; i < 5; i++) vals.push(this.readRaw(ch));
      vals.sort((a, b) => a - b);
      return (vals[2] / 255) * (this.cfg.vref ?? 3.3);
    } catch (e) {
      log.debug('ADC lectura:', e.message);
      return null;
    }
  }
}
