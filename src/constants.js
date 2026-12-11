// Ashen Relay — Core Constants, IP-Safe 1:1 Mapping, Palette, and Fixed Poses
// World Coordinates: meters from center (0,0,0), +X = East, +Y = North, +Z = Up (Right-handed)

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

// Clear afternoon sun from the southwest, with a short natural 14:00 shadow.
export const SUN_ELEV_RAD = 55.0 * DEG2RAD;
export const SUN_AZIM_RAD = 225.0 * DEG2RAD;
export const SUN_DIR = new Float32Array([
  Math.cos(SUN_AZIM_RAD) * Math.cos(SUN_ELEV_RAD),
  Math.sin(SUN_AZIM_RAD) * Math.cos(SUN_ELEV_RAD),
  Math.sin(SUN_ELEV_RAD)
]);

// Material IDs for procedural triplanar & analytical-derivative WGSL shaders
export const MAT = {
  SAND: 0,            // Packed desert sand floor
  SANDSTONE: 1,       // Layered cool gray canyon rock
  BASALT: 2,          // Dark volcanic black basalt boulders & scattered rocks
  RELAY_DECK: 3,      // Pale silver-gray Forerunner metal with 2cm hex grooves & 5cm 4s pulsing cyan seams
  RELAY_TRIM: 4,      // Brushed silver-gray barrier / ramp metal with subtle cyan trim
  OBELISK: 5,         // Matte graphite pylon with vertical glowing cyan channel
  BRIDGE_STONE: 6,    // Cracked pale stone bridge deck & arch masonry
  BRIDGE_METAL: 7,    // Recessed dark structural bridge metal strip & ribs
  CONCRETE: 8,        // Matte gray Terran Corps concrete bunker & jersey barriers
  HAZARD_STRIPE: 9,   // Yellow-black diagonal hazard stripes on bunker door frames
  ASPHALT: 10,        // Cracked dark asphalt road leading north from courtyard
  TERRAN_OLIVE: 11,   // Olive-green crashed cargo hauler & military props
  SCORCHED_METAL: 12, // Scorched black belly / exposed ribs / smoldering wreckage
  CONTAINER_RUST: 13, // Corrugated shipping container — rust red
  CONTAINER_WHITE: 14,// Corrugated shipping container — faded white
  CONTAINER_OLIVE: 15,// Corrugated shipping container — olive green
  CONCORD_VIOLET: 16, // Purple/violet alien metal (staging pad & collapsed spire) with violet-cyan inlays
  SANDBAG: 17,        // Woven tan-olive rooftop firing sandbags
  BANNER_CLOTH: 18,   // Vertex-animated torn Terran banner rippling west-to-east (+X)
  AMMO_CRATE: 19      // Military resupply crate with cyan status strip
};

// IP-Safe 1:1 Naming Table (Doc Section 3, 5, 6)
export const NAMES = {
  factions: {
    human: 'TERRAN CORPS',
    alien: 'CONCORD',
    ancient: 'ARCHON RELAY'
  },
  enemies: {
    grunt: 'THRALL',      // 1.2m orange-armored pack troop w/ dorsal methane tank
    jackal: 'TALON',      // Gray-green avian scout w/ cyan arm energy shield
    elite: 'ZEALOT',      // 2.6m armored warrior (Blue Minor / Red Major / White Ultra)
    hunter: 'GOLIATH'     // 3.5m paired orange-black behemoth w/ glowing green spines & orange dorsal weak point
  },
  vehicles: {
    ghost: 'VIPER SKIFF', // Hovering violet twin-plasma craft
    gungoose: 'BADGER ATV'// Olive-green 2-seat quad ATV
  },
  dropship: 'HARBINGER',
  weapons: {
    assaultRifle: 'VULCAN AR-32',
    magnum: 'KESTREL P-12',
    battleRifle: 'LANCE BR-3',
    shotgun: 'BREACHER SG-8',
    sniperRifle: 'LONGBOW SR-4',
    rocketLauncher: 'TITAN RL-2',
    smg: 'STINGER SMG',
    plasmaPistol: 'ION PISTOL',
    plasmaRifle: 'ARC RIFLE',
    carbine: 'SHARD CARBINE',
    needler: 'SHARDCASTER',
    energySword: 'PHASE BLADE',
    fuelRod: 'CORE CANNON'
  }
};

// Exact Vehicle Spawn Coordinates from Doc Section 6
// North = +Y (yaw = 90 deg)
export const VEHICLE_SPAWNS = [
  { kind: 'gungoose', x: 10.0,  y: -58.0, yawDeg: 90.0 },
  { kind: 'gungoose', x: 10.0,  y: -62.0, yawDeg: 90.0 },
  { kind: 'ghost',    x: -58.0, y: 4.0,   yawDeg: 0.0  },
  { kind: 'ghost',    x: -58.0, y: -6.0,  yawDeg: 10.0 },
  { kind: 'ghost',    x: 50.0,  y: -8.0,  yawDeg: 135.0 }
];

// Exact Ammo Crate Coordinates from Doc Section 5
export const AMMO_CRATE_POS = [
  { x: -4.5, y: -56.0, z: 0.0,  yawDeg: 90 }, // Bunker courtyard
  { x: 2.2,  y: 22.0,  z: 3.1,  yawDeg: 180 },// Platform north ramp
  { x: 60.5, y: 2.0,   z: 12.0, yawDeg: 180 } // East Sniper Ridge
];

// 6 Fixed Camera Poses (?pose=1..6) from the Level Design Document's coordinates
// Position (x, y, z) in meters from (0,0,0); yawDeg: 0=+X(East), 90=+Y(North), 180/-180=-X(West), -90=-Y(South)
export const CAMERA_POSES = [
  {
    id: 1,
    name: 'Relay Platform, Obelisk & Eastern-to-Zenith Sky Ring from South Approach',
    pos: [-14.0, -42.5, 5.4],
    yawDeg: 63.0,
    pitchDeg: 9.5,
    fovDeg: 78.0
  },
  {
    id: 2,
    name: 'Western 12-Deg Dusk Sun, Pulsing Hexagonal Deck & Long Eastward Shadows',
    pos: [24.5, -9.0, 5.8],
    yawDeg: 165.0,
    pitchDeg: 2.5,
    fovDeg: 78.0
  },
  {
    id: 3,
    name: 'North Bridge (0, +55), 25m Ravine Water Trickle & Collapsed North Archway',
    pos: [-16.5, 27.0, 7.2],
    yawDeg: 72.0,
    pitchDeg: -9.5,
    fovDeg: 78.0
  },
  {
    id: 4,
    name: 'West Basin (-55, 0): Murky Teal Water, Crashed 22m Hauler, Containers & Purple Staging Pad',
    pos: [-30.5, -12.5, 5.6],
    yawDeg: 156.0,
    pitchDeg: -7.5,
    fovDeg: 78.0
  },
  {
    id: 5,
    name: 'East Sniper Ridge (+60, +5): Bent 40-Deg Violet Spire, Basalt Boulders & Canyon Panorama',
    pos: [67.0, 19.5, 15.2],
    yawDeg: -157.0,
    pitchDeg: -8.5,
    fovDeg: 78.0
  },
  {
    id: 6,
    name: 'South Bunker (0, -55): Courtyard, Jersey Barriers, Hazard Doors, Roof Sandbags & Garage',
    pos: [-14.5, -41.5, 5.2],
    yawDeg: -60.0,
    pitchDeg: -6.5,
    fovDeg: 78.0
  }
];

// GPU Time Budgets (ms) summing strictly to 3.80 ms on gated target (1920x1080 native, RTX 4060 Ti)
export const GPU_PASS_BUDGETS_MS = {
  shadowCSM: 0.65,
  opaqueWorldEntities: 1.45,
  skyWaterParticles: 0.65,
  hdrBloom: 0.40,
  taaTonemapHud: 0.65,
  total: 3.80
};

export function parseQueryFlags() {
  const p = new URLSearchParams(window.location.search);
  const pose = p.has('pose') ? Math.max(1, Math.min(6, parseInt(p.get('pose'), 10) || 1)) : 0;
  const bench = p.get('bench') === '1';
  const bot = p.get('bot') === '1';
  const god = p.get('god') === '1';
  const round = p.has('round') ? Math.max(1, parseInt(p.get('round'), 10) || 1) : 1;
  const seedStr = p.get('seed');
  let seed = 0xA54E1234;
  if (seedStr !== null && seedStr.length > 0) {
    const n = Number(seedStr);
    if (Number.isFinite(n)) {
      seed = (n >>> 0) || 1;
    } else {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < seedStr.length; i++) {
        h ^= seedStr.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      seed = h || 1;
    }
  }
  return { pose, bench, bot, god, round, seed };
}
