// Zero-Allocation Structure-of-Arrays (SoA) Simulation & Section 3 Autonomous AI for Enemies, Vehicles, Dropship & FX

import { VEHICLE_SPAWNS, DEG2RAD } from './constants.js';
import { clampVal } from './constants_ext.js';
import { sampleTerrainHeight } from './world_gen.js';
import { createRng } from './math.js';
import { buildAllGameMeshes } from './models_gen.js';
import { getProjectileColor } from './projectile_colors.js';

export function buildEntityMeshes() {
  return buildAllGameMeshes();
}

// Up to 56 enemies + 56 enemy-held weapons + 1 player viewmodel + 32 pickups + 64 projectiles/grenades + 5 vehicles + 1 dropship + 14 shields
export const MAX_INSTANCES = 272;
export const INSTANCE_FLOATS = 16;
export const MAX_PARTICLES = 448;
export const PARTICLE_FLOATS = 8;

const MAX_ENEMY_PROJ = 64;
const MAX_ENEMY_GREN = 10;

// AI Behavioral States (Doc Section 3)
const AI_ADVANCE  = 0;
const AI_COMBAT   = 1;
const AI_PANIC    = 2; // Grunts flee when nearby Elite leader dies
const AI_RETREAT  = 3; // Elites fall back to recharge broken shields
const AI_DODGE    = 4; // Elites leap sideways to dodge nearby grenades
const AI_PEEK     = 5; // Jackals peek out from behind curved cyan arm shield
const AI_BASH     = 6; // Hunters close-range shield-bash lunge + recovery

export class EntityWorld {
  constructor(seed) {
    this.rng = createRng(seed);
    this.stressActive = false;
    this.difficultyMult = 1.0; // Round 4 = 1.00 Heroic baseline

    // SoA Enemy State (64 slots)
    this.enemyCount = 0;
    this.eAlive = new Uint8Array(64);
    this.eType = new Uint8Array(64);     // 0=Grunt, 1=Jackal, 2=Elite, 3=Hunter
    this.eRank = new Uint8Array(64);     // Elite: 0=Minor Blue, 1=Major Red, 2=Ultra White; Jackal: 1=Sniper (R5+)
    this.eWeapon = new Uint8Array(64);   // Exact weapon ID carried & guaranteed-dropped on death
    this.eState = new Uint8Array(64);
    this.ePartner = new Int8Array(64).fill(-1); // Hunter pair partner index
    this.eHp = new Float32Array(64);
    this.eMaxHp = new Float32Array(64);
    this.eShield = new Float32Array(64);
    this.eMaxShield = new Float32Array(64);
    this.eShieldDelay = new Float32Array(64);
    this.eHitFlash = new Float32Array(64);

    this.eX = new Float32Array(64);
    this.eY = new Float32Array(64);
    this.eZ = new Float32Array(64);
    this.eVX = new Float32Array(64);
    this.eVY = new Float32Array(64);
    this.ePrevX = new Float32Array(64);
    this.ePrevY = new Float32Array(64);
    this.ePrevZ = new Float32Array(64);
    this.eYaw = new Float32Array(64);
    this.ePrevYaw = new Float32Array(64);

    this.eHomeX = new Float32Array(64);
    this.eHomeY = new Float32Array(64);
    this.eHomeZ = new Float32Array(64);
    this.ePhase = new Float32Array(64);
    this.eRadius = new Float32Array(64);
    this.eSpeed = new Float32Array(64);
    this.eStateTimer = new Float32Array(64);
    this.eFireTimer = new Float32Array(64);
    this.eGrenTimer = new Float32Array(64);
    this.eStrafeDir = new Int8Array(64);

    // Enemy Projectiles Pool (Plasma Bolts, Homing Needler Shards, Carbine Beams, Arcing Fuel Rods)
    this.epActive = new Uint8Array(MAX_ENEMY_PROJ);
    this.epKind = new Uint8Array(MAX_ENEMY_PROJ); // 7=plasmaPistol, 8=plasmaRifle, 9=carbine, 10=needler, 12=fuelRod
    this.epX = new Float32Array(MAX_ENEMY_PROJ);
    this.epY = new Float32Array(MAX_ENEMY_PROJ);
    this.epZ = new Float32Array(MAX_ENEMY_PROJ);
    this.epVX = new Float32Array(MAX_ENEMY_PROJ);
    this.epVY = new Float32Array(MAX_ENEMY_PROJ);
    this.epVZ = new Float32Array(MAX_ENEMY_PROJ);
    this.epDmg = new Float32Array(MAX_ENEMY_PROJ);
    this.epLife = new Float32Array(MAX_ENEMY_PROJ);
    this.epOwnerX = new Float32Array(MAX_ENEMY_PROJ);
    this.epOwnerY = new Float32Array(MAX_ENEMY_PROJ);

    // Enemy Thrown Plasma Grenades Pool (Grunts occasionally lob glowing plasma grenades!)
    this.egActive = new Uint8Array(MAX_ENEMY_GREN);
    this.egX = new Float32Array(MAX_ENEMY_GREN);
    this.egY = new Float32Array(MAX_ENEMY_GREN);
    this.egZ = new Float32Array(MAX_ENEMY_GREN);
    this.egVX = new Float32Array(MAX_ENEMY_GREN);
    this.egVY = new Float32Array(MAX_ENEMY_GREN);
    this.egVZ = new Float32Array(MAX_ENEMY_GREN);
    this.egFuse = new Float32Array(MAX_ENEMY_GREN);

    // SoA Vehicles (exact 5 vehicles from Doc Section 6)
    this.vKind = new Uint8Array(5); // 0=gungoose, 1=ghost
    this.vX = new Float32Array(5);
    this.vY = new Float32Array(5);
    this.vZ = new Float32Array(5);
    this.vPrevX = new Float32Array(5);
    this.vPrevY = new Float32Array(5);
    this.vPrevZ = new Float32Array(5);
    this.vYaw = new Float32Array(5);
    this.vPrevYaw = new Float32Array(5);

    // Harbinger / Phantom Dropship state (hovers 15m above North Bridge during wave drops & 5:00 extraction!)
    this.dropshipActive = 0;
    this.dropshipTimer = 0;
    this.dropX = 0; this.dropY = 80; this.dropZ = 18.25; this.dropYaw = -Math.PI * 0.5;
    this.dropPrevX = 0; this.dropPrevY = 80; this.dropPrevZ = 18.25; this.dropPrevYaw = -Math.PI * 0.5;

    // SoA Particles
    this.pCount = MAX_PARTICLES;
    this.pX = new Float32Array(MAX_PARTICLES);
    this.pY = new Float32Array(MAX_PARTICLES);
    this.pZ = new Float32Array(MAX_PARTICLES);
    this.pVX = new Float32Array(MAX_PARTICLES);
    this.pVY = new Float32Array(MAX_PARTICLES);
    this.pVZ = new Float32Array(MAX_PARTICLES);
    this.pSize = new Float32Array(MAX_PARTICLES);
    this.pLife = new Float32Array(MAX_PARTICLES);
    this.pMaxLife = new Float32Array(MAX_PARTICLES);
    this.pKind = new Uint8Array(MAX_PARTICLES);
    this.pColorR = new Float32Array(MAX_PARTICLES);
    this.pColorG = new Float32Array(MAX_PARTICLES);
    this.pColorB = new Float32Array(MAX_PARTICLES);

    // Contiguous GPU Instance & Particle Staging Buffers
    this.instanceData = new Float32Array(MAX_INSTANCES * INSTANCE_FLOATS);
    this.particleData = new Float32Array(MAX_PARTICLES * PARTICLE_FLOATS);

    // 22 Archetype Batch Slots:
    // 0..3: grunt, jackal, elite, hunter | 4..6: ghost, gungoose, phantom | 7..19: wpn_0..wpn_12 | 20: ordnance | 21: jackalShield
    this.batchStart = new Uint32Array(22);
    this.batchCount = new Uint32Array(22);
    this.impactCursor = 310;
    this.prevVmX = 0; this.prevVmY = -55; this.prevVmZ = 1.6; this.prevVmYaw = 1.57;

    this.rayScratch = { hit: false, t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 1, entityIdx: -1 };
    this.enemyCollisionState = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

    this.resetVehicles();
    this.initAmbientParticles();
  }

  setRoundDifficulty(roundNum) {
    // Round 4 = 1.00 (Halo 3 Heroic baseline); Rounds 1-3 ramp up; Rounds 5-10 climb gently without becoming Legendary
    if (roundNum <= 1) this.difficultyMult = 0.72;
    else if (roundNum === 2) this.difficultyMult = 0.82;
    else if (roundNum === 3) this.difficultyMult = 0.91;
    else if (roundNum === 4) this.difficultyMult = 1.00;
    else this.difficultyMult = Math.min(1.30, 1.00 + (roundNum - 4) * 0.042);
  }

  clearAllEnemies() {
    this.eAlive.fill(0);
    this.enemyCount = 0;
    this.epActive.fill(0);
    this.egActive.fill(0);
  }

  // Phantom extraction at 5:00 round end (Doc Section 1: "Anything still alive at 5:00 is pulled out by Phantom dropships")
  extractSurvivingEnemies() {
    let extracted = 0;
    for (let i = 0; i < this.enemyCount; i++) {
      if (this.eAlive[i]) {
        this.spawnImpactSpark(this.eX[i], this.eY[i], this.eZ[i] + 1.2, true);
        this.eAlive[i] = 0;
        extracted++;
      }
    }
    this.epActive.fill(0);
    this.egActive.fill(0);
    this.summonDropship(4.5);
    return extracted;
  }

  summonDropship(durationSec = 7.0) {
    this.dropshipActive = 1;
    this.dropshipTimer = Math.max(this.dropshipTimer, durationSec);
  }

  aliveEnemyCount() {
    let c = 0;
    for (let i = 0; i < this.enemyCount; i++) {
      if (this.eAlive[i]) c++;
    }
    return c;
  }

  aliveHunterCount() {
    let c = 0;
    for (let i = 0; i < this.enemyCount; i++) {
      if (this.eAlive[i] && this.eType[i] === 3) c++;
    }
    return c;
  }

  // Exact User-Specified Weapon Assignment Rules:
  // - Grunts: Needler (10) or Plasma Pistol (7)
  // - Jackals: Needler (10), Plasma Pistol (7), or Carbine (9) (Sniper Jackals R5+ use Carbine 9)
  // - Elites: Minor/Major only Plasma Rifle (8); Ultra (R8+) randomized Plasma Rifle (8) or Energy Sword (11)
  // - Hunters: Fuel Rod Gun (12)
  assignWeaponForEnemy(type, rank) {
    const r = this.rng();
    if (type === 0) return r < 0.50 ? 10 : 7;
    if (type === 1) {
      if (rank === 1) return 9; // Sniper Jackal (Round 5+)
      return r < 0.34 ? 10 : (r < 0.67 ? 7 : 9);
    }
    if (type === 2) {
      if (rank === 2) return r < 0.50 ? 8 : 11; // Ultra Elite (Round 8+)
      return 8;
    }
    return 12; // Hunter -> Fuel Rod Gun
  }

  initEnemyVitality(i, type, rank) {
    this.eAlive[i] = 1;
    this.eHitFlash[i] = 0;
    this.eShieldDelay[i] = 0;
    this.eWeapon[i] = this.assignWeaponForEnemy(type, rank);
    this.eState[i] = AI_ADVANCE;
    this.eStateTimer[i] = 0.5 + this.rng() * 1.2;
    this.eFireTimer[i] = 0.6 + this.rng() * 1.4;
    this.eGrenTimer[i] = 8.0 + this.rng() * 9.0;
    this.eStrafeDir[i] = this.rng() < 0.5 ? -1 : 1;
    this.ePartner[i] = -1;

    const dm = 0.85 + 0.15 * this.difficultyMult;
    if (type === 0) {
      this.eMaxHp[i] = 44 * dm; this.eMaxShield[i] = 0;
    } else if (type === 1) {
      this.eMaxHp[i] = 56 * dm; this.eMaxShield[i] = 0;
    } else if (type === 2) {
      this.eMaxHp[i] = (80 + rank * 20) * dm;
      this.eMaxShield[i] = (75 + rank * 38) * dm;
    } else {
      this.eMaxHp[i] = 380 * dm; this.eMaxShield[i] = 0;
    }
    this.eHp[i] = this.eMaxHp[i];
    this.eShield[i] = this.eMaxShield[i];
  }

  // Spawn single enemy into a free slot; returns slot index (or -1 if all 64 slots full)
  spawnEnemy(type, rank, x, y, z) {
    let slot = -1;
    for (let i = 0; i < this.enemyCount; i++) {
      if (!this.eAlive[i]) { slot = i; break; }
    }
    if (slot === -1) {
      if (this.enemyCount >= 64) return -1;
      slot = this.enemyCount++;
    }

    this.eType[slot] = type;
    this.eRank[slot] = rank;
    this.initEnemyVitality(slot, type, rank);
    this.eX[slot] = x; this.eY[slot] = y; this.eZ[slot] = z;
    this.eVX[slot] = 0; this.eVY[slot] = 0;
    this.ePrevX[slot] = x; this.ePrevY[slot] = y; this.ePrevZ[slot] = z;
    this.eHomeX[slot] = x; this.eHomeY[slot] = y; this.eHomeZ[slot] = z;
    this.ePhase[slot] = this.rng() * Math.PI * 2;
    this.eRadius[slot] = type === 3 ? 1.4 : 2.0;
    this.eSpeed[slot] = type === 3 ? 2.5 : (type === 2 ? (this.eWeapon[slot] === 11 ? 5.8 : 4.3) : (type === 1 ? 3.7 : 3.4));
    this.eYaw[slot] = Math.atan2(-55.0 - y, 0.0 - x);
    this.ePrevYaw[slot] = this.eYaw[slot];
    return slot;
  }

  // Hunters ALWAYS spawn in pairs (never odd numbers!)
  spawnHunterPair(xCenter, yCenter, zDeck) {
    this.summonDropship(8.0);
    const sA = this.spawnEnemy(3, 0, xCenter - 1.85, yCenter, zDeck);
    const sB = this.spawnEnemy(3, 0, xCenter + 1.85, yCenter, zDeck);
    if (sA >= 0 && sB >= 0) {
      this.ePartner[sA] = sB;
      this.ePartner[sB] = sA;
    }
  }

  damageEnemy(i, dmg, isPlasma, weaponId = 0) {
    if (i < 0 || i >= this.enemyCount || !this.eAlive[i]) return false;
    this.eHitFlash[i] = 0.14;
    this.eShieldDelay[i] = 4.5;

    if (this.eShield[i] > 0) {
      const sMult = isPlasma ? 1.65 : 0.85;
      const sDmg = dmg * sMult;
      if (this.eShield[i] >= sDmg) {
        this.eShield[i] -= sDmg;
        return false;
      }
      const rem = (sDmg - this.eShield[i]) / sMult;
      this.eShield[i] = 0;
      this.eHp[i] -= rem;
      // Doc Section 3: Elites fall back to recharge shields when broken!
      if (this.eType[i] === 2 && this.eWeapon[i] !== 11) {
        this.eState[i] = AI_RETREAT;
        this.eStateTimer[i] = 4.2;
      }
    } else {
      this.eHp[i] -= dmg;
    }

    if (this.eHp[i] <= 0) {
      this.eAlive[i] = 0;
      this.spawnImpactSpark(this.eX[i], this.eY[i], this.eZ[i] + 1.0, true, weaponId);
      // Doc Section 3: Grunts panic and flee when their Elite leader dies!
      if (this.eType[i] === 2) {
        const lx = this.eX[i], ly = this.eY[i];
        for (let g = 0; g < this.enemyCount; g++) {
          if (this.eAlive[g] && this.eType[g] === 0) {
            if (Math.hypot(this.eX[g] - lx, this.eY[g] - ly) < 17.0) {
              this.eState[g] = AI_PANIC;
              this.eStateTimer[g] = 4.5;
            }
          }
        }
      }
      return true;
    }
    return false;
  }

  getDropWeaponForEnemy(i) {
    return this.eWeapon[i];
  }

  spawnImpactSpark(x, y, z, bright, weaponId = 0) {
    const color = getProjectileColor(weaponId);
    for (let k = 0; k < (bright ? 6 : 3); k++) {
      const idx = 310 + ((this.impactCursor++) % (MAX_PARTICLES - 310));
      this.pKind[idx] = 5;
      this.pColorR[idx] = color[0]; this.pColorG[idx] = color[1]; this.pColorB[idx] = color[2];
      this.pX[idx] = x; this.pY[idx] = y; this.pZ[idx] = z;
      this.pVX[idx] = (this.rng() - 0.5) * 9.0;
      this.pVY[idx] = (this.rng() - 0.5) * 9.0;
      this.pVZ[idx] = 1.5 + this.rng() * 6.0;
      this.pSize[idx] = bright ? 0.11 : 0.06;
      this.pLife[idx] = 0.005;
      this.pMaxLife[idx] = bright ? 0.34 : 0.18;
    }
  }

  spawnExplosionBurst(x, y, z, weaponId = 0) {
    const color = getProjectileColor(weaponId);
    for (let k = 0; k < 28; k++) {
      const idx = 310 + ((this.impactCursor++) % (MAX_PARTICLES - 310));
      this.pKind[idx] = 5;
      this.pColorR[idx] = color[0]; this.pColorG[idx] = color[1]; this.pColorB[idx] = color[2];
      this.pX[idx] = x + (this.rng() - 0.5) * 0.6;
      this.pY[idx] = y + (this.rng() - 0.5) * 0.6;
      this.pZ[idx] = z + (this.rng() - 0.5) * 0.6;
      this.pVX[idx] = (this.rng() - 0.5) * 16.0;
      this.pVY[idx] = (this.rng() - 0.5) * 16.0;
      this.pVZ[idx] = 2.0 + this.rng() * 11.0;
      this.pSize[idx] = 0.18 + this.rng() * 0.25;
      this.pLife[idx] = 0.005;
      this.pMaxLife[idx] = 0.55 + this.rng() * 0.45;
    }
  }

  resetVehicles() {
    for (let i = 0; i < VEHICLE_SPAWNS.length; i++) {
      const sp = VEHICLE_SPAWNS[i];
      this.vKind[i] = sp.kind === 'ghost' ? 1 : 0;
      this.vX[i] = sp.x;
      this.vY[i] = sp.y;
      let gz = sampleTerrainHeight(sp.x, sp.y);
      if (sp.x < -54 && Math.abs(sp.y) < 8) gz = 0.36;
      else if (Math.abs(sp.x) < 15 && sp.y < -45) gz = 0.03;
      this.vZ[i] = gz;
      this.vYaw[i] = sp.yawDeg * DEG2RAD;
      this.vPrevX[i] = this.vX[i];
      this.vPrevY[i] = this.vY[i];
      this.vPrevZ[i] = this.vZ[i];
      this.vPrevYaw[i] = this.vYaw[i];
    }
  }

  initAmbientParticles() {
    const rng = this.rng;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (i < 130) { this.pKind[i] = 0; this.respawnParticle(i, rng() * 4.0); }
      else if (i < 310) { this.pKind[i] = 1; this.respawnParticle(i, rng() * 8.0); }
      else { this.pKind[i] = 2; this.respawnParticle(i, rng() * 2.0); }
    }
  }

  respawnParticle(i, initialAge = 0) {
    const rng = this.rng;
    const kind = this.pKind[i];
    if (kind === 0) {
      if (rng() < 0.75) {
        this.pX[i] = -50.4 + (rng() - 0.5) * 6.5;
        this.pY[i] = 7.6 + (rng() - 0.5) * 5.0;
        this.pZ[i] = 0.6 + rng() * 1.4;
      } else {
        const s = rng() < 0.65 ? -1 : 1;
        this.pX[i] = s < 0 ? -4.5 + (rng() - 0.5) * 1.4 : 4.6 + (rng() - 0.5) * 1.2;
        this.pY[i] = s < 0 ? -34.4 + (rng() - 0.5) * 2.0 : -29.8 + (rng() - 0.5) * 1.2;
        this.pZ[i] = 0.4 + rng() * 0.5;
      }
      this.pVX[i] = 1.35 + rng() * 1.1;
      this.pVY[i] = (rng() - 0.5) * 0.7;
      this.pVZ[i] = 1.1 + rng() * 1.5;
      this.pSize[i] = 0.022 + rng() * 0.028;
      this.pMaxLife[i] = 2.6 + rng() * 2.2;
    } else if (kind === 1) {
      this.pX[i] = (rng() * 2.0 - 1.0) * 78.0;
      this.pY[i] = (rng() * 2.0 - 1.0) * 72.0;
      const gz = Math.max(-0.1, sampleTerrainHeight(this.pX[i], this.pY[i]));
      this.pZ[i] = gz + 0.25 + rng() * 0.95;
      this.pVX[i] = 3.2 + rng() * 2.0;
      this.pVY[i] = (rng() - 0.5) * 0.5;
      this.pVZ[i] = (rng() - 0.5) * 0.12;
      this.pSize[i] = 1.35 + rng() * 1.6;
      this.pMaxLife[i] = 5.0 + rng() * 4.0;
    } else {
      const idx = (rng() * Math.max(1, this.enemyCount)) | 0;
      this.pX[i] = this.enemyCount > 0 ? this.eX[idx] : (rng() - 0.5) * 30.0;
      this.pY[i] = this.enemyCount > 0 ? this.eY[idx] : (rng() - 0.5) * 30.0;
      this.pZ[i] = (this.enemyCount > 0 ? this.eZ[idx] : 3.0) + 1.1;
      const ang = Math.atan2(-this.pY[i], -this.pX[i]) + (rng() - 0.5) * 0.35;
      this.pVX[i] = Math.cos(ang) * 22.0;
      this.pVY[i] = Math.sin(ang) * 22.0;
      this.pVZ[i] = (rng() - 0.45) * 2.2;
      this.pSize[i] = 0.22 + rng() * 0.12;
      this.pMaxLife[i] = 0.9 + rng() * 0.7;
    }
    this.pLife[i] = initialAge % this.pMaxLife[i];
    this.pX[i] += this.pVX[i] * this.pLife[i] * 0.35;
    this.pY[i] += this.pVY[i] * this.pLife[i] * 0.35;
    this.pZ[i] += this.pVZ[i] * this.pLife[i] * 0.35;
  }

  // Round-10 Stress Workload for ?bench=1 (56 simultaneous enemies: 22G, 14J, 14E, 6H)
  activateRound10Stress(enable) {
    this.stressActive = enable;
    this.dropshipActive = enable ? 1 : 0;
    this.dropshipTimer = enable ? 9999 : 0;
    if (!enable) {
      this.clearAllEnemies();
      this.resetVehicles();
      return;
    }

    const rng = this.rng;
    this.enemyCount = 56;
    for (let i = 0; i < 56; i++) {
      let type = 0;
      if (i >= 50) type = 3;
      else if (i >= 36) type = 2;
      else if (i >= 22) type = 1;
      this.eType[i] = type;
      this.eRank[i] = (i % 3);
      this.initEnemyVitality(i, type, this.eRank[i]);

      let hx = 0, hy = 0, hz = 0;
      if (type === 3) {
        const pairIdx = ((i - 50) / 2) | 0;
        const side = (i % 2 === 0) ? -1.8 : 1.8;
        if (pairIdx === 0) { hx = side; hy = 38.0; hz = 3.25; }
        else if (pairIdx === 1) { hx = side * 2.2; hy = 12.5; hz = 3.0; }
        else { hx = side * 1.9; hy = -29.0; hz = 0.05; }
      } else {
        const zone = i % 20;
        if (zone < 8) {
          const a = rng() * Math.PI * 2, rad = 4.5 + rng() * 13.5;
          hx = Math.cos(a) * rad; hy = Math.sin(a) * rad; hz = 3.0;
        } else if (zone < 12) {
          hx = (rng() - 0.5) * 5.8; hy = 28.0 + rng() * 46.0; hz = 3.25;
        } else if (zone < 15) {
          hx = -54.0 + (rng() - 0.5) * 22.0; hy = (rng() - 0.5) * 24.0; hz = sampleTerrainHeight(hx, hy);
        } else if (zone < 17) {
          hx = 58.5 + rng() * 7.0; hy = -7.0 + rng() * 23.0; hz = 12.0;
        } else {
          hx = (rng() - 0.5) * 22.0; hy = -62.0 + rng() * 15.0; hz = 0.03;
        }
      }
      this.eHomeX[i] = hx; this.eHomeY[i] = hy; this.eHomeZ[i] = hz;
      this.eX[i] = hx; this.eY[i] = hy; this.eZ[i] = hz;
      this.ePrevX[i] = hx; this.ePrevY[i] = hy; this.ePrevZ[i] = hz;
      this.ePhase[i] = rng() * Math.PI * 2;
      this.eRadius[i] = type === 3 ? 1.4 : (1.6 + rng() * 2.4);
      this.eSpeed[i] = type === 3 ? 1.3 : (1.8 + rng() * 1.4);
      this.eYaw[i] = Math.atan2(-hy, -hx);
      this.ePrevYaw[i] = this.eYaw[i];
    }
  }

  fireEnemyShot(eIdx, player) {
    const wpn = this.eWeapon[eIdx];
    if (wpn === 11) return; // Energy Sword uses melee slash

    for (let p = 0; p < MAX_ENEMY_PROJ; p++) {
      if (this.epActive[p]) continue;
      const ex = this.eX[eIdx], ey = this.eY[eIdx];
      const hOff = this.eType[eIdx] === 3 ? 1.75 : (this.eType[eIdx] === 2 ? 1.55 : 1.0);
      const ez = this.eZ[eIdx] + hOff;

      const tx = player.x + player.vx * 0.18;
      const ty = player.y + player.vy * 0.18;
      const tz = player.z + player.eyeOffset * 0.78;
      let dx = tx - ex, dy = ty - ey, dz = tz - ez;
      const dist = Math.hypot(dx, dy, dz) || 1.0;
      dx /= dist; dy /= dist; dz /= dist;

      // Fair Heroic dispersion (never unfair pinpoint Legendary auto-aim!)
      const spread = (wpn === 9 ? 0.022 : (wpn === 12 ? 0.045 : 0.065)) / Math.sqrt(this.difficultyMult);
      dx += (this.rng() - 0.5) * spread;
      dy += (this.rng() - 0.5) * spread;
      dz += (this.rng() - 0.5) * spread * 0.7;
      const nl = Math.hypot(dx, dy, dz) || 1.0;
      dx /= nl; dy /= nl; dz /= nl;

      let spd = 28.0;
      let dmg = 10.5 * this.difficultyMult;
      if (wpn === 9) { spd = 62.0; dmg = (this.eRank[eIdx] === 1 ? 26.0 : 14.0) * this.difficultyMult; }
      else if (wpn === 10) { spd = 22.0; dmg = 8.5 * this.difficultyMult; }
      else if (wpn === 12) { spd = 31.0; dmg = 42.0 * this.difficultyMult; dz += 0.06; } // Fuel rod slight arc
      else if (wpn === 8)  { spd = 33.0; dmg = 11.5 * this.difficultyMult; }

      this.epActive[p] = 1;
      this.epKind[p] = wpn;
      this.epX[p] = ex + dx * 0.7;
      this.epY[p] = ey + dy * 0.7;
      this.epZ[p] = ez + dz * 0.4;
      this.epVX[p] = dx * spd;
      this.epVY[p] = dy * spd;
      this.epVZ[p] = dz * spd;
      this.epDmg[p] = dmg;
      this.epLife[p] = 3.2;
      this.epOwnerX[p] = ex;
      this.epOwnerY[p] = ey;
      return;
    }
  }

  throwEnemyPlasmaGrenade(eIdx, player) {
    for (let g = 0; g < MAX_ENEMY_GREN; g++) {
      if (this.egActive[g]) continue;
      const ex = this.eX[eIdx], ey = this.eY[eIdx], ez = this.eZ[eIdx] + 1.0;
      const dx = player.x - ex, dy = player.y - ey;
      const dist = Math.hypot(dx, dy) || 1.0;
      const flightT = clampVal(dist / 15.0, 0.7, 1.45);
      this.egActive[g] = 1;
      this.egX[g] = ex; this.egY[g] = ey; this.egZ[g] = ez;
      this.egVX[g] = (dx / flightT) + (this.rng() - 0.5) * 1.5;
      this.egVY[g] = (dy / flightT) + (this.rng() - 0.5) * 1.5;
      this.egVZ[g] = ((player.z - ez) / flightT) + 0.5 * 14.0 * flightT;
      this.egFuse[g] = flightT + 1.15;
      return;
    }
  }

  // Autonomous Section 3 AI + Navigation Step (zero allocations!)
  stepGameplayAI(dt, player, weaponSys, collision, input) {
    const ec = this.enemyCount;
    const px = player.x, py = player.y, pz = player.z;
    const playerOnPlatform = (Math.hypot(px, py) < 20.5 && pz >= 2.5);

    for (let i = 0; i < ec; i++) {
      if (!this.eAlive[i]) continue;
      if (this.eHitFlash[i] > 0) this.eHitFlash[i] = Math.max(0, this.eHitFlash[i] - dt);

      this.ePrevX[i] = this.eX[i];
      this.ePrevY[i] = this.eY[i];
      this.ePrevZ[i] = this.eZ[i];
      this.ePrevYaw[i] = this.eYaw[i];

      const type = this.eType[i];
      const wpn = this.eWeapon[i];
      const ex = this.eX[i], ey = this.eY[i], ez = this.eZ[i];

      // Elite shield recharge after 4.5s without taking damage
      if (this.eMaxShield[i] > 0) {
        if (this.eShieldDelay[i] > 0) {
          this.eShieldDelay[i] -= dt;
        } else if (this.eShield[i] < this.eMaxShield[i]) {
          this.eShield[i] = Math.min(this.eMaxShield[i], this.eShield[i] + 38.0 * dt);
        }
      }

      this.eStateTimer[i] -= dt;
      this.eFireTimer[i] -= dt;
      this.eGrenTimer[i] -= dt;

      // Elites scan nearby player grenades to dodge! (Doc Section 3)
      if (type === 2 && this.eState[i] !== AI_DODGE && weaponSys) {
        for (let g = 0; g < weaponSys.grActive.length; g++) {
          if (weaponSys.grActive[g] && Math.hypot(weaponSys.grX[g] - ex, weaponSys.grY[g] - ey) < 5.8) {
            this.eState[i] = AI_DODGE;
            this.eStateTimer[i] = 0.48;
            this.eStrafeDir[i] = (this.rng() < 0.5) ? -1 : 1;
            break;
          }
        }
      }

      // Compute navigation waypoint toward player (respecting North Bridge edges, Platform ramps & East Ridge switchback!)
      let goalX = px, goalY = py;
      const onNorthBridge = (ey > 24.5 && Math.abs(ex) < 4.5 && ez > 2.2);
      const onEastRidge = (ex > 54.0 && ez > 8.5);
      const isSniperJackal = (type === 1 && this.eRank[i] === 1);

      if (onNorthBridge && py < 22.0) {
        // March south down bridge centerline first so never stepping off into the 25m ravine!
        goalX = clampVal(px * 0.2, -2.4, 2.4);
        goalY = 20.0;
      } else if (onEastRidge && !isSniperJackal && px < 48.0) {
        // Descend East Sniper Ridge south switchback ramp
        if (ey > -10.0) { goalX = 63.0; goalY = -12.0; }
        else if (ex > 57.5) { goalX = 55.0; goalY = -20.5; }
        else { goalX = 49.0; goalY = -9.5; }
      } else if (playerOnPlatform && ez < 2.2 && Math.hypot(ex, ey) > 19.5) {
        // Route to closest of the 3 ground cardinal ramps (East +26,0 | West -26,0 | South 0,-26)
        const dE = Math.hypot(ex - 26.5, ey);
        const dW = Math.hypot(ex + 26.5, ey);
        const dS = Math.hypot(ex, ey + 26.5);
        if (dS <= dE && dS <= dW) { goalX = 0.0; goalY = -26.0; }
        else if (dE <= dW)        { goalX = 26.0; goalY = 0.0; }
        else                      { goalX = -26.0; goalY = 0.0; }
      }

      const toPlX = px - ex, toPlY = py - ey;
      const distPlayer = Math.hypot(toPlX, toPlY) || 1.0;
      const dirPlX = toPlX / distPlayer, dirPlY = toPlY / distPlayer;

      const toGoalX = goalX - ex, toGoalY = goalY - ey;
      const distGoal = Math.hypot(toGoalX, toGoalY) || 1.0;
      const gX = toGoalX / distGoal, gY = toGoalY / distGoal;
      const perpX = -dirPlY * this.eStrafeDir[i], perpY = dirPlX * this.eStrafeDir[i];

      let moveVX = 0, moveVY = 0;
      let targetYaw = Math.atan2(toPlY, toPlX);
      const spd = this.eSpeed[i];

      if (this.eState[i] === AI_PANIC) {
        // Grunts fleeing in panic waving wildly when Elite leader dies!
        const zig = Math.sin(this.eStateTimer[i] * 9.0 + i) * 0.65;
        moveVX = (-dirPlX + perpX * zig) * 4.5;
        moveVY = (-dirPlY + perpY * zig) * 4.5;
        targetYaw = Math.atan2(moveVY, moveVX);
        if (this.eStateTimer[i] <= 0) this.eState[i] = AI_ADVANCE;
      } else if (this.eState[i] === AI_DODGE) {
        // Elite lateral grenade dodge leap!
        moveVX = perpX * 7.4 - dirPlX * 1.5;
        moveVY = perpY * 7.4 - dirPlY * 1.5;
        if (this.eStateTimer[i] <= 0) this.eState[i] = AI_COMBAT;
      } else if (this.eState[i] === AI_RETREAT) {
        // Elite falling back to recharge broken shields
        moveVX = (-dirPlX * 0.8 + perpX * 0.6) * spd;
        moveVY = (-dirPlY * 0.8 + perpY * 0.6) * spd;
        if (this.eStateTimer[i] <= 0 || this.eShield[i] >= this.eMaxShield[i] * 0.8) {
          this.eState[i] = AI_COMBAT;
        }
      } else if (type === 0) {
        // GRUNT: rush in packs to 11m, strafe slightly, fire bursts & occasionally throw plasma grenades
        if (distPlayer > 12.0 || distGoal < distPlayer * 0.7) {
          moveVX = (gX * 0.88 + perpX * 0.25) * spd;
          moveVY = (gY * 0.88 + perpY * 0.25) * spd;
        } else {
          if (this.eStateTimer[i] <= 0) {
            this.eStrafeDir[i] = -this.eStrafeDir[i];
            this.eStateTimer[i] = 1.4 + this.rng() * 1.2;
          }
          moveVX = perpX * spd * 0.55;
          moveVY = perpY * spd * 0.55;
        }
        if (this.eGrenTimer[i] <= 0 && distPlayer > 8.0 && distPlayer < 23.0) {
          this.throwEnemyPlasmaGrenade(i, player);
          this.eGrenTimer[i] = 12.0 + this.rng() * 10.0;
        }
      } else if (type === 1) {
        // JACKAL: hold range (18-28m, or 28-52m Sniper), guard behind cyan shield & peek to shoot!
        const prefMin = isSniperJackal ? 24.0 : 15.0;
        const prefMax = isSniperJackal ? 48.0 : 27.0;
        if (this.eStateTimer[i] <= 0) {
          this.eState[i] = (this.eState[i] === AI_PEEK) ? AI_COMBAT : AI_PEEK;
          this.eStateTimer[i] = (this.eState[i] === AI_PEEK) ? 1.5 : 1.3;
          this.eStrafeDir[i] = -this.eStrafeDir[i];
        }
        if (isSniperJackal && onEastRidge) {
          moveVX = perpX * 1.2; moveVY = perpY * 1.2;
        } else if (distPlayer > prefMax) {
          moveVX = gX * spd; moveVY = gY * spd;
        } else if (distPlayer < prefMin) {
          moveVX = -dirPlX * spd * 0.75; moveVY = -dirPlY * spd * 0.75;
        } else if (this.eState[i] === AI_PEEK) {
          moveVX = perpX * spd * 0.65; moveVY = perpY * spd * 0.65;
        }
        // Angle slightly right when guarding so left-arm curved shield faces player!
        if (this.eState[i] !== AI_PEEK) targetYaw -= 0.28;
      } else if (type === 2) {
        // ELITE: flank & strafe, or charge aggressively if wielding Phase Blade (Energy Sword)!
        if (wpn === 11) {
          moveVX = (gX * 0.92 + perpX * 0.32) * spd;
          moveVY = (gY * 0.92 + perpY * 0.32) * spd;
          if (distPlayer < 2.5 && Math.abs((pz - ez)) < 1.8 && this.eFireTimer[i] <= 0) {
            player.takeDamage(38.0 * this.difficultyMult, ex, ey, input);
            this.eFireTimer[i] = 1.05;
          }
        } else {
          if (this.eStateTimer[i] <= 0) {
            this.eStrafeDir[i] = -this.eStrafeDir[i];
            this.eStateTimer[i] = 1.1 + this.rng() * 1.1;
          }
          if (distPlayer > 18.0) {
            moveVX = (gX * 0.8 + perpX * 0.6) * spd;
            moveVY = (gY * 0.8 + perpY * 0.6) * spd;
          } else {
            const push = distPlayer < 9.0 ? -0.45 : 0.15;
            moveVX = (dirPlX * push + perpX * 0.92) * spd;
            moveVY = (dirPlY * push + perpY * 0.92) * spd;
          }
        }
      } else {
        // HUNTER: stay bonded in pairs, shield-bash at < 4.2m (briefly exposing dorsal orange back!), fuel-rod at range!
        const partner = this.ePartner[i];
        let bondX = 0, bondY = 0;
        if (partner >= 0 && this.eAlive[partner]) {
          const pdx = this.eX[partner] - ex, pdy = this.eY[partner] - ey;
          const pDist = Math.hypot(pdx, pdy);
          if (pDist > 5.8) { bondX = (pdx / pDist) * 1.4; bondY = (pdy / pDist) * 1.4; }
        }

        if (this.eState[i] === AI_BASH) {
          // Lunge forward for first 0.35s, then 1.0s recovery pause with turned torso exposing orange back!
          if (this.eStateTimer[i] > 0.95) {
            moveVX = Math.cos(this.eYaw[i]) * 7.8;
            moveVY = Math.sin(this.eYaw[i]) * 7.8;
            if (distPlayer < 2.7 && Math.abs(pz - ez) < 2.0 && this.eFireTimer[i] <= 0) {
              player.takeDamage(46.0 * this.difficultyMult, ex, ey, input);
              player.vx += Math.cos(this.eYaw[i]) * 7.0;
              player.vy += Math.sin(this.eYaw[i]) * 7.0;
              if (input) input.triggerHaptic(0.9, 1.0, 400);
              this.eFireTimer[i] = 1.4;
            }
          } else {
            targetYaw = this.eYaw[i]; // Hold over-committed lunge yaw so agile player can shoot the orange back!
          }
          if (this.eStateTimer[i] <= 0) this.eState[i] = AI_ADVANCE;
        } else if (distPlayer < 4.3 && Math.abs(pz - ez) < 2.2) {
          this.eState[i] = AI_BASH;
          this.eStateTimer[i] = 1.35;
          this.eFireTimer[i] = 0.0;
          this.eYaw[i] = targetYaw + 0.38;
        } else {
          moveVX = gX * spd + bondX;
          moveVY = gY * spd + bondY;
        }
      }

      // Enemy-to-enemy soft separation so squads fan out naturally
      for (let j = 0; j < ec; j++) {
        if (j === i || !this.eAlive[j]) continue;
        const sdx = ex - this.eX[j], sdy = ey - this.eY[j];
        const minSep = (type === 3 || this.eType[j] === 3) ? 2.2 : 1.25;
        const d2 = sdx * sdx + sdy * sdy;
        if (d2 > 1e-5 && d2 < minSep * minSep) {
          const d = Math.sqrt(d2);
          const push = ((minSep - d) / d) * 3.5;
          moveVX += sdx * push;
          moveVY += sdy * push;
        }
      }

      // Integrate horizontal position & keep safely out of North Ravine drop-off
      let nx = ex + moveVX * dt;
      let ny = ey + moveVY * dt;
      if (onNorthBridge && ny > 24.8 && ny < 85.0) {
        nx = clampVal(nx, -3.35, 3.35);
      }
      nx = clampVal(nx, -86.0, 86.0);
      ny = clampVal(ny, -78.0, 86.0);

      if (collision) {
        const body = this.enemyCollisionState;
        body.x = nx; body.y = ny; body.z = ez;
        body.vx = moveVX; body.vy = moveVY; body.vz = 0;
        const bodyRadius = type === 3 ? 0.92 : (type === 2 ? 0.56 : (type === 1 ? 0.46 : 0.44));
        const bodyHeight = type === 3 ? 3.45 : (type === 2 ? 2.55 : (type === 1 ? 1.75 : 1.22));
        const floorZ = collision.resolveCapsule(body, bodyRadius, bodyHeight, type === 3 ? 0.62 : 0.52);
        // Prevent stepping up impossible >1.6m sheer cliffs
        if (floorZ - ez <= 1.55 && ez - floorZ <= 2.4) {
          this.eX[i] = body.x;
          this.eY[i] = body.y;
          this.eZ[i] += (floorZ - this.eZ[i]) * Math.min(1.0, dt * 14.0);
        }
      } else {
        this.eX[i] = nx; this.eY[i] = ny;
      }

      // Smooth angular turn toward targetYaw
      if (this.eState[i] !== AI_BASH) {
        let diff = targetYaw - this.eYaw[i];
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const turnRate = (type === 3 ? 2.4 : 6.5) * dt;
        this.eYaw[i] += clampVal(diff, -turnRate, turnRate);
      }

      // Ranged Weapon Firing Check
      if (
        this.eState[i] !== AI_PANIC &&
        this.eState[i] !== AI_BASH &&
        wpn !== 11 &&
        this.eFireTimer[i] <= 0 &&
        distPlayer < (isSniperJackal ? 62.0 : 42.0)
      ) {
        if (type !== 1 || this.eState[i] === AI_PEEK || distPlayer < 12.0) {
          this.fireEnemyShot(i, player);
          const baseCadence = wpn === 12 ? 2.5 : (wpn === 9 ? (isSniperJackal ? 1.85 : 0.95) : (wpn === 8 ? 0.42 : 0.58));
          this.eFireTimer[i] = (baseCadence / Math.sqrt(this.difficultyMult)) * (0.85 + this.rng() * 0.4);
        }
      }
    }

    // Update Enemy Projectiles & Thrown Plasma Grenades
    this.stepEnemyOrdnance(dt, player, collision, input);
  }

  stepEnemyOrdnance(dt, player, collision, input) {
    const px = player.x, py = player.y, pz = player.z + player.eyeOffset * 0.6;

    for (let i = 0; i < MAX_ENEMY_PROJ; i++) {
      if (!this.epActive[i]) continue;
      this.epLife[i] -= dt;
      if (this.epLife[i] <= 0) { this.epActive[i] = 0; continue; }

      const kind = this.epKind[i];
      // Modest Needler shard homing (dodgeable by side-strafing behind cover!)
      if (kind === 10) {
        const dx = px - this.epX[i], dy = py - this.epY[i], dz = pz - this.epZ[i];
        const d = Math.hypot(dx, dy, dz) || 1.0;
        this.epVX[i] += (dx / d) * 18.0 * dt;
        this.epVY[i] += (dy / d) * 18.0 * dt;
        this.epVZ[i] += (dz / d) * 12.0 * dt;
      } else if (kind === 12) {
        this.epVZ[i] -= 4.5 * dt; // Fuel rod gravity arc
      }

      const vx = this.epVX[i], vy = this.epVY[i], vz = this.epVZ[i];
      const nx = this.epX[i] + vx * dt;
      const ny = this.epY[i] + vy * dt;
      const nz = this.epZ[i] + vz * dt;

      // Hit-test player capsule
      if (Math.hypot(nx - px, ny - py) < 0.52 && nz >= player.z && nz <= player.z + 1.88) {
        player.takeDamage(this.epDmg[i], this.epOwnerX[i], this.epOwnerY[i], input);
        this.spawnImpactSpark(nx, ny, nz, true, kind);
        this.epActive[i] = 0;
        continue;
      }

      // Hit-test world geometry
      if (collision) {
        const spd = Math.hypot(vx, vy, vz) || 1.0;
        collision.raycast(this.epX[i], this.epY[i], this.epZ[i], vx / spd, vy / spd, vz / spd, spd * dt + 0.1, null, this.rayScratch);
        if (this.rayScratch.hit && this.rayScratch.t <= spd * dt + 0.05) {
          if (kind === 12) {
            this.spawnExplosionBurst(this.rayScratch.x, this.rayScratch.y, this.rayScratch.z, kind);
            const pd = Math.hypot(px - this.rayScratch.x, py - this.rayScratch.y, pz - this.rayScratch.z);
            if (pd < 3.8) {
              player.takeDamage(this.epDmg[i] * (1.0 - pd / 3.8), this.rayScratch.x, this.rayScratch.y, input);
            }
          } else {
            this.spawnImpactSpark(this.rayScratch.x, this.rayScratch.y, this.rayScratch.z, false, kind);
          }
          this.epActive[i] = 0;
          continue;
        }
      }

      this.epX[i] = nx; this.epY[i] = ny; this.epZ[i] = nz;
    }

    // Enemy thrown plasma grenades
    for (let g = 0; g < MAX_ENEMY_GREN; g++) {
      if (!this.egActive[g]) continue;
      this.egFuse[g] -= dt;
      this.egVZ[g] -= 14.0 * dt;
      this.egX[g] += this.egVX[g] * dt;
      this.egY[g] += this.egVY[g] * dt;
      this.egZ[g] += this.egVZ[g] * dt;

      if (collision) {
        const fc = collision.queryFloorAndCeiling(this.egX[g], this.egY[g], this.egZ[g]);
        if (this.egZ[g] <= fc[0] + 0.08) {
          this.egZ[g] = fc[0] + 0.08;
          this.egVX[g] = 0; this.egVY[g] = 0; this.egVZ[g] = 0;
        }
      }

      if (this.egFuse[g] <= 0) {
        this.spawnExplosionBurst(this.egX[g], this.egY[g], this.egZ[g], 7);
        const pd = Math.hypot(px - this.egX[g], py - this.egY[g], pz - this.egZ[g]);
        if (pd < 5.4) {
          player.takeDamage(85.0 * this.difficultyMult * (1.0 - pd / 5.4), this.egX[g], this.egY[g], input);
        }
        this.egActive[g] = 0;
      }
    }
  }

  // Zero-allocation per-frame update & contiguous GPU instance buffer packing
  update(dt, timeSec, player = null, weaponSys = null, weaponDefs = null, collision = null, input = null) {
    const ec = this.enemyCount;

    if (player && !this.stressActive) {
      this.stepGameplayAI(dt, player, weaponSys, collision, input);
    } else {
      // Orbit patrol for ?bench=1 stress mode or title-screen background
      for (let i = 0; i < ec; i++) {
        if (!this.eAlive[i]) continue;
        this.ePrevX[i] = this.eX[i];
        this.ePrevY[i] = this.eY[i];
        this.ePrevZ[i] = this.eZ[i];
        this.ePrevYaw[i] = this.eYaw[i];
        const ph = this.ePhase[i] + timeSec * this.eSpeed[i];
        const rad = this.eRadius[i];
        const nx = this.eHomeX[i] + Math.cos(ph) * rad;
        const ny = this.eHomeY[i] + Math.sin(ph * 0.85) * rad * 0.75;
        const dx = nx - this.eX[i], dy = ny - this.eY[i];
        this.eX[i] = nx; this.eY[i] = ny;
        if (dx * dx + dy * dy > 1e-6) this.eYaw[i] = Math.atan2(dy, dx);
      }
    }

    // Update Vehicles
    for (let i = 0; i < 5; i++) {
      this.vPrevX[i] = this.vX[i];
      this.vPrevY[i] = this.vY[i];
      this.vPrevZ[i] = this.vZ[i];
      this.vPrevYaw[i] = this.vYaw[i];
      if (this.stressActive && i === 4) {
        const a = timeSec * 0.65;
        this.vX[i] = 36.0 + Math.cos(a) * 8.5;
        this.vY[i] = -6.0 + Math.sin(a) * 11.0;
        this.vZ[i] = sampleTerrainHeight(this.vX[i], this.vY[i]) + 0.15 * Math.sin(timeSec * 3.2);
        this.vYaw[i] = a + Math.PI * 0.5;
      } else if (this.vKind[i] === 1) {
        const sp = VEHICLE_SPAWNS[i];
        const baseZ = (sp.x < -54 && Math.abs(sp.y) < 8) ? 0.36 : sampleTerrainHeight(sp.x, sp.y);
        this.vZ[i] = baseZ + 0.04 * Math.sin(timeSec * 2.4 + i);
      }
    }

    // Update Harbinger / Phantom Dropship hovering 15m above North Bridge
    if (this.dropshipActive) {
      if (!this.stressActive) {
        this.dropshipTimer -= dt;
        if (this.dropshipTimer <= 0) this.dropshipActive = 0;
      }
      this.dropPrevX = this.dropX; this.dropPrevY = this.dropY;
      this.dropPrevZ = this.dropZ; this.dropPrevYaw = this.dropYaw;
      this.dropX = Math.sin(timeSec * 0.45) * 3.2;
      this.dropY = 79.0 + Math.cos(timeSec * 0.35) * 2.0;
      this.dropZ = 18.25 + Math.sin(timeSec * 1.3) * 0.45;
      this.dropYaw = -Math.PI * 0.5 + Math.sin(timeSec * 0.4) * 0.08;
    }

    // =========================================================================
    // PACK CONTIGUOUS GPU INSTANCE BUFFER (22 Batches, Zero Allocations!)
    // =========================================================================
    const out = this.instanceData;
    let cursor = 0;
    const writeInst = (x, y, z, yaw, px, py, pz, pyaw, r, g, b, scale, er, eg, eb, anim) => {
      if (cursor >= MAX_INSTANCES) return;
      const o = cursor * INSTANCE_FLOATS;
      out[o]      = x;    out[o + 1]  = y;    out[o + 2]  = z;    out[o + 3]  = yaw;
      out[o + 4]  = px;   out[o + 5]  = py;   out[o + 6]  = pz;   out[o + 7]  = pyaw;
      out[o + 8]  = r;    out[o + 9]  = g;    out[o + 10] = b;    out[o + 11] = scale;
      out[o + 12] = er;   out[o + 13] = eg;   out[o + 14] = eb;   out[o + 15] = anim;
      cursor++;
    };

    // Batches 0..3: Grunt, Jackal, Elite, Hunter (Reference-matched palettes!)
    for (let arch = 0; arch < 4; arch++) {
      this.batchStart[arch] = cursor;
      for (let i = 0; i < ec; i++) {
        if (!this.eAlive[i] || this.eType[i] !== arch) continue;
        let r = 0.85, g = 0.42, b = 0.10; // Grunt.png burnt-orange metallic armor
        let er = 0.15, eg = 0.95, eb = 0.55;
        if (arch === 1) {
          r = 0.10; g = 0.28; b = 0.36;   // Jackal.png dark teal-blue harness (g=0.28 > 0.24 selects warm avian skin!)
          er = this.eRank[i] === 1 ? 0.95 : 0.15;
          eg = this.eRank[i] === 1 ? 0.25 : 0.95;
          eb = 1.0;
        } else if (arch === 2) {
          const rk = this.eRank[i];
          if (rk === 0)      { r = 0.13; g = 0.31; b = 0.76; } // Elite.png Minor Royal Blue
          else if (rk === 1) { r = 0.76; g = 0.12; b = 0.14; } // Major Crimson Red
          else               { r = 0.86; g = 0.89; b = 0.94; } // Ultra Pearl White
          er = 0.35; eg = 0.92; eb = 1.0;
        } else if (arch === 3) {
          r = 0.10; g = 0.20; b = 0.46;   // Hunter.png dark navy-blue armor (g=0.20 < 0.24 selects ribbed orange worm-flesh!)
          er = 0.28; eg = 1.00; eb = 0.16;// Bright lime-green glowing 4-claw Fuel Rod Cannon & eyes!
        }
        if (this.eHitFlash[i] > 0) { er += 2.2; eg += 1.6; eb += 1.6; }
        writeInst(
          this.eX[i], this.eY[i], this.eZ[i], this.eYaw[i],
          this.ePrevX[i], this.ePrevY[i], this.ePrevZ[i], this.ePrevYaw[i],
          r, g, b, 1.0, er, eg, eb, timeSec * 4.2 + this.ePhase[i]
        );
      }
      this.batchCount[arch] = cursor - this.batchStart[arch];
    }

    // Batch 4: Ghost (Viper Skiff) — Ghost.png iridescent purple dome & crescent wings
    this.batchStart[4] = cursor;
    for (let i = 0; i < 5; i++) {
      if (this.vKind[i] !== 1) continue;
      writeInst(
        this.vX[i], this.vY[i], this.vZ[i], this.vYaw[i],
        this.vPrevX[i], this.vPrevY[i], this.vPrevZ[i], this.vPrevYaw[i],
        0.33, 0.16, 0.56, 1.0, 0.12, 0.88, 1.0, 0.0
      );
    }
    this.batchCount[4] = cursor - this.batchStart[4];

    // Batch 5: Gungoose (Badger ATV) — Gungoose.png military olive-drab + round knobby wheels
    this.batchStart[5] = cursor;
    for (let i = 0; i < 5; i++) {
      if (this.vKind[i] !== 0) continue;
      writeInst(
        this.vX[i], this.vY[i], this.vZ[i], this.vYaw[i],
        this.vPrevX[i], this.vPrevY[i], this.vPrevZ[i], this.vPrevYaw[i],
        0.29, 0.36, 0.20, 1.0, 0.9, 0.65, 0.2, 0.0
      );
    }
    this.batchCount[5] = cursor - this.batchStart[5];

    // Batch 6: Phantom (Harbinger Dropship)
    this.batchStart[6] = cursor;
    if (this.dropshipActive) {
      writeInst(
        this.dropX, this.dropY, this.dropZ, this.dropYaw,
        this.dropPrevX, this.dropPrevY, this.dropPrevZ, this.dropPrevYaw,
        0.25, 0.14, 0.44, 1.0, 0.15, 0.92, 1.0, 0.0
      );
    }
    this.batchCount[6] = cursor - this.batchStart[6];

    // Batches 7..19: All 13 Detailed Individual Weapon Meshes (wpn_0 .. wpn_12)!
    // Renders: (a) Player 3D First-Person Viewmodel, (b) Ground Weapon Pickups, (c) Enemy-Held Weapons!
    for (let wId = 0; wId < 13; wId++) {
      const batchIdx = 7 + wId;
      this.batchStart[batchIdx] = cursor;

      if (weaponDefs) {
        const def = weaponDefs[wId];

        // A) Player First-Person 3D Viewmodel
        if (player && weaponSys && weaponSys.slots[weaponSys.activeSlot].id === wId) {
          const hideScope = (def.zoom >= 3.5 && weaponSys.zoomBlend > 0.75);
          if (!hideScope) {
            const effYaw = player.yaw + player.recoilYaw;
            const effPitch = player.pitch + player.recoilPitch;
            const cp = Math.cos(effPitch), sp = Math.sin(effPitch);
            const fx = Math.cos(effYaw) * cp, fy = Math.sin(effYaw) * cp, fz = sp;
            const rx = Math.sin(effYaw), ry = -Math.cos(effYaw);
            const ux = -Math.cos(effYaw) * sp, uy = -Math.sin(effYaw) * sp, uz = cp;

            const ads = weaponSys.zoomBlend;
            const bobX = Math.cos(player.bobPhase) * 0.011 * player.bobAmount * (1.0 - ads * 0.7);
            const bobZ = Math.abs(Math.sin(player.bobPhase)) * -0.012 * player.bobAmount * (1.0 - ads * 0.7);
            const kick = Math.min(0.06, player.recoilPitch * 0.85);
            const rldDip = weaponSys.reloading ? -0.14 * Math.sin(Math.min(1, weaponSys.reloadTimer * 2.2) * Math.PI * 0.5) : 0.0;
            const meleeThrust = weaponSys.meleeTimer > 0 ? Math.sin((weaponSys.meleeTimer / 0.48) * Math.PI) * 0.22 : 0.0;

            const wallClear = Math.min(1.0, Math.max(0.45, (weaponSys.crosshairWallDist - 0.15) / 0.75));
            const isCompact = (wId === 1 || wId === 6 || wId === 7 || wId === 10);
            const fwdOff = ((isCompact ? 0.32 : 0.38) - kick + meleeThrust) * wallClear;
            const sideOff = ((isCompact ? 0.145 : 0.175) * (1.0 - ads * 0.88)) + bobX;
            const upOff = (-0.145 + ads * 0.042) + bobZ + rldDip;

            const vx = player.x + fx * fwdOff + rx * sideOff + ux * upOff;
            const vy = player.y + fy * fwdOff + ry * sideOff + uy * upOff;
            const vz = (player.z + player.eyeOffset) + fz * fwdOff + uz * upOff;
            const vmPitch = effPitch + (weaponSys.reloading ? -0.45 : 0.0);
            const flash = weaponSys.muzzleFlashTimer > 0 ? 3.5 : 1.0;

            writeInst(
              vx, vy, vz, effYaw,
              this.prevVmX, this.prevVmY, this.prevVmZ, this.prevVmYaw,
              def.tint[0], def.tint[1], def.tint[2], -0.82,
              def.emiss[0] * flash, def.emiss[1] * flash, def.emiss[2] * flash, vmPitch
            );
            this.prevVmX = vx; this.prevVmY = vy; this.prevVmZ = vz; this.prevVmYaw = effYaw;
          }
        }

        // B) Ground Weapon Pickups
        if (weaponSys) {
          for (let p = 0; p < weaponSys.pActive.length; p++) {
            if (!weaponSys.pActive[p] || weaponSys.pWpnId[p] !== wId) continue;
            const spin = timeSec * 1.1 + p;
            const bobZ = weaponSys.pZ[p] + 0.24 + Math.sin(timeSec * 2.5 + p) * 0.04;
            writeInst(
              weaponSys.pX[p], weaponSys.pY[p], bobZ, spin,
              weaponSys.pX[p], weaponSys.pY[p], bobZ, spin - 0.018,
              def.tint[0], def.tint[1], def.tint[2], -1.25,
              def.emiss[0] * 1.4, def.emiss[1] * 1.4, def.emiss[2] * 1.4, 0.15
            );
          }
        }

        // C) Visible Weapons Held in Enemies' Right Hands (Grunts, Jackals, Elites)!
        if (wId >= 7 && wId <= 11) {
          for (let i = 0; i < ec; i++) {
            if (!this.eAlive[i] || this.eType[i] === 3 || this.eWeapon[i] !== wId) continue;
            const eyw = this.eYaw[i], peyw = this.ePrevYaw[i];
            const c = Math.cos(eyw), s = Math.sin(eyw);
            const pc = Math.cos(peyw), ps = Math.sin(peyw);
            const t = this.eType[i];
            const hFwd = t === 2 ? 0.44 : (t === 1 ? 0.44 : 0.35);
            const hRight = t === 2 ? -0.26 : (t === 1 ? -0.22 : -0.24);
            const hZ = t === 2 ? 1.44 : (t === 1 ? 1.12 : 0.50);
            writeInst(
              this.eX[i] + c * hFwd - s * hRight, this.eY[i] + s * hFwd + c * hRight, this.eZ[i] + hZ, eyw,
              this.ePrevX[i] + pc * hFwd - ps * hRight, this.ePrevY[i] + ps * hFwd + pc * hRight, this.ePrevZ[i] + hZ, peyw,
              def.tint[0], def.tint[1], def.tint[2], -1.0,
              def.emiss[0] * 1.3, def.emiss[1] * 1.3, def.emiss[2] * 1.3, 0.0
            );
          }
        }
      }
      this.batchCount[batchIdx] = cursor - this.batchStart[batchIdx];
    }

    // Batch 20: Flying Ordnance (Player & Enemy Projectiles + Thrown Frag/Plasma Grenades)
    this.batchStart[20] = cursor;
    if (weaponSys && weaponDefs) {
      for (let i = 0; i < weaponSys.prActive.length; i++) {
        if (!weaponSys.prActive[i]) continue;
        const weaponId = weaponSys.prWpnId[i];
        const def = weaponDefs[weaponId];
        const color = getProjectileColor(weaponId);
        const vx = weaponSys.prVX[i], vy = weaponSys.prVY[i], vz = weaponSys.prVZ[i];
        const pyaw = Math.atan2(vy, vx);
        const ppitch = Math.atan2(vz, Math.hypot(vx, vy) || 1);
        writeInst(
          weaponSys.prX[i], weaponSys.prY[i], weaponSys.prZ[i], pyaw,
          weaponSys.prX[i] - vx * dt, weaponSys.prY[i] - vy * dt, weaponSys.prZ[i] - vz * dt, pyaw,
          color[0] * 0.14, color[1] * 0.14, color[2] * 0.14, -1.0,
          color[0], color[1], color[2], ppitch
        );
      }
      for (let i = 0; i < weaponSys.grActive.length; i++) {
        if (!weaponSys.grActive[i]) continue;
        const isP = weaponSys.grType[i] === 1;
        writeInst(
          weaponSys.grX[i], weaponSys.grY[i], weaponSys.grZ[i], timeSec * 6.0,
          weaponSys.grX[i], weaponSys.grY[i], weaponSys.grZ[i], timeSec * 6.0,
          0.2, 0.25, 0.2, -0.85,
          isP ? 0.2 : 1.1, isP ? 1.9 : 0.45, isP ? 2.6 : 0.1, 0.0
        );
      }
    }
    for (let i = 0; i < MAX_ENEMY_PROJ; i++) {
      if (!this.epActive[i]) continue;
      const k = this.epKind[i];
      const vx = this.epVX[i], vy = this.epVY[i], vz = this.epVZ[i];
      const pyaw = Math.atan2(vy, vx);
      const ppitch = Math.atan2(vz, Math.hypot(vx, vy) || 1);
      const color = getProjectileColor(k);
      const er = color[0], eg = color[1], eb = color[2];
      const sc = k === 12 ? -1.45 : -0.85;
      writeInst(
        this.epX[i], this.epY[i], this.epZ[i], pyaw,
        this.epX[i] - vx * dt, this.epY[i] - vy * dt, this.epZ[i] - vz * dt, pyaw,
        er * 0.4, eg * 0.4, eb * 0.4, sc, er, eg, eb, ppitch
      );
    }
    for (let g = 0; g < MAX_ENEMY_GREN; g++) {
      if (!this.egActive[g]) continue;
      writeInst(
        this.egX[g], this.egY[g], this.egZ[g], timeSec * 7.0,
        this.egX[g], this.egY[g], this.egZ[g], timeSec * 7.0,
        0.1, 0.6, 1.0, -0.95, 0.25, 2.1, 2.8, 0.0
      );
    }
    this.batchCount[20] = cursor - this.batchStart[20];

    // Batch 21: Jackal Curved Translucent Cyan Dish Shields
    this.batchStart[21] = cursor;
    for (let i = 0; i < ec; i++) {
      if (!this.eAlive[i] || this.eType[i] !== 1) continue;
      writeInst(
        this.eX[i], this.eY[i], this.eZ[i], this.eYaw[i],
        this.ePrevX[i], this.ePrevY[i], this.ePrevZ[i], this.ePrevYaw[i],
        0.08, 0.88, 1.0, 1.0, 0.2, 0.95, 1.0, 0.0
      );
    }
    this.batchCount[21] = cursor - this.batchStart[21];
    this.totalInstances = cursor;

    // Update & Pack Particles
    const pOut = this.particleData;
    let pActive = 0;
    const stepDt = Math.min(dt, 0.05);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const kind = this.pKind[i];
      if (kind === 2 && !this.stressActive) continue;
      if ((kind === 3 || kind === 4 || kind === 5) && this.pLife[i] >= this.pMaxLife[i]) continue;

      this.pLife[i] += stepDt;
      if (this.pLife[i] >= this.pMaxLife[i]) {
        if (kind === 3 || kind === 4 || kind === 5) continue;
        this.respawnParticle(i, 0);
      } else {
        this.pX[i] += this.pVX[i] * stepDt;
        this.pY[i] += this.pVY[i] * stepDt;
        this.pZ[i] += this.pVZ[i] * stepDt;
      }

      const normAge = this.pLife[i] / this.pMaxLife[i];
      const fade = Math.sin(normAge * Math.PI);
      const po = pActive * PARTICLE_FLOATS;
      pOut[po]     = this.pX[i];
      pOut[po + 1] = this.pY[i];
      pOut[po + 2] = this.pZ[i];
      pOut[po + 3] = this.pSize[i];

      if (kind === 5) {
        pOut[po + 4] = this.pColorR[i];
        pOut[po + 5] = this.pColorG[i];
        pOut[po + 6] = this.pColorB[i];
        pOut[po + 7] = -Math.max(0.05, fade);
      } else if (kind === 0 || kind === 4) {
        pOut[po + 4] = 3.8;
        pOut[po + 5] = 1.35 * (1.0 - normAge * 0.45);
        pOut[po + 6] = 0.25;
        pOut[po + 7] = -Math.max(0.02, fade);
      } else if (kind === 1) {
        pOut[po + 4] = 0.72;
        pOut[po + 5] = 0.44;
        pOut[po + 6] = 0.32;
        pOut[po + 7] = fade * 0.11;
      } else {
        const isMagenta = (i & 1) === 1;
        pOut[po + 4] = isMagenta ? 3.2 : 0.4;
        pOut[po + 5] = isMagenta ? 0.5 : 3.0;
        pOut[po + 6] = 3.8;
        pOut[po + 7] = -Math.max(0.05, fade);
      }
      pActive++;
    }
    this.activeParticles = pActive;
  }
}
