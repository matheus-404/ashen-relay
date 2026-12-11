// Round Director & Sub-Wave Spawner (Doc Sections 1, 4, 8, 10)
import { createRng } from './math.js';

export const ROUND_COMPOSITION_TABLE = [
  null,
  [12,  2,  0, 0], // Round 1  = 14
  [14,  4,  1, 0], // Round 2  = 19
  [15,  6,  3, 0], // Round 3  = 24
  [16,  8,  5, 2], // Round 4  = 31
  [18,  9,  6, 2], // Round 5  = 35
  [18, 10,  8, 2], // Round 6  = 38
  [20, 11,  9, 4], // Round 7  = 44
  [20, 12, 11, 4], // Round 8  = 47
  [22, 13, 12, 4], // Round 9  = 51
  [22, 14, 14, 6]  // Round 10 = 56
];

export const SECTION_DIST_1_TO_5 = [
  null,
  [ [4,0,0,0], [4,1,0,0], [4,1,0,0], [0,0,0,0] ],
  [ [4,1,0,0], [4,1,1,0], [4,1,0,0], [2,1,0,0] ],
  [ [4,2,1,0], [4,1,1,0], [4,2,1,0], [3,1,0,0] ],
  [ [4,2,2,2], [4,2,1,0], [4,2,1,0], [4,2,1,0] ],
  [ [5,2,2,2], [5,2,1,0], [4,3,2,0], [4,2,1,0] ]
];

export function getRoundComposition(roundNum) {
  if (roundNum <= 10) {
    const row = ROUND_COMPOSITION_TABLE[roundNum];
    return { g: row[0], j: row[1], e: row[2], h: row[3], total: row[0] + row[1] + row[2] + row[3] };
  }
  const extra = roundNum - 10;
  const g = 22 + extra;
  const j = 14 + extra;
  const e = 14 + extra;
  const h = 6 + Math.floor(extra / 3) * 2;
  return { g, j, e, h, total: g + j + e + h };
}

export class RoundDirector {
  constructor(entityWorld, weaponSys, player, hudSys, renderer, seed = 12345) {
    this.entityWorld = entityWorld;
    this.weaponSys = weaponSys;
    this.player = player;
    this.hudSys = hudSys;
    this.renderer = renderer;
    this.rng = createRng(seed ^ 0x9E3779B9);

    this.roundNum = 1;
    this.phase = 'combat';
    this.roundElapsed = 0.0;
    this.breatherRemaining = 0.0;
    this.totalPlayTimeSec = 0.0;
    this.completedRounds = 0;

    this.waveTriggered = new Uint8Array(3);
    this.wavePools = [new Uint16Array(12), new Uint16Array(12), new Uint16Array(12)];
    this.queuedHunters = 0;

    this.campZone = -1;
    this.campTimer = 0.0;

    this.roundHistory = [];
    this.currSpawnedByType = new Uint16Array(4);
    this.currSpawnedBySection = new Uint16Array(4);
    this.maxSimultaneousHuntersObserved = 0;
    this.oddHunterCountEverObserved = false;

    this.onCheckpointReached = null;
  }

  startRun(startRound = 1) {
    this.roundNum = Math.max(1, startRound | 0);
    this.totalPlayTimeSec = 0.0;
    this.completedRounds = 0;
    this.roundHistory.length = 0;
    this.weaponSys.resetRunStats();
    this.beginRound(this.roundNum);
  }

  beginRound(roundNum) {
    this.roundNum = roundNum;
    this.phase = 'combat';
    this.roundElapsed = 0.0;
    this.waveTriggered.fill(0);
    this.queuedHunters = 0;
    this.currSpawnedByType.fill(0);
    this.currSpawnedBySection.fill(0);

    this.entityWorld.clearAllEnemies();
    this.entityWorld.setRoundDifficulty(roundNum);
    this.entityWorld.resetVehicles();
    this.weaponSys.spawnRoundPickups(roundNum);
    this.player.shield = this.player.maxShield;
    this.player.health = this.player.maxHealth;

    this.renderer.shockwaveAge = 0.0;
    const rStr = roundNum < 10 ? '0' + roundNum : '' + roundNum;
    this.hudSys.showCenterBanner('ROUND ' + rStr, 2.2);

    this.buildSubWaveSchedule(roundNum);
    this.triggerSubWave(0);
  }

  buildSubWaveSchedule(roundNum) {
    this.wavePools[0].fill(0);
    this.wavePools[1].fill(0);
    this.wavePools[2].fill(0);

    const comp = getRoundComposition(roundNum);
    const secCounts = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0]
    ];

    if (roundNum <= 5) {
      const dist = SECTION_DIST_1_TO_5[roundNum];
      for (let s = 0; s < 4; s++) {
        secCounts[s][0] = dist[s][0];
        secCounts[s][1] = dist[s][1];
        secCounts[s][2] = dist[s][2];
      }
    } else {
      const weights = [0.25, 0.25, 0.25, 0.25];
      if (this.campTimer > 40.0 && this.campZone >= 0) {
        weights[(this.campZone + 1) & 3] += 0.12;
      }
      const wSum = weights[0] + weights[1] + weights[2] + weights[3];
      const totals = [comp.g, comp.j, comp.e];
      for (let t = 0; t < 3; t++) {
        let rem = totals[t];
        for (let s = 0; s < 3; s++) {
          const share = Math.round(totals[t] * (weights[s] / wSum));
          const clamped = Math.min(rem, share);
          secCounts[s][t] = clamped;
          rem -= clamped;
        }
        secCounts[3][t] = rem;
      }
    }

    for (let s = 0; s < 4; s++) {
      for (let t = 0; t < 3; t++) {
        const tot = secCounts[s][t];
        const w0 = Math.ceil(tot * 0.38);
        const w1 = Math.ceil((tot - w0) * 0.55);
        const w2 = tot - w0 - w1;
        this.wavePools[0][s * 3 + t] = w0;
        this.wavePools[1][s * 3 + t] = w1;
        this.wavePools[2][s * 3 + t] = w2;
      }
    }

    this.scheduledHunters = comp.h;
  }

  spawnPointForSection(sec, indexOffset, formationRadius = 0.55) {
    const collision = this.player.collision;
    const targetZ = this.player.z;
    const candidates = [];
    // Spawn on the player's current connected deck. A mesh wide search can pick
    // a disconnected room or a platform that only appears adjacent in XY.
    const baseAngle = sec * Math.PI * 0.5 + indexOffset * 2.399963;
    for (const radius of [4, 6, 8, 10]) {
      for (let k = 0; k < 8; k++) {
        const a = baseAngle + k * Math.PI * 0.25;
        const x = this.player.x + Math.cos(a) * radius;
        const y = this.player.y + Math.sin(a) * radius;
        const floor = collision.queryFloorAndCeiling(x, y, targetZ + 0.35)[0];
        if (floor <= -100 || floor < targetZ - 0.8 || floor > targetZ + 0.35) continue;
        const support = [[-formationRadius, 0], [formationRadius, 0], [0, -formationRadius], [0, formationRadius]];
        let supported = true;
        for (const [ox, oy] of support) {
          const neighbor = collision.queryFloorAndCeiling(x + ox, y + oy, floor + 0.4)[0];
          if (neighbor <= -100 || Math.abs(neighbor - floor) > 0.55) { supported = false; break; }
        }
        if (supported) candidates.push({ x, y, z: floor + 0.08, d: radius });
      }
    }
    const pool = candidates;
    if (!pool.length) {
      const floor = collision.queryFloorAndCeiling(this.player.x, this.player.y, targetZ + 0.6)[0];
      return [this.player.x, this.player.y, floor > -100 ? floor + 0.08 : targetZ];
    }
    const p = pool[Math.floor(this.rng() * Math.min(8, pool.length))];
    return [p.x, p.y, p.z];
  }

  triggerSubWave(waveIdx) {
    if (this.waveTriggered[waveIdx]) return;
    this.waveTriggered[waveIdx] = 1;

    const pool = this.wavePools[waveIdx];
    let northSpawned = 0;

    for (let s = 0; s < 4; s++) {
      let localIdx = 0;
      for (let t = 0; t < 3; t++) {
        const cnt = pool[s * 3 + t];
        for (let k = 0; k < cnt; k++) {
          const pt = this.spawnPointForSection(s, localIdx++);
          let rank = 0;
          if (t === 1 && this.roundNum >= 5 && (s === 2 || s === 0) && (k % 2 === 0)) {
            rank = 1;
          } else if (t === 2) {
            if (this.roundNum >= 8 && (k % 3 === 0)) rank = 2;
            else if (this.roundNum >= 3 && (k % 2 === 1)) rank = 1;
          }

          this.entityWorld.spawnEnemy(t, rank, pt[0], pt[1], pt[2]);
          this.currSpawnedByType[t]++;
          this.currSpawnedBySection[s]++;
          if (s === 0) northSpawned++;
        }
      }
    }

    if (northSpawned > 0) {
      this.entityWorld.summonDropship(6.5);
    }

    if (waveIdx === 2 && this.scheduledHunters > 0) {
      this.queuedHunters = this.scheduledHunters;
      this.pumpHunterPairs();
    }
  }

  pumpHunterPairs() {
    while (this.queuedHunters >= 2 && this.roundElapsed <= 255.0) {
      const activeH = this.entityWorld.aliveHunterCount();
      if (activeH + 2 > 4) break;
      const point = this.spawnPointForSection(3, this.currSpawnedByType[3], 2.1);
      this.entityWorld.spawnHunterPair(point[0], point[1], point[2]);
      this.currSpawnedByType[3] += 2;
      this.currSpawnedBySection[3] += 2;
      this.queuedHunters -= 2;
    }

    const obsH = this.entityWorld.aliveHunterCount();
    if (obsH > this.maxSimultaneousHuntersObserved) {
      this.maxSimultaneousHuntersObserved = obsH;
    }
  }

  updateCampingTracker(dt) {
    const px = this.player.x, py = this.player.y;
    let z = -1;
    if (px > 18.0) z = 0;
    else if (px < -18.0) z = 1;
    else if (py < -18.0) z = 2;
    else if (py > 18.0) z = 3;

    if (z === this.campZone && z !== -1) this.campTimer += dt;
    else { this.campZone = z; this.campTimer = 0.0; }
  }

  update(dt) {
    if (this.renderer.shockwaveAge >= 0.0) {
      this.renderer.shockwaveAge += dt;
      if (this.renderer.shockwaveAge > 2.6) this.renderer.shockwaveAge = -1.0;
    }

    if (this.phase === 'breather') {
      this.breatherRemaining -= dt;
      if (this.breatherRemaining <= 0.0) {
        this.beginRound(this.roundNum + 1);
      }
      return;
    }

    if (this.phase !== 'combat') return;

    this.roundElapsed += dt;
    this.totalPlayTimeSec += dt;
    this.updateCampingTracker(dt);

    if (this.roundElapsed >= 105.0 && !this.waveTriggered[1] && this.roundElapsed <= 255.0) {
      this.triggerSubWave(1);
    }
    if (this.roundElapsed >= 210.0 && !this.waveTriggered[2] && this.roundElapsed <= 255.0) {
      this.triggerSubWave(2);
    }
    if (this.queuedHunters >= 2 && this.roundElapsed <= 255.0) {
      this.pumpHunterPairs();
    }

    const liveH = this.entityWorld.aliveHunterCount();
    if (liveH > this.maxSimultaneousHuntersObserved) this.maxSimultaneousHuntersObserved = liveH;
    if ((this.currSpawnedByType[3] & 1) !== 0) this.oddHunterCountEverObserved = true;

    if (this.roundElapsed >= 300.0) {
      const exactDuration = this.roundElapsed;
      const extracted = this.entityWorld.extractSurvivingEnemies();
      this.completedRounds = this.roundNum;

      this.roundHistory.push({
        round: this.roundNum,
        durationSec: Number(exactDuration.toFixed(3)),
        spawned: {
          g: this.currSpawnedByType[0],
          j: this.currSpawnedByType[1],
          e: this.currSpawnedByType[2],
          h: this.currSpawnedByType[3],
          total: this.currSpawnedByType[0] + this.currSpawnedByType[1] + this.currSpawnedByType[2] + this.currSpawnedByType[3]
        },
        bySection: Array.from(this.currSpawnedBySection),
        queuedHuntersUnspawnedDueTo4Cap: this.queuedHunters,
        extractedByPhantomAt5Min: extracted
      });

      this.hudSys.showCenterBanner('ROUND COMPLETE', 2.4);

      if (this.roundNum % 5 === 0) {
        this.phase = 'checkpoint';
        if (this.onCheckpointReached) this.onCheckpointReached(this.roundNum);
      } else {
        this.enterBreather();
      }
    }
  }

  enterBreather() {
    this.phase = 'breather';
    this.breatherRemaining = 10.0;
    this.weaponSys.crateAvailable.fill(1);
    this.entityWorld.resetVehicles();
    this.player.shield = this.player.maxShield;
    this.player.health = this.player.maxHealth;
  }

  continueFromCheckpoint() {
    this.weaponSys.resetBlockStats();
    this.enterBreather();
  }

  remainingClockSec() {
    if (this.phase === 'breather') return Math.max(0, this.breatherRemaining);
    return Math.max(0, 300.0 - this.roundElapsed);
  }
}
