// Schwenk-Effekt: Dreht man das iPhone nach links oder rechts, drehen sich die CDs ein wenig mit –
// als stünden sie wirklich im Raum und man schaut durch das Display wie durch ein Fenster auf sie.
// Gemessen wird die Drehgeschwindigkeit (Gyroskop). Daraus wird ein Winkel, der von selbst langsam
// zurück auf null geht: Bewegung wird sichtbar, ruhiges Halten bringt die CDs wieder gerade.
// iOS fragt einmal nach der Erlaubnis („Bewegung und Ausrichtung“) – das geht nur nach einem Antippen.

const M = { yaw: 0, pitch: 0, last: 0, on: false, asked: false, subs: new Set(), raf: 0, sy: 0, sx: 0 };
const TAU = 1.1; // Sekunden, bis eine Auslenkung auf etwa ein Drittel zurückgegangen ist
const MAX = 26; // höchstens so viel Grad Auslenkung

function screenAngle() {
  const a = screen.orientation?.angle ?? window.orientation ?? 0;
  return ((Number(a) || 0) * Math.PI) / 180;
}

function onMotion(e) {
  const r = e.rotationRate;
  if (!r) return;
  const now = performance.now();
  const dt = M.last ? Math.min(0.1, (now - M.last) / 1000) : 0;
  M.last = now;
  if (!dt) return;
  // Drehung um die Achsen des Geräts → Drehung um die Achsen des Bildschirms (hoch/quer)
  const th = screenAngle();
  const b = r.beta || 0, g = r.gamma || 0;
  const up = b * Math.sin(th) + g * Math.cos(th); // um die senkrechte Bildschirmachse (links/rechts schwenken)
  const right = b * Math.cos(th) - g * Math.sin(th); // um die waagerechte Bildschirmachse (kippen)
  const k = Math.exp(-dt / TAU);
  M.yaw = Math.max(-MAX, Math.min(MAX, (M.yaw + up * dt) * k));
  M.pitch = Math.max(-MAX, Math.min(MAX, (M.pitch + right * dt) * k));
}

// weich nachführen und an alle melden, die gerade zuhören
function loop() {
  M.raf = requestAnimationFrame(loop);
  const ty = -M.yaw, tx = M.pitch;
  const ny = M.sy + (ty - M.sy) * 0.18, nx = M.sx + (tx - M.sx) * 0.18;
  if (Math.abs(ny - M.sy) < 0.005 && Math.abs(nx - M.sx) < 0.005) return; // nichts bewegt sich
  M.sy = ny; M.sx = nx;
  for (const fn of M.subs) fn(M.sy, M.sx);
}

function listen() {
  if (M.on) return;
  M.on = true;
  window.addEventListener('devicemotion', onMotion);
}

// Erlaubnis holen (nur aus einem Antippen heraus möglich). Gibt true zurück, wenn es klappt.
export async function askPermission() {
  const DM = window.DeviceMotionEvent;
  if (!DM) return false;
  if (typeof DM.requestPermission !== 'function') { listen(); return true; } // Android & Co.: keine Nachfrage
  if (M.asked) return M.on;
  M.asked = true;
  try {
    const res = await DM.requestPermission();
    if (res === 'granted') { listen(); return true; }
  } catch {}
  return false;
}

// fn(dreh, kipp) in Grad – dreh: um die senkrechte Achse (für rotateY), kipp: um die waagerechte (für rotateX)
export function subscribe(fn) {
  M.subs.add(fn);
  if (typeof window.DeviceMotionEvent?.requestPermission !== 'function') listen(); // ohne Nachfrage gleich los
  if (!M.raf) loop();
  return () => {
    M.subs.delete(fn);
    if (!M.subs.size) { cancelAnimationFrame(M.raf); M.raf = 0; }
  };
}

export const needsPermission = () => typeof window.DeviceMotionEvent?.requestPermission === 'function' && !M.on;

// Zum Ausprobieren am Computer: Ausschlag von außen setzen (z. B. mit den Pfeiltasten)
export function nudge(dYaw, dPitch = 0) {
  M.yaw = Math.max(-MAX, Math.min(MAX, M.yaw + dYaw));
  M.pitch = Math.max(-MAX, Math.min(MAX, M.pitch + dPitch));
}
