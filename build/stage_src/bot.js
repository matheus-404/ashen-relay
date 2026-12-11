// Built-in Automated Gameplay Verification Bot (?bot=1)
// Plays 2 complete 5:00 rounds autonomously, asserting:
//   1. Exact 5:00 (300.0s) play-time round duration
//   2. Exact enemy spawn counts & section distributions against Doc Section 4 tables
//   3. Hunters always in even numbers (pairs) and <= 4 simultaneous Hunters on field
//   4. Working Checkpoint Screen -> Finish -> 5-Card Run Summary -> 1080x1920 Share PNG export!

import { getRoundComposition, SECTION_DIST_1_TO_5 } from './rounds.js';

export class AutomatedBot {
  constructor(player, input, weaponSys, entityWorld, roundDirector, postRoundUI, startRound) {
    this.player = player;
    this.input = input;
    this.weaponSys = weaponSys;
    this.entityWorld = entityWorld;
    this.roundDirector = roundDirector;
    this.postRoundUI = postRoundUI;

    this.startRound = startRound;
    this.targetRoundsToFinish = 2;
    this.finished = false;
    this.verifyingPostFlow = false;
    this.strafePhase = 0;
  }

  // Drives player input & tactical combat autonomously each frame
  drive(dt) {
    if (this.finished || this.verifyingPostFlow) return;
    this.strafePhase += dt * 1.8;

    // Keep bot player invulnerable or fighting tactically around the Relay Platform & South Ramp
    let nearestIdx = -1;
    let nearestDist = 9999;
    const ec = this.entityWorld.enemyCount;
    for (let i = 0; i < ec; i++) {
      if (!this.entityWorld.eAlive[i]) continue;
      const d = Math.hypot(this.entityWorld.eX[i] - this.player.x, this.entityWorld.eY[i] - this.player.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearestIdx = i;
      }
    }

    // Patrol up from South Courtyard onto Relay Platform center ring
    const patrolX = Math.cos(this.strafePhase * 0.45) * 4.0;
    const patrolY = Math.sin(this.strafePhase * 0.45) * 4.0 - 20.0;
    const dxP = patrolX - this.player.x;
    const dyP = patrolY - this.player.y;
    const distPatrol = Math.hypot(dxP, dyP) || 1.0;

    let desiredYaw = Math.atan2(dyP, dxP);
    let desiredPitch = 0.0;
    let shouldFire = false;

    if (nearestIdx >= 0 && nearestDist < 48.0) {
      const tx = this.entityWorld.eX[nearestIdx];
      const ty = this.entityWorld.eY[nearestIdx];
      const hgt = this.entityWorld.eType[nearestIdx] === 3 ? 1.9 : 1.25;
      const tz = this.entityWorld.eZ[nearestIdx] + hgt;
      const ex = tx - this.player.x;
      const ey = ty - this.player.y;
      const ez = tz - (this.player.z + this.player.eyeOffset);
      desiredYaw = Math.atan2(ey, ex);
      desiredPitch = Math.atan2(ez, Math.hypot(ex, ey) || 1.0);
      shouldFire = true;
    }

    let yawErr = desiredYaw - this.player.yaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    this.input.lookDeltaYaw = yawErr * Math.min(1.0, dt * 10.0);
    this.input.lookDeltaPitch = (desiredPitch - this.player.pitch) * Math.min(1.0, dt * 10.0);

    // Move along world patrol vector transformed into player-local moveX/moveY
    const fwdX = Math.cos(this.player.yaw), fwdY = Math.sin(this.player.yaw);
    const rightX = fwdY, rightY = -fwdX;
    if (distPatrol > 2.5) {
      const wx = dxP / distPatrol, wy = dyP / distPatrol;
      this.input.moveY = wx * fwdX + wy * fwdY;
      this.input.moveX = wx * rightX + wy * rightY;
    } else {
      this.input.moveX = Math.sin(this.strafePhase) * 0.85;
      this.input.moveY = 0.25;
    }

    const slot = this.weaponSys.currentWeapon();
    this.input.fireHeld = shouldFire && slot.mag > 0;
    this.input.firePressed = this.input.fireHeld;
    if (slot.mag === 0 && slot.reserve === 0) {
      this.input.switchWeaponPressed = true;
    }
    // Keep bot alive if shields drop critically during automated rule verification
    if (this.player.health < 22) {
      this.player.health = this.player.maxHealth;
      this.player.shield = this.player.maxShield;
    }

    // Check if 2 full rounds have completed!
    if (this.roundDirector.roundHistory.length >= this.targetRoundsToFinish) {
      this.verifyingPostFlow = true;
      this.completeAndAssert();
    }
  }

  async completeAndAssert() {
    const rd = this.roundDirector;
    const hist = rd.roundHistory;
    const assertions = [];
    const assert = (name, cond, detail) => {
      assertions.push({ name, pass: Boolean(cond), detail });
    };

    assert('completedTwoRounds', hist.length >= 2, `Completed ${hist.length} rounds`);

    for (let i = 0; i < hist.length; i++) {
      const h = hist[i];
      const expected = getRoundComposition(h.round);
      assert(
        `round${h.round}_exact5MinDuration`,
        Math.abs(h.durationSec - 300.0) <= 0.25,
        `measured=${h.durationSec}s vs expected=300.0s`
      );
      assert(
        `round${h.round}_gruntCount`,
        h.spawned.g === expected.g,
        `spawned=${h.spawned.g} vs doc=${expected.g}`
      );
      assert(
        `round${h.round}_jackalCount`,
        h.spawned.j === expected.j,
        `spawned=${h.spawned.j} vs doc=${expected.j}`
      );
      assert(
        `round${h.round}_eliteCount`,
        h.spawned.e === expected.e,
        `spawned=${h.spawned.e} vs doc=${expected.e}`
      );
      const expectedSpawnedH = expected.h - h.queuedHuntersUnspawnedDueTo4Cap;
      assert(
        `round${h.round}_hunterCountAndEvenPairing`,
        (h.spawned.h % 2 === 0) && (h.spawned.h === expectedSpawnedH),
        `spawned=${h.spawned.h} (even=${h.spawned.h % 2 === 0}), queuedBy4Cap=${h.queuedHuntersUnspawnedDueTo4Cap}, docTotal=${expected.h}`
      );

      if (h.round <= 5) {
        const secDoc = SECTION_DIST_1_TO_5[h.round];
        const expSecTotals = secDoc.map((row) => row[0] + row[1] + row[2] + row[3]);
        const matchSec = expSecTotals.every((v, idx) => h.bySection[idx] === v);
        assert(
          `round${h.round}_sectionDistribution`,
          matchSec,
          `spawnedBySection=${JSON.stringify(h.bySection)} vs doc=${JSON.stringify(expSecTotals)}`
        );
      }
    }

    assert(
      'huntersNeverOddAndMax4OnField',
      !rd.oddHunterCountEverObserved && rd.maxSimultaneousHuntersObserved <= 4,
      `oddObserved=${rd.oddHunterCountEverObserved}, maxSimultaneous=${rd.maxSimultaneousHuntersObserved}`
    );

    // Exercise Checkpoint Screen -> Finish Confirmation -> 5-Card Run Summary -> 1080x1920 PNG Export!
    const lastRound = hist[hist.length - 1].round;
    if (this.postRoundUI.checkpointEl.classList.contains('hidden')) {
      this.postRoundUI.openCheckpoint(lastRound, rd.totalPlayTimeSec, this.weaponSys);
    }
    const checkpointVisible = !this.postRoundUI.checkpointEl.classList.contains('hidden');
    assert('checkpointScreenWorking', checkpointVisible, `title=${this.postRoundUI.cpTitle.textContent}`);

    // Trigger Finish -> Yes -> Run Summary
    this.postRoundUI.btnFinish.click();
    document.getElementById('btn-cp-yes').click();
    const summaryVisible = !this.postRoundUI.summaryEl.classList.contains('hidden');
    assert('runSummary5CardsWorking', summaryVisible, `earnedTitle=${this.postRoundUI.currentStats?.earnedTitle}`);

    // Export & verify 1080x1920 Share Image PNG Blob
    const pngRes = await this.postRoundUI.generateSharePng();
    const pngValid = Boolean(pngRes && pngRes.blob && pngRes.width === 1080 && pngRes.height === 1920 && pngRes.blob.size > 8000);
    assert(
      'shareImage1080x1920PngValid',
      pngValid,
      pngRes ? `${pngRes.width}x${pngRes.height}, bytes=${pngRes.blob?.size}` : 'null'
    );

    const allPassed = assertions.every((a) => a.pass);
    const report = {
      botCompleted: true,
      allAssertionsPassed: allPassed,
      roundsPlayed: hist,
      totalKillsByBot: this.weaponSys.totalKills,
      sharePngBytes: pngRes?.blob?.size || 0,
      assertions
    };

    this.finished = true;
    window.__BOT_RESULT = report;
    window.__BOT_DONE = true;
    console.log('BOT_JSON:' + JSON.stringify(report));
  }
}