const HUMAN_ORANGE = [3.4, 0.95, 0.08];
const PLASMA_GREEN = [0.22, 3.1, 0.16];
const NEEDLER_PURPLE = [2.5, 0.22, 3.5];
const PLASMA_BLUE = [0.14, 1.45, 3.6];
const CARBINE_GREEN = [0.22, 2.0, 0.65];

export function getProjectileColor(weaponId) {
  if (weaponId === 7 || weaponId === 12) return PLASMA_GREEN;
  if (weaponId === 8) return PLASMA_BLUE;
  if (weaponId === 10) return NEEDLER_PURPLE;
  if (weaponId === 9) return CARBINE_GREEN;
  return HUMAN_ORANGE;
}
