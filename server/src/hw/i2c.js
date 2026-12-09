import fs from 'node:fs';
import { log } from '../util.js';

/**
 * Abre el bus I2C (por defecto /dev/i2c-1, igual en Pi 3, 4 y 5).
 * Devuelve null si no hay bus o si el paquete i2c-bus no se pudo instalar.
 */
export async function openI2c(busNum = 1) {
  const dev = `/dev/i2c-${busNum}`;
  if (!fs.existsSync(dev)) {
    log.warn(`No existe ${dev}. Activa I2C con: sudo raspi-config nonint do_i2c 0`);
    return null;
  }
  try {
    const mod = await import('i2c-bus');
    const i2c = mod.default ?? mod;
    return i2c.openSync(busNum);
  } catch (e) {
    log.warn('No se pudo cargar i2c-bus (¿falló npm install?):', e.message);
    return null;
  }
}

/** Comprueba si hay un chip respondiendo en la dirección dada. */
export function probe(bus, addr) {
  if (!bus) return false;
  try {
    bus.writeQuickSync(addr, 0);
    return true;
  } catch {
    try {
      bus.receiveByteSync(addr);
      return true;
    } catch {
      return false;
    }
  }
}
