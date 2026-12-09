const KEY_CARS = 'pirover.cars';
const KEY_PREFS = 'pirover.prefs';

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* almacenamiento no disponible */
  }
}

export const store = {
  cars() {
    return read(KEY_CARS, []);
  },
  saveCar(car) {
    const cars = this.cars().filter((c) => !(c.host === car.host && c.port === car.port));
    cars.unshift({ ...car, lastUsed: Date.now() });
    write(KEY_CARS, cars.slice(0, 12));
  },
  removeCar(host, port) {
    write(KEY_CARS, this.cars().filter((c) => !(c.host === host && c.port === port)));
  },
  prefs() {
    return { invertCam: false, vibrate: true, turn: 75, ledColor: '#00aaff', ...read(KEY_PREFS, {}) };
  },
  setPref(k, v) {
    const p = this.prefs();
    p[k] = v;
    write(KEY_PREFS, p);
    if (k === 'vibrate') localStorage.setItem('pirover.vibrate', v ? '1' : '0');
  },
};
