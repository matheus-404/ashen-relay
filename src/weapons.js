// Complete 13-Weapon Arsenal, Ground Pickups, Ammo Crates, Grenades & Melee (Doc Section 5, 7, 13-15)
// 100% Zero-Allocation steady-state execution using preallocated projectile, grenade & pickup pools.

import { NAMES, AMMO_CRATE_POS } from './constants.js';
import { DEG2RAD, clampVal } from './constants_ext.js';
import { createRng } from './math.js';
import { getProjectileColor } from './projectile_colors.js';

// Weapon IDs (1:1 mapping to Doc Section 5)
export const WPN = {
  AR: 0,           // Starting Primary: Assault Rifle (32 mag) -> VULCAN AR-32
  MAGNUM: 1,       // Starting Secondary: Magnum (12 mag) -> KESTREL P-12
  BR: 2,           // Battle Rifle (36 mag, 3-rnd burst) -> LANCE BR-3
  SHOTGUN: 3,      // Shotgun (8 shells, 10 pellets) -> BREACHER SG-8
  SNIPER: 4,       // Sniper Rifle (4 mag, 4 mags = 16 reserve) -> LONGBOW SR-4
  ROCKET: 5,       // Rocket Launcher (2 mag, 2 reserve) -> TITAN RL-2
  SMG: 6,          // SMG (60 mag) -> STINGER SMG
  PLASMA_PISTOL: 7,// Dropped by Elites -> ION PISTOL
  PLASMA_RIFLE: 8, // Dropped by Grunts & Elites -> ARC RIFLE
  CARBINE: 9,      // Dropped by Jackals -> SHARD CARBINE
  NEEDLER: 10,     // Dropped by Elites R3+ -> SHARDCASTER
  SWORD: 11,       // Dropped by Ultra Elites R8+ -> PHASE BLADE
  FUEL_ROD: 12     // Dropped by Hunters -> CORE CANNON
};

export const WEAPON_DEFS = [
  { id: 0,  name: NAMES.weapons.assaultRifle,   mag: 32, maxRes: 192, startRes: 160, rpm: 600, auto: true,  burst: 1, pellets: 1, dmg: 13.5, headMult: 1.35, spreadDeg: 1.6, bloomAdd: 0.24, bloomMax: 4.2, zoom: 1.25, reloadSec: 1.85, recoil: 0.011, projSpd: 0,    splashR: 0,   alien: false, meshKind: 0, tint: [0.23, 0.27, 0.24], emiss: [0.05, 0.9, 1.0] },
  { id: 1,  name: NAMES.weapons.magnum,         mag: 12, maxRes: 72,  startRes: 48,  rpm: 250, auto: false, burst: 1, pellets: 1, dmg: 26.0, headMult: 2.20, spreadDeg: 0.4, bloomAdd: 0.55, bloomMax: 2.6, zoom: 2.00, reloadSec: 1.45, recoil: 0.024, projSpd: 0,    splashR: 0,   alien: false, meshKind: 2, tint: [0.62, 0.65, 0.70], emiss: [0.1, 0.95, 0.5] },
  { id: 2,  name: NAMES.weapons.battleRifle,    mag: 36, maxRes: 144, startRes: 108, rpm: 540, auto: false, burst: 3, pellets: 1, dmg: 16.5, headMult: 2.15, spreadDeg: 0.25,bloomAdd: 0.18, bloomMax: 1.6, zoom: 2.00, reloadSec: 1.80, recoil: 0.014, projSpd: 0,    splashR: 0,   alien: false, meshKind: 0, tint: [0.20, 0.23, 0.26], emiss: [0.1, 0.95, 1.0] },
  { id: 3,  name: NAMES.weapons.shotgun,        mag: 8,  maxRes: 32,  startRes: 24,  rpm: 78,  auto: false, burst: 1, pellets: 10,dmg: 14.5, headMult: 1.20, spreadDeg: 5.4, bloomAdd: 1.50, bloomMax: 7.0, zoom: 1.15, reloadSec: 2.20, recoil: 0.058, projSpd: 0,    splashR: 0,   alien: false, meshKind: 0, tint: [0.18, 0.20, 0.22], emiss: [0.95, 0.55, 0.15] },
  { id: 4,  name: NAMES.weapons.sniperRifle,    mag: 4,  maxRes: 16,  startRes: 16,  rpm: 75,  auto: false, burst: 1, pellets: 1, dmg: 115.0,headMult: 2.60, spreadDeg: 0.02,bloomAdd: 0.90, bloomMax: 1.8, zoom: 5.00, reloadSec: 2.35, recoil: 0.068, projSpd: 0,    splashR: 0,   alien: false, meshKind: 0, tint: [0.26, 0.29, 0.25], emiss: [0.2, 1.0, 0.55] },
  { id: 5,  name: NAMES.weapons.rocketLauncher, mag: 2,  maxRes: 6,   startRes: 2,   rpm: 50,  auto: false, burst: 1, pellets: 1, dmg: 220.0,headMult: 1.00, spreadDeg: 0.2, bloomAdd: 1.00, bloomMax: 2.0, zoom: 2.00, reloadSec: 2.85, recoil: 0.085, projSpd: 44.0, splashR: 6.2, alien: false, meshKind: 0, tint: [0.28, 0.34, 0.22], emiss: [1.0, 0.45, 0.12] },
  { id: 6,  name: NAMES.weapons.smg,            mag: 60, maxRes: 240, startRes: 180, rpm: 900, auto: true,  burst: 1, pellets: 1, dmg: 9.5,  headMult: 1.25, spreadDeg: 2.4, bloomAdd: 0.22, bloomMax: 5.6, zoom: 1.20, reloadSec: 1.65, recoil: 0.009, projSpd: 0,    splashR: 0,   alien: false, meshKind: 2, tint: [0.18, 0.20, 0.23], emiss: [0.95, 0.65, 0.2] },
  { id: 7,  name: NAMES.weapons.plasmaPistol,   mag: 100,maxRes: 0,   startRes: 0,   rpm: 360, auto: false, burst: 1, pellets: 1, dmg: 19.0, headMult: 1.10, spreadDeg: 0.9, bloomAdd: 0.30, bloomMax: 2.8, zoom: 1.25, reloadSec: 1.30, recoil: 0.012, projSpd: 58.0, splashR: 0,   alien: true,  meshKind: 1, tint: [0.28, 0.15, 0.48], emiss: [0.15, 1.0, 0.45] },
  { id: 8,  name: NAMES.weapons.plasmaRifle,    mag: 100,maxRes: 0,   startRes: 0,   rpm: 540, auto: true,  burst: 1, pellets: 1, dmg: 16.5, headMult: 1.15, spreadDeg: 1.4, bloomAdd: 0.25, bloomMax: 3.8, zoom: 1.25, reloadSec: 1.60, recoil: 0.011, projSpd: 62.0, splashR: 0,   alien: true,  meshKind: 1, tint: [0.20, 0.22, 0.54], emiss: [0.15, 0.85, 1.0] },
  { id: 9,  name: NAMES.weapons.carbine,        mag: 18, maxRes: 72,  startRes: 54,  rpm: 300, auto: false, burst: 1, pellets: 1, dmg: 25.0, headMult: 2.15, spreadDeg: 0.2, bloomAdd: 0.32, bloomMax: 1.5, zoom: 2.20, reloadSec: 1.75, recoil: 0.018, projSpd: 0,    splashR: 0,   alien: false,  meshKind: 1, tint: [0.34, 0.18, 0.44], emiss: [0.2, 1.0, 0.45] },
  { id: 10, name: NAMES.weapons.needler,        mag: 24, maxRes: 72,  startRes: 48,  rpm: 620, auto: true,  burst: 1, pellets: 1, dmg: 15.0, headMult: 1.15, spreadDeg: 1.5, bloomAdd: 0.20, bloomMax: 3.4, zoom: 1.25, reloadSec: 1.85, recoil: 0.010, projSpd: 46.0, splashR: 0,   alien: false,  meshKind: 1, tint: [0.38, 0.14, 0.46], emiss: [1.0, 0.22, 0.88] },
  { id: 11, name: NAMES.weapons.energySword,    mag: 100,maxRes: 0,   startRes: 0,   rpm: 95,  auto: false, burst: 1, pellets: 1, dmg: 185.0,headMult: 1.00, spreadDeg: 0.0, bloomAdd: 0.00, bloomMax: 0.0, zoom: 1.10, reloadSec: 0.50, recoil: 0.030, projSpd: 0,    splashR: 0,   alien: true,  meshKind: 1, tint: [0.65, 0.85, 1.00], emiss: [0.35, 0.95, 1.0] },
  { id: 12, name: NAMES.weapons.fuelRod,        mag: 5,  maxRes: 15,  startRes: 10,  rpm: 110, auto: false, burst: 1, pellets: 1, dmg: 145.0,headMult: 1.00, spreadDeg: 0.6, bloomAdd: 0.85, bloomMax: 3.0, zoom: 1.60, reloadSec: 2.50, recoil: 0.055, projSpd: 48.0, splashR: 4.8, alien: true,  meshKind: 1, tint: [0.36, 0.26, 0.14], emiss: [0.2, 1.0, 0.25] }
];

// Exact Ground Weapon Spawn Table from Doc Section 5
const STATIC_WEAPON_SPAWNS = [
  { wpn: WPN.SNIPER,  x: -20.0, y: 0.0, z: 8.05, minRound: 1 },
  { wpn: WPN.SWORD,   x: -3.0,  y: -20.0, z: -3.95, minRound: 1 },
  { wpn: WPN.SHOTGUN, x:  3.0,  y: -20.0, z: -3.95, minRound: 1 },
  { wpn: WPN.BR,      x:  20.0, y: 0.0, z: 8.05, minRound: 1 },
  { wpn: WPN.BR,      x:  0.0,  y: 20.0, z: 4.05, minRound: 1 },
  { wpn: WPN.ROCKET,  x:  0.0,  y: 0.0, z: 6.05, rocketWaveOnly: false }
];

const MAX_PICKUPS = 32;
const MAX_PROJECTILES = 48;
const MAX_GRENADES = 12;

export class WeaponSystem {
  constructor(collision, seed = 12345) {
    this.collision = collision;
    this.rng = createRng(seed);

    // Two carried weapon slots (Doc Section 13: player carries two weapons at a time)
    this.slots = [
      { id: WPN.AR,     mag: 32, reserve: 160 },
      { id: WPN.MAGNUM, mag: 12, reserve: 48  }
    ];
    this.activeSlot = 0;

    // Grenades: 0 = Frag (starts with 2), 1 = Plasma
    this.grenades = new Int32Array([2, 0]);
    this.activeGrenadeType = 0;

    // Firing, Burst, Reload, Zoom, Melee & Bloom Timers
    this.fireCooldown = 0;
    this.burstRemaining = 0;
    this.burstTimer = 0;
    this.reloadTimer = 0;
    this.reloading = false;
    this.meleeTimer = 0;
    this.grenadeThrowTimer = 0;
    this.bloomDeg = 0;
    this.zoomBlend = 0; // 0..1 smooth ADS interpolation
    this.muzzleFlashTimer = 0;

    // HUD Feedback Timers & Run Telemetry (zero allocations)
    this.hitMarkerTimer = 0;
    this.killMarkerTimer = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.totalKills = 0;
    this.meleeKills = 0;
    this.grenadeKills = 0;
    this.longestHeadshotM = 0;
    this.killsByWeapon = new Uint32Array(13);
    this.shotsByWeapon = new Uint32Array(13);
    this.killsByEnemyType = new Uint32Array(4); // 0=Grunt, 1=Jackal, 2=Elite, 3=Hunter

    // 5-round Checkpoint block counters
    this.blockShotsFired = 0;
    this.blockShotsHit = 0;
    this.blockKills = 0;

    // Ground Weapon Pickups Pool (SoA)
    this.pActive = new Uint8Array(MAX_PICKUPS);
    this.pIsDrop = new Uint8Array(MAX_PICKUPS); // 0=map rack pickup, 1=dropped enemy weapon
    this.pSpawnOrder = new Uint32Array(MAX_PICKUPS);
    this.dropSeq = 1;
    this.pWpnId = new Uint8Array(MAX_PICKUPS);
    this.pMag = new Int16Array(MAX_PICKUPS);
    this.pRes = new Int16Array(MAX_PICKUPS);
    this.pX = new Float32Array(MAX_PICKUPS);
    this.pY = new Float32Array(MAX_PICKUPS);
    this.pZ = new Float32Array(MAX_PICKUPS);

    // Ammo Crate state (3 crates, refill every round)
    this.crateAvailable = new Uint8Array([1, 1, 1]);

    // Nearest interactable cache (updated every frame without allocations)
    this.nearbyKind = 0; // 0=none, 1=weapon pickup, 2=ammo crate
    this.nearbyIndex = -1;

    // Projectile Pool (Rockets, Plasma Bolts, Shardcaster Needles, Core Cannon)
    this.prActive = new Uint8Array(MAX_PROJECTILES);
    this.prWpnId = new Uint8Array(MAX_PROJECTILES);
    this.prX = new Float32Array(MAX_PROJECTILES);
    this.prY = new Float32Array(MAX_PROJECTILES);
    this.prZ = new Float32Array(MAX_PROJECTILES);
    this.prVX = new Float32Array(MAX_PROJECTILES);
    this.prVY = new Float32Array(MAX_PROJECTILES);
    this.prVZ = new Float32Array(MAX_PROJECTILES);
    this.prLife = new Float32Array(MAX_PROJECTILES);

    // Thrown Grenades Pool (Frag bounce & sticky glowing Plasma)
    this.grActive = new Uint8Array(MAX_GRENADES);
    this.grType = new Uint8Array(MAX_GRENADES); // 0=frag, 1=plasma
    this.grX = new Float32Array(MAX_GRENADES);
    this.grY = new Float32Array(MAX_GRENADES);
    this.grZ = new Float32Array(MAX_GRENADES);
    this.grVX = new Float32Array(MAX_GRENADES);
    this.grVY = new Float32Array(MAX_GRENADES);
    this.grVZ = new Float32Array(MAX_GRENADES);
    this.grFuse = new Float32Array(MAX_GRENADES);
    this.grStuckEnt = new Int16Array(MAX_GRENADES).fill(-1);

    // Preallocated RayHit scratchpad
    this.rayHit = {
      hit: false, t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 1,
      entityIdx: -1, isHeadshot: false, isWeakPoint: false, hitShield: false
    };

    this.spawnRoundPickups(1);
  }

  currentWeapon() {
    return this.slots[this.activeSlot];
  }

  currentDef() {
    return WEAPON_DEFS[this.slots[this.activeSlot].id];
  }

  currentZoomFactor() {
    const def = this.currentDef();
    return 1.0 + (def.zoom - 1.0) * this.zoomBlend;
  }

  resetLoadout() {
    this.slots[0].id = WPN.AR;     this.slots[0].mag = 32; this.slots[0].reserve = 160;
    this.slots[1].id = WPN.MAGNUM; this.slots[1].mag = 12; this.slots[1].reserve = 48;
    this.activeSlot = 0;
    this.grenades[0] = 2;
    this.grenades[1] = 0;
    this.activeGrenadeType = 0;
    this.reloading = false;
    this.burstRemaining = 0;
  }

  resetRunStats() {
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.totalKills = 0;
    this.meleeKills = 0;
    this.grenadeKills = 0;
    this.longestHeadshotM = 0;
    this.killsByWeapon.fill(0);
    this.shotsByWeapon.fill(0);
    this.killsByEnemyType.fill(0);
    this.resetBlockStats();
  }

  resetBlockStats() {
    this.blockShotsFired = 0;
    this.blockShotsHit = 0;
    this.blockKills = 0;
  }

  spawnRoundPickups(roundNum = 1) {
    // Keep up to 6 recent player/enemy dropped weapons across rounds; refresh all static map pickups & ammo crates!
    for (let i = 0; i < MAX_PICKUPS; i++) {
      if (!this.pIsDrop[i]) this.pActive[i] = 0;
    }
    this.crateAvailable.fill(1);
    const isRocketRound = (roundNum === 4 || roundNum === 7 || roundNum === 10 || (roundNum > 10 && (roundNum - 10) % 3 === 0));

    for (let i = 0; i < STATIC_WEAPON_SPAWNS.length; i++) {
      const sp = STATIC_WEAPON_SPAWNS[i];
      if (sp.rocketWaveOnly && !isRocketRound) continue;
      let slot = -1;
      for (let k = 0; k < MAX_PICKUPS; k++) {
        if (!this.pActive[k]) { slot = k; break; }
      }
      if (slot === -1) slot = i;
      const def = WEAPON_DEFS[sp.wpn];
      this.pActive[slot] = 1;
      this.pIsDrop[slot] = 0;
      this.pWpnId[slot] = sp.wpn;
      this.pMag[slot] = def.mag;
      this.pRes[slot] = def.startRes;
      this.pX[slot] = sp.x;
      this.pY[slot] = sp.y;
      this.pZ[slot] = sp.z;
    }
  }

  dropWeapon(wpnId, x, y, z) {
    if (wpnId < 0 || wpnId >= WEAPON_DEFS.length) return;
    const def = WEAPON_DEFS[wpnId];
    let target = -1;
    let oldestSeq = 0xFFFFFFFF;
    let oldestDropSlot = -1;

    for (let i = 0; i < MAX_PICKUPS; i++) {
      if (!this.pActive[i]) { target = i; break; }
      if (this.pIsDrop[i] && this.pSpawnOrder[i] < oldestSeq) {
        oldestSeq = this.pSpawnOrder[i];
        oldestDropSlot = i;
      }
    }
    if (target === -1) target = oldestDropSlot;
    if (target === -1) return;

    this.pActive[target] = 1;
    this.pIsDrop[target] = 1;
    this.pSpawnOrder[target] = this.dropSeq++;
    this.pWpnId[target] = wpnId;
    this.pMag[target] = def.alien ? (55 + ((this.rng() * 35) | 0)) : def.mag;
    this.pRes[target] = def.alien ? 0 : Math.ceil(def.startRes * 0.5);
    this.pX[target] = x;
    this.pY[target] = y;
    this.pZ[target] = z;
  }

  update(dt, player, input, entityWorld) {
    const slot = this.slots[this.activeSlot];
    const def = WEAPON_DEFS[slot.id];

    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.meleeTimer > 0) this.meleeTimer = Math.max(0, this.meleeTimer - dt);
    if (this.grenadeThrowTimer > 0) this.grenadeThrowTimer = Math.max(0, this.grenadeThrowTimer - dt);
    if (this.muzzleFlashTimer > 0) this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
    if (this.hitMarkerTimer > 0) this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    if (this.killMarkerTimer > 0) this.killMarkerTimer = Math.max(0, this.killMarkerTimer - dt);

    // Bloom recovery
    this.bloomDeg = Math.max(0, this.bloomDeg - dt * 5.2);

    // Crosshair target check (for red reticle + touch auto-fire!)
    const eyeX = player.x, eyeY = player.y, eyeZ = player.z + player.eyeOffset;
    const effPitch = clampVal(player.pitch + player.recoilPitch, -1.52, 1.52);
    const effYaw = player.yaw + player.recoilYaw;
    const cp = Math.cos(effPitch), sp = Math.sin(effPitch);
    const fwdX = Math.cos(effYaw) * cp;
    const fwdY = Math.sin(effYaw) * cp;
    const fwdZ = sp;

    this.collision.raycast(eyeX, eyeY, eyeZ, fwdX, fwdY, fwdZ, 110.0, entityWorld, this.rayHit);
    player.aimOverEnemy = (this.rayHit.hit && this.rayHit.entityIdx >= 0);
    this.crosshairWallDist = (this.rayHit.hit && this.rayHit.entityIdx < 0) ? this.rayHit.t : 10.0;

    // 1. Check nearby pickups & ammo crates (within 2.35m)
    this.findNearestInteractable(player.x, player.y, player.z);
    input.nearInteractable = (this.nearbyKind !== 0);

    if (this.nearbyKind === 2 && (input.interactTap || input.interactHoldTriggered)) {
      // Refill kinetic weapons & +1 frag grenade from Ammo Crate!
      const cIdx = this.nearbyIndex;
      if (this.crateAvailable[cIdx]) {
        for (let s = 0; s < 2; s++) {
          const wDef = WEAPON_DEFS[this.slots[s].id];
          if (!wDef.alien && wDef.id !== WPN.ROCKET) {
            this.slots[s].reserve = wDef.maxRes;
          }
        }
        this.grenades[0] = Math.min(4, this.grenades[0] + 1);
        this.crateAvailable[cIdx] = 0;
        input.triggerHaptic(0.2, 0.3, 70);
      }
    } else if (this.nearbyKind === 1) {
      const pIdx = this.nearbyIndex;
      const pId = this.pWpnId[pIdx];
      // Auto-merge reserve ammo if player already carries this weapon!
      for (let s = 0; s < 2; s++) {
        if (this.slots[s].id === pId && !WEAPON_DEFS[pId].alien) {
          const maxR = WEAPON_DEFS[pId].maxRes;
          if (this.slots[s].reserve < maxR) {
            const take = Math.min(maxR - this.slots[s].reserve, this.pRes[pIdx] + this.pMag[pIdx]);
            this.slots[s].reserve += take;
            this.pActive[pIdx] = 0;
            this.nearbyKind = 0;
            break;
          }
        }
      }
      // Hold E (0.3s) / Hold X / Touch Tap to swap active weapon with ground pickup!
      if (this.nearbyKind === 1 && input.interactHoldTriggered) {
        const oldId = slot.id, oldMag = slot.mag, oldRes = slot.reserve;
        slot.id = this.pWpnId[pIdx];
        slot.mag = this.pMag[pIdx];
        slot.reserve = this.pRes[pIdx];
        this.pWpnId[pIdx] = oldId;
        this.pMag[pIdx] = oldMag;
        this.pRes[pIdx] = oldRes;
        this.reloading = false;
        this.burstRemaining = 0;
        this.fireCooldown = 0.22;
        input.triggerHaptic(0.25, 0.35, 80);
      }
    }

    // 2. Weapon Switching (1/2, Wheel, Y/Triangle, Q/D-Left)
    if (input.weaponSelectSlot >= 0 && input.weaponSelectSlot !== this.activeSlot) {
      this.switchSlot(input.weaponSelectSlot);
    } else if (input.switchWeaponPressed || input.quickSwapPressed) {
      this.switchSlot(1 - this.activeSlot);
    }

    // 3. Switch Grenade Type (X / D-Up / Touch Grenade long-press)
    if (input.switchGrenadePressed) {
      this.activeGrenadeType = 1 - this.activeGrenadeType;
    }

    // 4. Aim / Zoom smooth blend (unzooms on reload or melee)
    const wantZoom = input.aimHeld && !this.reloading && this.meleeTimer <= 0 && def.id !== WPN.SWORD;
    this.zoomBlend += ((wantZoom ? 1.0 : 0.0) - this.zoomBlend) * (1.0 - Math.exp(-dt * 18.0));

    // 5. Reloading
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        if (!def.alien) {
          const needed = def.mag - slot.mag;
          const add = Math.min(needed, slot.reserve);
          slot.mag += add;
          slot.reserve -= add;
        }
      }
    } else if (!def.alien && input.reloadPressed && slot.mag < def.mag && slot.reserve > 0) {
      this.startReload(def);
    }

    // 6. Melee (V / RB / Touch Melee, or Phase Blade primary swing!)
    const swordSwing = (def.id === WPN.SWORD && (input.firePressed || (input.fireHeld && this.fireCooldown <= 0)) && slot.mag > 0);
    if ((input.meleePressed || swordSwing) && this.meleeTimer <= 0 && this.grenadeThrowTimer <= 0) {
      this.performMelee(player, fwdX, fwdY, fwdZ, swordSwing, entityWorld, input);
    }

    // 7. Throw Grenade (G / LB / Touch Grenade)
    if (input.grenadePressed && this.grenadeThrowTimer <= 0 && this.meleeTimer <= 0) {
      if (this.grenades[this.activeGrenadeType] === 0 && this.grenades[1 - this.activeGrenadeType] > 0) {
        this.activeGrenadeType = 1 - this.activeGrenadeType;
      }
      if (this.grenades[this.activeGrenadeType] > 0) {
        this.throwGrenade(eyeX, eyeY, eyeZ, fwdX, fwdY, fwdZ, input);
      }
    }

    // 8. Weapon Firing & 3-Round Burst Continuation
    const touchAutoTrigger = (input.activeScheme === 'touch' && input.settings.values.touchAutoFire && player.aimOverEnemy);
    const wantFire = def.auto ? (input.fireHeld || touchAutoTrigger) : (input.firePressed || touchAutoTrigger);

    if (!this.reloading && this.meleeTimer <= 0 && this.grenadeThrowTimer <= 0 && def.id !== WPN.SWORD) {
      if (this.burstRemaining > 0) {
        this.burstTimer -= dt;
        if (this.burstTimer <= 0 && slot.mag > 0) {
          this.fireSingleRound(slot, def, player, eyeX, eyeY, eyeZ, effYaw, effPitch, entityWorld, input);
          this.burstRemaining--;
          this.burstTimer = 0.055;
        }
      } else if (wantFire && this.fireCooldown <= 0) {
        if (slot.mag > 0) {
          this.fireSingleRound(slot, def, player, eyeX, eyeY, eyeZ, effYaw, effPitch, entityWorld, input);
          this.fireCooldown = 60.0 / def.rpm;
          if (def.burst > 1) {
            this.burstRemaining = def.burst - 1;
            this.burstTimer = 0.055;
          }
        } else if (!def.alien && slot.reserve > 0) {
          this.startReload(def);
        }
      }
    }

    // 9. Update Flying Projectiles & Thrown Grenades
    this.updateProjectiles(dt, player, entityWorld, input);
    this.updateGrenades(dt, player, entityWorld, input);
  }

  switchSlot(newSlot) {
    this.activeSlot = newSlot;
    this.reloading = false;
    this.burstRemaining = 0;
    this.fireCooldown = 0.18;
    this.bloomDeg = 0;
  }

  startReload(def) {
    this.reloading = true;
    this.burstRemaining = 0;
    this.reloadTimer = def.reloadSec;
    if (this.onSound) this.onSound('reload', def.id);
  }

  findNearestInteractable(px, py, pz) {
    this.nearbyKind = 0;
    this.nearbyIndex = -1;
    let bestD2 = 2.35 * 2.35;

    for (let i = 0; i < 3; i++) {
      if (!this.crateAvailable[i]) continue;
      const ac = AMMO_CRATE_POS[i];
      const dx = ac.x - px, dy = ac.y - py, dz = ac.z - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        this.nearbyKind = 2;
        this.nearbyIndex = i;
      }
    }

    for (let i = 0; i < MAX_PICKUPS; i++) {
      if (!this.pActive[i]) continue;
      const dx = this.pX[i] - px, dy = this.pY[i] - py, dz = this.pZ[i] - pz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        this.nearbyKind = 1;
        this.nearbyIndex = i;
      }
    }
  }

  fireSingleRound(slot, def, player, eyeX, eyeY, eyeZ, yaw, pitch, entityWorld, input) {
    if (this.onSound) this.onSound('shot', def.id);
    slot.mag = Math.max(0, slot.mag - (def.alien ? 2 : 1));
    this.reloading = false;
    this.muzzleFlashTimer = 0.055;
    this.shotsFired++;
    this.blockShotsFired++;
    this.shotsByWeapon[def.id]++;

    const totalSpread = (def.spreadDeg + this.bloomDeg) * (1.0 - this.zoomBlend * 0.45) * DEG2RAD;
    this.bloomDeg = Math.min(def.bloomMax, this.bloomDeg + def.bloomAdd);

    player.recoilPitch = Math.min(0.18, player.recoilPitch + def.recoil);
    player.recoilYaw += (this.rng() - 0.5) * def.recoil * 0.4;
    input.triggerHaptic(0.18, Math.min(0.8, def.recoil * 9.0), 45);

    for (let p = 0; p < def.pellets; p++) {
      const sy = yaw + (this.rng() - 0.5) * 2.0 * totalSpread;
      const sp = pitch + (this.rng() - 0.5) * 2.0 * totalSpread;
      const cp = Math.cos(sp);
      const dx = Math.cos(sy) * cp;
      const dy = Math.sin(sy) * cp;
      const dz = Math.sin(sp);

      if (def.projSpd > 0) {
        this.spawnProjectile(def.id, eyeX + dx * 0.5, eyeY + dy * 0.5, eyeZ - 0.08 + dz * 0.5, dx * def.projSpd, dy * def.projSpd, dz * def.projSpd);
      } else {
        this.collision.raycast(eyeX, eyeY, eyeZ, dx, dy, dz, 130.0, entityWorld, this.rayHit);
        if (entityWorld) {
          const pIdx = 310 + ((entityWorld.impactCursor++) % (448 - 310));
          const color = getProjectileColor(def.id);
          entityWorld.pKind[pIdx] = 5;
          entityWorld.pColorR[pIdx] = color[0];
          entityWorld.pColorG[pIdx] = color[1];
          entityWorld.pColorB[pIdx] = color[2];
          entityWorld.pX[pIdx] = eyeX + dx * 1.5;
          entityWorld.pY[pIdx] = eyeY + dy * 1.5;
          entityWorld.pZ[pIdx] = eyeZ + dz * 1.5;
          entityWorld.pVX[pIdx] = dx * 240.0;
          entityWorld.pVY[pIdx] = dy * 240.0;
          entityWorld.pVZ[pIdx] = dz * 240.0;
          entityWorld.pSize[pIdx] = 0.04;
          entityWorld.pLife[pIdx] = 0.0;
          entityWorld.pMaxLife[pIdx] = 0.08;
        }
        if (this.rayHit.hit && entityWorld) {
          entityWorld.spawnImpactSpark(this.rayHit.x, this.rayHit.y, this.rayHit.z, this.rayHit.entityIdx >= 0, def.id);
          if (this.rayHit.entityIdx >= 0) {
            this.shotsHit++;
            this.blockShotsHit++;
            this.applyWeaponHitToEnemy(this.rayHit.entityIdx, def, this.rayHit, entityWorld, false);
          }
        }
      }
    }

    if (!def.alien && slot.mag === 0 && slot.reserve > 0) {
      this.startReload(def);
    }
  }

  applyWeaponHitToEnemy(eIdx, def, hitInfo, entityWorld, isMelee = false) {
    if (!entityWorld || !entityWorld.damageEnemy) return;
    let dmg = def.dmg;
    if (hitInfo && hitInfo.hitShield && !def.alien) {
      // Kinetic rounds deflect heavily off Jackal energy shields; plasma overloads them!
      dmg *= 0.15;
    } else if (hitInfo && hitInfo.isWeakPoint) {
      // Hunter exposed orange dorsal flesh weak-point!
      dmg *= 3.4;
    } else if (entityWorld.eType[eIdx] === 3 && !isMelee && def.splashR === 0) {
      // Hunter heavy front/side armor resists non-weak-point small arms!
      dmg *= 0.18;
    } else if (hitInfo && hitInfo.isHeadshot && (!entityWorld.eShield || entityWorld.eShield[eIdx] <= 0)) {
      dmg *= def.headMult;
    }

    const eType = entityWorld.eType[eIdx];
    const dropId = entityWorld.getDropWeaponForEnemy(eIdx);
    const ex = entityWorld.eX[eIdx], ey = entityWorld.eY[eIdx], ez = entityWorld.eZ[eIdx];
    const killed = entityWorld.damageEnemy(eIdx, dmg, def.alien, def.id);
    this.hitMarkerTimer = 0.13;
    if (this.onSound) this.onSound('hitmarker');
    if (killed) {
      this.killMarkerTimer = 0.24;
      this.totalKills++;
      this.blockKills++;
      this.killsByEnemyType[eType]++;
      if (isMelee) this.meleeKills++;
      this.killsByWeapon[def.id]++;
      if (hitInfo && hitInfo.isHeadshot && hitInfo.t > this.longestHeadshotM) {
        this.longestHeadshotM = hitInfo.t;
      }
      // Every killed enemy guaranteed-drops the 1 weapon it spawned carrying!
      if (dropId >= 0) {
        this.dropWeapon(dropId, ex, ey, ez + 0.08);
      }
    }
  }

  performMelee(player, fwdX, fwdY, fwdZ, isSword, entityWorld, input) {
    this.meleeTimer = isSword ? 0.55 : 0.48;
    this.reloading = false;
    const range = isSword ? 3.4 : 2.3;
    const slot = this.slots[this.activeSlot];
    if (isSword) {
      slot.mag = Math.max(0, slot.mag - 10);
      this.fireCooldown = 0.6;
    }

    // Lunge boost
    player.vx += fwdX * (isSword ? 7.5 : 3.2);
    player.vy += fwdY * (isSword ? 7.5 : 3.2);
    input.triggerHaptic(0.5, 0.75, 110);

    const eyeX = player.x, eyeY = player.y, eyeZ = player.z + player.eyeOffset;
    this.collision.raycast(eyeX, eyeY, eyeZ, fwdX, fwdY, fwdZ, range, entityWorld, this.rayHit);
    if (this.rayHit.hit && this.rayHit.entityIdx >= 0 && entityWorld && entityWorld.damageEnemy) {
      const eIdx = this.rayHit.entityIdx;
      const eType = entityWorld.eType[eIdx];
      const dropId = entityWorld.getDropWeaponForEnemy(eIdx);
      const ex = entityWorld.eX[eIdx], ey = entityWorld.eY[eIdx], ez = entityWorld.eZ[eIdx];
      const dmg = isSword ? 185.0 : 72.0;
      const killed = entityWorld.damageEnemy(eIdx, dmg, true, isSword ? WPN.SWORD : 0);
      this.hitMarkerTimer = 0.14;
      if (this.onSound) this.onSound('hitmarker');
      if (killed) {
        this.killMarkerTimer = 0.25;
        this.totalKills++;
        this.blockKills++;
        this.killsByEnemyType[eType]++;
        this.meleeKills++;
        if (isSword) this.killsByWeapon[WPN.SWORD]++;
        if (dropId >= 0) this.dropWeapon(dropId, ex, ey, ez + 0.08);
      }
    }
  }

  spawnProjectile(wpnId, x, y, z, vx, vy, vz) {
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      if (!this.prActive[i]) {
        this.prActive[i] = 1;
        this.prWpnId[i] = wpnId;
        this.prX[i] = x; this.prY[i] = y; this.prZ[i] = z;
        this.prVX[i] = vx; this.prVY[i] = vy; this.prVZ[i] = vz;
        this.prLife[i] = 3.5;
        return;
      }
    }
  }

  updateProjectiles(dt, player, entityWorld, input) {
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      if (!this.prActive[i]) continue;
      this.prLife[i] -= dt;
      if (this.prLife[i] <= 0) { this.prActive[i] = 0; continue; }

      const ox = this.prX[i], oy = this.prY[i], oz = this.prZ[i];
      const vx = this.prVX[i], vy = this.prVY[i], vz = this.prVZ[i];
      const spd = Math.hypot(vx, vy, vz) || 1.0;
      const stepDist = spd * dt;

      this.collision.raycast(ox, oy, oz, vx / spd, vy / spd, vz / spd, stepDist + 0.15, entityWorld, this.rayHit);
      if (this.rayHit.hit && this.rayHit.t <= stepDist + 0.08) {
        const def = WEAPON_DEFS[this.prWpnId[i]];
        if (def.splashR > 0) {
          this.detonateExplosion(this.rayHit.x, this.rayHit.y, this.rayHit.z, def.splashR, def.dmg, def.id, player, entityWorld, input);
        } else if (this.rayHit.entityIdx >= 0) {
          this.shotsHit++;
          this.blockShotsHit++;
          this.applyWeaponHitToEnemy(this.rayHit.entityIdx, def, this.rayHit, entityWorld, false);
        }
        if (entityWorld) entityWorld.spawnImpactSpark(this.rayHit.x, this.rayHit.y, this.rayHit.z, true, this.prWpnId[i]);
        this.prActive[i] = 0;
      } else {
        this.prX[i] += vx * dt;
        this.prY[i] += vy * dt;
        this.prZ[i] += vz * dt;
      }
    }
  }

  throwGrenade(ox, oy, oz, fwdX, fwdY, fwdZ, input) {
    const gType = this.activeGrenadeType;
    this.grenades[gType]--;
    this.grenadeThrowTimer = 0.42;
    this.reloading = false;
    input.triggerHaptic(0.25, 0.35, 65);
    if (this.onSound) this.onSound('grenade', gType);

    for (let i = 0; i < MAX_GRENADES; i++) {
      if (!this.grActive[i]) {
        this.grActive[i] = 1;
        this.grType[i] = gType;
        this.grX[i] = ox + fwdX * 0.45;
        this.grY[i] = oy + fwdY * 0.45;
        this.grZ[i] = oz - 0.10 + fwdZ * 0.45;
        this.grVX[i] = fwdX * 19.5;
        this.grVY[i] = fwdY * 19.5;
        this.grVZ[i] = fwdZ * 19.5 + 3.4;
        this.grFuse[i] = gType === 1 ? 2.1 : 1.75;
        this.grStuckEnt[i] = -1;
        return;
      }
    }
  }

  updateGrenades(dt, player, entityWorld, input) {
    for (let i = 0; i < MAX_GRENADES; i++) {
      if (!this.grActive[i]) continue;
      this.grFuse[i] -= dt;

      const stuck = this.grStuckEnt[i];
      if (stuck >= 0 && entityWorld && (!entityWorld.eAlive || entityWorld.eAlive[stuck])) {
        this.grX[i] = entityWorld.eX[stuck];
        this.grY[i] = entityWorld.eY[stuck];
        this.grZ[i] = entityWorld.eZ[stuck] + 1.05;
      } else {
        this.grVZ[i] -= 15.5 * dt;
        const vx = this.grVX[i], vy = this.grVY[i], vz = this.grVZ[i];
        const spd = Math.hypot(vx, vy, vz) || 1e-4;
        const step = spd * dt;

        this.collision.raycast(this.grX[i], this.grY[i], this.grZ[i], vx / spd, vy / spd, vz / spd, step + 0.12, entityWorld, this.rayHit);
        if (this.rayHit.hit && this.rayHit.t <= step + 0.06) {
          if (this.onSound) this.onSound('impact', this.grType[i]);
          if (this.grType[i] === 1) {
            // Plasma grenade sticks to enemies OR surfaces!
            this.grX[i] = this.rayHit.x;
            this.grY[i] = this.rayHit.y;
            this.grZ[i] = this.rayHit.z;
            this.grVX[i] = 0; this.grVY[i] = 0; this.grVZ[i] = 0;
            if (this.rayHit.entityIdx >= 0) {
              this.grStuckEnt[i] = this.rayHit.entityIdx;
            }
          } else {
            // Frag grenade bounces with 0.48 restitution
            const nx = this.rayHit.nx, ny = this.rayHit.ny, nz = this.rayHit.nz;
            const dot = vx * nx + vy * ny + vz * nz;
            this.grVX[i] = (vx - 2.0 * dot * nx) * 0.52;
            this.grVY[i] = (vy - 2.0 * dot * ny) * 0.52;
            this.grVZ[i] = (vz - 2.0 * dot * nz) * 0.45;
            this.grX[i] = this.rayHit.x + nx * 0.05;
            this.grY[i] = this.rayHit.y + ny * 0.05;
            this.grZ[i] = this.rayHit.z + nz * 0.05;
            // Shorten fuse slightly after first bounce (Halo frag behavior!)
            this.grFuse[i] = Math.min(this.grFuse[i], 1.05);
          }
        } else {
          this.grX[i] += vx * dt;
          this.grY[i] += vy * dt;
          this.grZ[i] += vz * dt;
        }
      }

      if (this.grFuse[i] <= 0) {
        if (this.onSound) this.onSound('explosion', this.grType[i]);
        const isPlasma = this.grType[i] === 1;
        this.detonateExplosion(
          this.grX[i], this.grY[i], this.grZ[i],
          isPlasma ? 5.8 : 6.4,
          isPlasma ? 210.0 : 175.0,
          isPlasma ? 7 : 0, player, entityWorld, input
        );
        this.grActive[i] = 0;
      }
    }
  }

  detonateExplosion(ex, ey, ez, radius, maxDmg, wpnId, player, entityWorld, input) {
    if (entityWorld) {
      entityWorld.spawnExplosionBurst(ex, ey, ez, wpnId);
      const ec = entityWorld.enemyCount;
      for (let i = 0; i < ec; i++) {
        if (entityWorld.eAlive && !entityWorld.eAlive[i]) continue;
        const d = Math.hypot(entityWorld.eX[i] - ex, entityWorld.eY[i] - ey, (entityWorld.eZ[i] + 1.0) - ez);
        if (d <= radius) {
          const eType = entityWorld.eType[i];
          const dropId = entityWorld.getDropWeaponForEnemy(i);
          const ox = entityWorld.eX[i], oy = entityWorld.eY[i], oz = entityWorld.eZ[i];
          const falloff = 1.0 - (d / radius) * 0.72;
          const killed = entityWorld.damageEnemy(i, maxDmg * falloff, true, wpnId);
          this.hitMarkerTimer = 0.14;
      if (this.onSound) this.onSound('hitmarker');
          if (killed) {
            this.killMarkerTimer = 0.25;
            this.totalKills++;
            this.blockKills++;
            this.killsByEnemyType[eType]++;
            if (wpnId >= 0) this.killsByWeapon[wpnId]++;
            else this.grenadeKills++;
            if (dropId >= 0) this.dropWeapon(dropId, ox, oy, oz + 0.08);
          }
        }
      }
    }

    // Nearby explosion rumble & player self-splash damage
    const pDist = Math.hypot(player.x - ex, player.y - ey, (player.z + 1.0) - ez);
    if (pDist < 18.0) {
      const rumble = clampVal(1.0 - pDist / 18.0, 0.15, 1.0);
      input.triggerHaptic(rumble * 0.8, rumble, 260);
      player.shakeAmp = Math.min(0.08, player.shakeAmp + rumble * 0.05);
      if (pDist < radius * 0.85) {
        player.takeDamage(maxDmg * 0.45 * (1.0 - pDist / (radius * 0.85)), ex, ey, input);
      }
    }
  }
}