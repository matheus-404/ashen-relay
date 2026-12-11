export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const SUN_ELEV_RAD = 35.0 * DEG2RAD;
export const SUN_AZIM_RAD = 135.0 * DEG2RAD;
export const SUN_DIR = new Float32Array([
  Math.cos(SUN_AZIM_RAD) * Math.cos(SUN_ELEV_RAD),
  Math.sin(SUN_AZIM_RAD) * Math.cos(SUN_ELEV_RAD),
  Math.sin(SUN_ELEV_RAD)
]);





export const NAMES = {
  factions: { human: 'TERRAN CORPS', alien: 'CONCORD', ancient: 'ARCHON RELAY' },
  enemies: { grunt: 'THRALL', jackal: 'TALON', elite: 'ZEALOT', hunter: 'GOLIATH' },
  vehicles: { ghost: 'VIPER SKIFF', gungoose: 'BADGER ATV' },
  dropship: 'HARBINGER',
  weapons: {
    assaultRifle: 'VULCAN AR-32', magnum: 'KESTREL P-12', battleRifle: 'LANCE BR-3',
    shotgun: 'BREACHER SG-8', sniperRifle: 'LONGBOW SR-4', rocketLauncher: 'TITAN RL-2',
    smg: 'STINGER SMG', plasmaPistol: 'ION PISTOL', plasmaRifle: 'ARC RIFLE',
    carbine: 'SHARD CARBINE', needler: 'SHARDCASTER', energySword: 'PHASE BLADE', fuelRod: 'CORE CANNON'
  }
};

export const VEHICLE_SPAWNS = [];
export const AMMO_CRATE_POS = [
  { x: -24, y: 3, z: 4, yawDeg: 0 },
  { x: 24, y: 3, z: 4, yawDeg: 0 },
  { x: 0, y: -20, z: -4, yawDeg: 0 }
];

export const CAMERA_POSES = [
  { id: 1, name: 'Center Glass', pos: [0, 10, 8], yawDeg: -90, pitchDeg: -10, fovDeg: 78 },
  { id: 2, name: 'Sniper Tower', pos: [-24, 0, 10], yawDeg: 0, pitchDeg: -15, fovDeg: 78 },
  { id: 3, name: 'BR Tower', pos: [24, 0, 10], yawDeg: 180, pitchDeg: -15, fovDeg: 78 }
];

export const GPU_PASS_BUDGETS_MS = { shadowCSM: 0.65, opaqueWorldEntities: 1.45, skyWaterParticles: 0.65, hdrBloom: 0.40, taaTonemapHud: 0.65, total: 3.80 };

export function parseQueryFlags() {
  const p = new URLSearchParams(window.location.search);
  const pose = p.has('pose') ? Math.max(1, Math.min(6, parseInt(p.get('pose'), 10) || 1)) : 0;
  return { pose, bench: p.get('bench') === '1', bot: p.get('bot') === '1', god: p.get('god') === '1', round: p.has('round') ? Math.max(1, parseInt(p.get('round'), 10) || 1) : 1, seed: 0xA54E1234 };
}
