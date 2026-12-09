/** Acceso al plugin nativo "NetInfo" (solo dentro del APK). */
const cap = window.Capacitor;

export const isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());

export async function getPhoneAddresses() {
  if (!isNative || !cap.nativePromise) return [];
  try {
    const r = await cap.nativePromise('NetInfo', 'getAddresses', {});
    return r.addresses || [];
  } catch {
    return [];
  }
}

/** Guarda una imagen. En el APK va a la galería; en el navegador se descarga. */
export async function saveImage(blob, name) {
  if (isNative && cap.nativePromise) {
    const base64 = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result).split(',')[1]);
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
    const r = await cap.nativePromise('NetInfo', 'saveImage', { base64, name });
    return r.path;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  return 'Descargas';
}

export function vibrate(ms = 12) {
  try {
    if (localStorage.getItem('pirover.vibrate') !== '0') navigator.vibrate?.(ms);
  } catch {
    /* nada */
  }
}
