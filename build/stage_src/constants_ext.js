// Small zero-allocation numeric utilities shared across input, physics, weapons & HUD

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function clampVal(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

export function lerpVal(a, b, t) {
  return a + (b - a) * t;
}
