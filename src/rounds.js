// Round Director & Sub-Wave Spawner (Doc Sections 1, 4, 8, 10)
// Enforces exact 5:00 play-time rounds, 0:00 / 1:45 / 3:30 sub-waves, 4:15 spawn cutoff,
// 5:00 Phantom dropship extraction, 10s between-round breather, Hunter pairing (max 4 active),
// and exact Section 4 enemy composition & section distribution tables.

import { sampleTerrainHeight } from './world_gen.js';
import { createRng } from './math.js';

// Table 1: Exact Round Totals [G, J, E, H] for Rounds 1..10 (Doc Section 4)
export const ROUND_COMPOSITION_TABLE = [
  null,
  [12,  2,  0, 0], // Round 1  = 14
  [14,  4,  1, 0], // Round 2  = 19
  [15,  6,  3, 0], // Round 3  = 24
  [16,  8,  5, 2], // Round 4  = 31 (Heroic baseline)
  [18,  9,  6, 2], // Round 5  = 35
  [18, 10,  8, 2], // Round 6  = 38
  [20, 11,  9, 4], // Round 7  = 44
  [20, 12, 11, 4], // Round 8  = 47
  [22, 13, 12, 4], // Round 9  = 51
  [22, 14, 14, 6]  // Round 10 = 56
];

// Table 2: Exact Section Distribution for Rounds 1..5
// Sections: 0 = North Bridge, 1 = West Basin, 2 = East Ridge, 3 = South Approach
// Each section entry: [G, J, E, H]
export const SECTION_DIST_1_TO_5 = [
  null,
  [ [4,0,0,0], [4,1,0,0], [4,1,0,0], [0,0,0,0] ], // R1: 4G | 4G,1J | 4G,1J | none
  [ [4,1,0,0], [4,1,1,0], [4,1,0,0], [2,1,0,0] ], // R2: 4G,1J | 4G,1J,1E | 4G,1J | 2G,1J
  [ [4,2,1,0], [4,1,1,0], [4,2,1,0], [3,1,0,0] ], // R3: 4G,2J,1E | 4G,1J,1E | 4G,2J,1E | 3G,1J
  [ [4,2,2,2], [4,2,1,0], [4,2,1,0], [4,2,1,0] ], // R4: 4G,2J,2E,2H | 4G,2J,1E | 4G,2J,1E | 4G,2J,1E
  [ [5,2,2,2], [5,2,1,0], [4,3,2,0], [4,2,1,0] ]  // R5: 5G,2J,2E,2H | 5G,2J,1E | 4G,3J,2E | 4G,2J,1E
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
  const h = 6 + Math.floor(extra / 3) * 2; // Always even pairs!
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
    this.phase = 'combat'; // 'combat' | 'breather' | 'checkpoint' | 'ended'
    this.roundElapsed = 0.0;       // 0.0 -> 300.0s exact play time
    this.breatherRemaining = 0.0;  // 10.0 -> 0.0s between rounds
    this.totalPlayTimeSec = 0.0;
    this.completedRounds = 0;

    // Sub-wave schedule state (0:00, 1:45=105s, 3:30=210s; stop at 4:15=255s)
    this.waveTriggered = new Uint8Array(3);
    // wavePools[waveIdx][sectionIdx * 3 + typeIdx(0..2 for G,J,E)]
    this.wavePools = [new Uint16Array(12), new Uint16Array(12), new Uint16Array(12)];
    this.queuedHunters = 0;

    // Anti-camping tracker (Doc Section 10: shift weights if camping > 40s)
    this.campZone = -1;
    this.campTimer = 0.0;

    // Verification telemetry per round (for ?bot=1 assertions!)
    this.roundHistory = [];
    this.currSpawnedByType = new Uint16Array(4);
    this.currSpawnedBySection = new Uint16Array(4);
    this.maxSimultaneousHuntersObserved = 0;
    this.oddHunterCountEverObserved = false;

    this.onCheckpointReached = null; // callback(roundCompleted)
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
    this.entityWorld.resetVehicles(); // Destroyed/displaced vehicles respawn at round start (Doc Section 1 & 6)
    this.weaponSys.spawnRoundPickups(roundNum);
    this.player.shield = this.player.maxShield;
    this.player.health = this.player.maxHealth;

    // Obelisk white flash + expanding shockwave ring cue (Doc Section 2A)
    this.renderer.shockwaveAge = 0.0;
    const rStr = roundNum < 10 ? '0' + roundNum : '' + roundNum;
    this.hudSys.showCenterBanner('ROUND ' + rStr, 2.2);

    this.buildSubWaveSchedule(roundNum);
    // Fire 0:00 sub-wave immediately!
    this.triggerSubWave(0);
  }

  buildSubWaveSchedule(roundNum) {
    this.wavePools[0].fill(0);
    this.wavePools[1].fill(0);
    this.wavePools[2].fill(0);

    const comp = getRoundComposition(roundNum);
    // Section matrix [4 sections][3 non-hunter types G,J,E]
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
      // Doc Section 4: From Round 6 on, spawn weights shift east and south so player can't camp Relay Platform
      const weights = [0.18, 0.20, 0.31, 0.31];
      if (this.campTimer > 40.0 && this.campZone >= 0) {
        // Shift extra pressure toward the camped zone's flanks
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

    // Split each section's G, J, E cleanly across the 3 sub-waves: 0:00 (~38%), 1:45 (~34%), 3:30 (~28%)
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

  spawnPointForSection(sec, indexOffset) {
    const jitter = (this.rng() - 0.5) * 3.2;
    const jitterY = (this.rng() - 0.5) * 3.2;
    if (sec === 0) {
      // North Bridge far end (Phantom dropship hover zone 0, +80)
      return [((indexOffset % 3) - 1) * 1.8 + jitter * 0.4, 76.0 + (indexOffset % 4) * 1.8, 3.25];
    }
    if (sec === 1) {
      // West Basin western rim (-70, 0), away from the closed cliff face
      const x = -70.0 + (indexOffset % 3) * 2.2;
      const y = ((indexOffset % 5) - 2) * 2.2 + jitterY * 0.4;
      return [x, y, sampleTerrainHeight(x, y)];
    }
    if (sec === 2) {
      // East Sniper Ridge (+60, +5, Z = 12.0m) & foot of south switchback ramp
      if ((indexOffset & 1) === 0) {
        return [60.5 + (indexOffset % 3) * 1.8, -5.0 + (indexOffset % 6) * 3.5, 12.02];
      }
      const x = 48.0 + jitter * 0.6, y = -10.5 + jitterY;
      return [x, y, sampleTerrainHeight(x, y)];
    }
    // South Approach flanks around courtyard/road
    const side = (indexOffset & 1) === 0 ? -1 : 1;
    const x = side * (16.5 + (indexOffset % 3) * 2.0);
    const y = -38.0 - (indexOffset % 4) * 3.5;
    return [x, y, Math.max(0.03, sampleTerrainHeight(x, y))];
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
          // Choose rank according to Doc Section 3:
          // Jackals: sniper variants appear from Round 5 (prefer East Ridge / North Bridge)
          // Elites: Minor Blue (0), Major Red (1, R3+), Ultra White (2, R8+)
          let rank = 0;
          if (t === 1 && this.roundNum >= 5 && (s === 2 || s === 0) && (k % 2 === 0)) {
            rank = 1; // Sniper Jackal!
          } else if (t === 2) {
            if (this.roundNum >= 8 && (k % 3 === 0)) rank = 2;      // Ultra White Elite!
            else if (this.roundNum >= 3 && (k % 2 === 1)) rank = 1; // Major Red Elite!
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

    // Hunter pairs ALWAYS arrive by Phantom in the 3:30 sub-wave (waveIdx === 2) at North Bridge's far end!
    if (waveIdx === 2 && this.scheduledHunters > 0) {
      this.queuedHunters = this.scheduledHunters;
      this.pumpHunterPairs();
    }
  }

  pumpHunterPairs() {
    // Doc Section 1 & 4: Hunters always spawn in pairs (2, 4, or 6), never exceed 4 Hunters on the field at once,
    // and spawning stops at 4:15 (255.0s)!
    while (this.queuedHunters >= 2 && this.roundElapsed <= 255.0) {
      const activeH = this.entityWorld.aliveHunterCount();
      if (activeH + 2 > 4) break; // Wait until active Hunters drop to <= 2!
      const yOff = 78.0 - (this.currSpawnedByType[3] * 1.8);
      this.entityWorld.spawnHunterPair(0.0, yOff, 3.25);
      this.currSpawnedByType[3] += 2;
      this.currSpawnedBySection[0] += 2;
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
    if (py > 24.0) z = 0;
    else if (px < -30.0) z = 1;
    else if (px > 42.0) z = 2;
    else if (py < -38.0) z = 3;

    if (z === this.campZone && z !== -1) this.campTimer += dt;
    else { this.campZone = z; this.campTimer = 0.0; }
  }

  update(dt) {
    // Advance Obelisk round-start shockwave visual
    if (this.renderer.shockwaveAge >= 0.0) {
      this.renderer.shockwaveAge += dt;
      if (this.renderer.shockwaveAge > 2.6) this.renderer.shockwaveAge = -1.0;
    }

    if (this.phase === 'breather') {
      // 10-second breather between rounds (NOT counted in the 5:00 round clock!)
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

    // Sub-waves at 1:45 (105.0s) and 3:30 (210.0s); spawning stops strictly at 4:15 (255.0s)
    if (this.roundElapsed >= 105.0 && !this.waveTriggered[1] && this.roundElapsed <= 255.0) {
      this.triggerSubWave(1);
    }
    if (this.roundElapsed >= 210.0 && !this.waveTriggered[2] && this.roundElapsed <= 255.0) {
      this.triggerSubWave(2);
    }
    if (this.queuedHunters >= 2 && this.roundElapsed <= 255.0) {
      this.pumpHunterPairs();
    }

    // Track Hunter invariants continuously
    const liveH = this.entityWorld.aliveHunterCount();
    if (liveH > this.maxSimultaneousHuntersObserved) this.maxSimultaneousHuntersObserved = liveH;
    if ((this.currSpawnedByType[3] & 1) !== 0) this.oddHunterCountEverObserved = true;

    // Exact 5:00 (300.0s) Round Completion!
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

      // Every 5 rounds (5, 10, 15...): show Checkpoint Screen (Doc Section 1 & 8)!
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
    this.breatherRemaining = 10.0; // Exact 10s breather (Doc Section 1)
    // Refill ammo crates, respawn vehicles, restore player full shields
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
