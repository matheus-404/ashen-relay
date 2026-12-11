// Ashen Relay — Main Entry Point (M3: Refined Procedural Models + Enemy AI, Wave Spawner, Rounds, Checkpoint, Wrapped PNG & ?bot=1)

import { CAMERA_POSES, DEG2RAD, parseQueryFlags } from './constants.js';
import { buildWorldGeometry } from './world_gen.js';
import { buildEntityMeshes, EntityWorld } from './entities_gen.js';
import { Renderer } from './renderer.js';
import { BenchmarkRunner } from './bench.js';
import { SettingsManager } from './settings.js';
import { SettingsUI } from './settings_ui.js';
import { InputManager } from './input.js';
import { CollisionWorld } from './collision.js';
import { PlayerController } from './player.js';
import { WeaponSystem, WEAPON_DEFS } from './weapons.js';
import { HudSystem } from './hud.js';
import { RoundDirector } from './rounds.js';
import { PostRoundUI, formatDurationMMSS } from './summary.js';
import { AutomatedBot } from './bot.js';
import { GameAudio } from './audio.js';

async function boot() {
  const flags = parseQueryFlags();
  const urlParams = new URLSearchParams(window.location.search);
  const autoPlay = urlParams.get('play') === '1' || flags.bot;
  const botTurbo = flags.bot && urlParams.get('fast') === '1';
  const showcaseMode = urlParams.get('showcase') === '1';

  const canvas = document.getElementById('gpu-canvas');
  const loadingScreen = document.getElementById('loading-screen');
  const loadStatus = document.getElementById('load-status');
  const loadBar = document.getElementById('load-bar');
  const titleActions = document.getElementById('title-actions');
  const btnPlay = document.getElementById('btn-play');
  const btnTitleSettings = document.getElementById('btn-title-settings');
  const pauseScreen = document.getElementById('pause-screen');
  const pauseHint = document.getElementById('pause-resume-hint');
  const statsOverlay = document.getElementById('stats-overlay');
  const statsBody = document.getElementById('stats-body');
  const btnCloseStats = document.getElementById('btn-close-stats');
  const unsupportedScreen = document.getElementById('unsupported-screen');
  const unsupportedMsg = document.getElementById('unsupported-msg');
  const benchOverlay = document.getElementById('bench-overlay');
  const benchJsonPre = document.getElementById('bench-json');

  if (flags.pose > 0 || showcaseMode) {
    loadingScreen.classList.add('hidden');
  }

  const onProgress = (pct, msg) => {
    loadBar.style.width = pct + '%';
    loadStatus.textContent = msg;
  };

  onProgress(4, 'LOADING PERSISTENT SETTINGS...');
  const settings = new SettingsManager();
  await settings.load();

  onProgress(10, 'GENERATING PROCEDURAL CANYON, MODELS & COLLISION...');
  const worldGeo = buildWorldGeometry();
  const entityMeshes = buildEntityMeshes();
  const entityWorld = new EntityWorld(flags.seed);
  const collision = new CollisionWorld();

  const renderer = new Renderer(canvas);
  if (flags.pose > 0 || flags.bench || showcaseMode) {
    renderer.fixedWidth = 1920;
    renderer.fixedHeight = 1080;
  }
  try {
    await renderer.init(worldGeo, entityMeshes, onProgress);
  } catch (err) {
    loadingScreen.classList.add('hidden');
    unsupportedScreen.classList.remove('hidden');
    if (err && err.message) {
      unsupportedMsg.textContent = 'WebGPU initialization failed: ' + err.message +
        ' Please use a recent desktop or mobile browser with WebGPU enabled.';
    }
    window.__WEBGPU_UNSUPPORTED = true;
    console.error(err);
    return;
  }

  window.addEventListener('resize', () => {
    renderer.resizeIfNeeded(false, settings.values.resScale * 0.01);
  });

  // =========================================================================
  // OPTIONAL MODEL SHOWCASE GALLERY (?showcase=1) — Close-up inspection of refined models
  // =========================================================================
  if (showcaseMode) {
    const viewIdx = parseInt(urlParams.get('view') || '1', 10);
    const weaponSys = new WeaponSystem(collision, flags.seed);
    weaponSys.pActive.fill(0);
    entityWorld.clearAllEnemies();

    if (viewIdx === 1) {
      // View 1: Grunt, Jackal (w/ curved notched cyan shield), Elite Minor (Arc Rifle), Elite Ultra (Phase Blade)
      const sG = entityWorld.spawnEnemy(0, 0, -2.5, -52.0, 0.03); entityWorld.eYaw[sG] = -1.35; entityWorld.ePrevYaw[sG] = -1.35; entityWorld.eWeapon[sG] = 10;
      const sJ = entityWorld.spawnEnemy(1, 0, -0.9, -52.0, 0.03); entityWorld.eYaw[sJ] = -1.42; entityWorld.ePrevYaw[sJ] = -1.42; entityWorld.eWeapon[sJ] = 9;
      const sE = entityWorld.spawnEnemy(2, 0,  0.9, -52.0, 0.03); entityWorld.eYaw[sE] = -1.72; entityWorld.ePrevYaw[sE] = -1.72; entityWorld.eWeapon[sE] = 8;
      const sU = entityWorld.spawnEnemy(2, 2,  2.7, -52.0, 0.03); entityWorld.eYaw[sU] = -1.85; entityWorld.ePrevYaw[sU] = -1.85; entityWorld.eWeapon[sU] = 11;
    } else if (viewIdx === 2) {
      // View 2: Hunter Pair — Front-3/4 (shield + 4-claw cannon + spines) & Rear-3/4 (exposed orange dorsal worm-flesh!)
      const h1 = entityWorld.spawnEnemy(3, 0, -1.5, -51.8, 0.03); entityWorld.eYaw[h1] = -1.85; entityWorld.ePrevYaw[h1] = -1.85;
      const h2 = entityWorld.spawnEnemy(3, 0,  1.8, -51.8, 0.03); entityWorld.eYaw[h2] =  0.75; entityWorld.ePrevYaw[h2] =  0.75;
    } else if (viewIdx === 3) {
      // View 3: Ghost (Viper Skiff) + Gungoose (Badger ATV) + Harbinger Dropship in background
      entityWorld.vKind[0] = 0; entityWorld.vX[0] =  1.8; entityWorld.vY[0] = -52.0; entityWorld.vZ[0] = 0.03; entityWorld.vYaw[0] = -2.15;
      entityWorld.vKind[2] = 1; entityWorld.vX[2] = -1.8; entityWorld.vY[2] = -52.0; entityWorld.vZ[2] = 0.08; entityWorld.vYaw[2] = -1.05;
      entityWorld.dropshipActive = 1; entityWorld.dropX = 0; entityWorld.dropY = -28; entityWorld.dropZ = 11.5; entityWorld.dropYaw = -1.9;
      entityWorld.dropPrevX = 0; entityWorld.dropPrevY = -28; entityWorld.dropPrevZ = 11.5; entityWorld.dropPrevYaw = -1.9;
    } else {
      // View 4: All 13 Weapons in 2 close-up rows (Top: 7 Terran weapons 0..6, Bottom: 6 Concord weapons 7..12)
      for (let w = 0; w < 13; w++) {
        const isAlien = w >= 7;
        const col = isAlien ? (w - 7) : w;
        const span = isAlien ? 5 : 6;
        weaponSys.pActive[w] = 1;
        weaponSys.pWpnId[w] = w;
        weaponSys.pX[w] = (col - span * 0.5) * 0.86;
        weaponSys.pY[w] = -53.2;
        weaponSys.pZ[w] = isAlien ? 0.42 : 1.08;
      }
    }
    for (let v = 0; v < 5; v++) {
      if (viewIdx !== 3) { entityWorld.vX[v] = 90; entityWorld.vY[v] = -80; }
      entityWorld.vPrevX[v] = entityWorld.vX[v]; entityWorld.vPrevY[v] = entityWorld.vY[v];
      entityWorld.vPrevZ[v] = entityWorld.vZ[v]; entityWorld.vPrevYaw[v] = entityWorld.vYaw[v];
    }

    entityWorld.update(0.0, 0.0, null, weaponSys, WEAPON_DEFS);
    // Orient all 13 showcase weapons at uniform 3/4 profile yaw (-0.35 rad) for crisp side inspection
    if (viewIdx === 4) {
      for (let w = 0; w < 13; w++) {
        const off = entityWorld.batchStart[7 + w] * 16;
        entityWorld.instanceData[off + 3] = -0.32;
        entityWorld.instanceData[off + 7] = -0.32;
      }
    }

    let cx = 0.1, cy = -56.2, cz = 1.55, cyaw = 90 * DEG2RAD, cpitch = -3 * DEG2RAD, cfov = 58;
    if (viewIdx === 2) { cx = 0.15; cy = -56.4; cz = 1.95; cyaw = 90 * DEG2RAD; cpitch = -2 * DEG2RAD; cfov = 56; }
    if (viewIdx === 3) { cx = 0.0;  cy = -56.8; cz = 1.85; cyaw = 90 * DEG2RAD; cpitch =  2 * DEG2RAD; cfov = 60; }
    if (viewIdx === 4) { cx = 0.0;  cy = -56.1; cz = 1.05; cyaw = 90 * DEG2RAD; cpitch = -1 * DEG2RAD; cfov = 62; }

    for (let s = 0; s < 16; s++) {
      renderer.renderFrame(cx, cy, cz, cyaw, cpitch, cfov, 0.5, entityWorld, false, s === 0 ? 0 : s / (s + 1));
    }
    await renderer.device.queue.onSubmittedWorkDone();
    window.__SHOWCASE_READY = true;
    return;
  }

  // =========================================================================
  // MODE 1: FIXED CAMERA POSE (?pose=1..6) — Converge 16x Halton TAA and STOP
  // =========================================================================
  if (flags.pose > 0) {
    const pose = CAMERA_POSES[flags.pose - 1];
    const fixedTime = 1.0;
    entityWorld.update(0.016, fixedTime);

    const yawRad = pose.yawDeg * DEG2RAD;
    const pitchRad = pose.pitchDeg * DEG2RAD;
    for (let s = 0; s < 16; s++) {
      const weight = s === 0 ? 0.0 : (s / (s + 1));
      renderer.renderFrame(
        pose.pos[0], pose.pos[1], pose.pos[2],
        yawRad, pitchRad, pose.fovDeg,
        fixedTime, entityWorld, false, weight
      );
    }
    await renderer.device.queue.onSubmittedWorkDone();

    window.__POSE_INFO = pose;
    window.__POSE_READY = true;
    console.log('POSE_READY:' + JSON.stringify(pose));
    return;
  }

  // =========================================================================
  // MODE 2: AUTOMATED BENCHMARK HARNESS (?bench=1)
  // =========================================================================
  if (flags.bench) {
    loadingScreen.classList.add('hidden');
    const bench = new BenchmarkRunner(renderer, entityWorld);
    let lastTs = performance.now();
    let simTime = 0.0;

    document.getElementById('btn-copy-bench').addEventListener('click', () => {
      if (navigator.clipboard && window.__BENCH_RESULT) {
        navigator.clipboard.writeText(JSON.stringify(window.__BENCH_RESULT, null, 2));
      }
    });
    document.getElementById('btn-close-bench').addEventListener('click', () => {
      benchOverlay.classList.add('hidden');
    });

    const benchTick = async (now) => {
      const cpuStart = performance.now();
      const rawDt = (now - lastTs) * 0.001;
      const dtMs = now - lastTs;
      lastTs = now;
      const dt = Math.min(Math.max(rawDt, 0.0005), 0.1);
      simTime += dt;

      renderer.resizeIfNeeded(false);
      const cam = bench.stepCamera(dt);

      if (bench.phase === 3) {
        await bench.runUncappedGpuStressProbe(simTime);
        await renderer.device.queue.onSubmittedWorkDone();
        await new Promise((r) => setTimeout(r, 40));
        const report = bench.buildFinalReport();
        window.__BENCH_RESULT = report;
        window.__BENCH_DONE = true;
        const jsonStr = JSON.stringify(report, null, 2);
        console.log('BENCH_JSON:' + JSON.stringify(report));
        benchJsonPre.textContent = jsonStr;
        benchOverlay.classList.remove('hidden');
        return;
      }

      entityWorld.update(dt, simTime);
      bench.drawBenchHud(renderer.hud);
      renderer.renderFrame(cam.x, cam.y, cam.z, cam.yawRad, cam.pitchRad, cam.fovDeg, simTime, entityWorld, true);

      const cpuExecMs = performance.now() - cpuStart;
      bench.recordFrameCpu(cpuExecMs, dtMs);
      requestAnimationFrame(benchTick);
    };

    requestAnimationFrame((t0) => {
      lastTs = t0;
      requestAnimationFrame(benchTick);
    });
    return;
  }

  // =========================================================================
  // MODE 3: FULL WAVE-SURVIVAL GAMEPLAY (Title -> Rounds 1..N -> Checkpoint -> Wrapped Summary & ?bot=1)
  // =========================================================================
  const input = new InputManager(canvas, settings);
  const player = new PlayerController(collision, flags.god);
  const weaponSys = new WeaponSystem(collision, flags.seed);
  const gameAudio = new GameAudio(settings);
  weaponSys.onSound = (kind, id) => gameAudio.play(kind, id);
  const hudSys = new HudSystem();
  const roundDirector = new RoundDirector(entityWorld, weaponSys, player, hudSys, renderer, flags.seed);
  const postRoundUI = new PostRoundUI(input);
  let bot = null;

  let gameState = 'title'; // 'title' | 'playing' | 'paused' | 'checkpoint' | 'summary' | 'touchEdit'
  let statsPinnedFromPause = false;

  const settingsUI = new SettingsUI(settings, input, () => {
    gameState = 'touchEdit';
    pauseScreen.classList.add('hidden');
    input.gameplayActive = false;
    input.openTouchEditor(() => {
      enterPause('settings-done');
    });
  });

  settings.onChange = () => {
    renderer.resizeIfNeeded(true, settings.values.resScale * 0.01);
    gameAudio.updateVolume();
  };

  roundDirector.onCheckpointReached = (roundCompleted) => {
    if (bot) return; // Bot drives Checkpoint verification directly in completeAndAssert()
    gameState = 'checkpoint';
    input.gameplayActive = false;
    input.releasePointerLock();
    postRoundUI.openCheckpoint(roundCompleted, roundDirector.totalPlayTimeSec, weaponSys);
  };

  postRoundUI.onContinue = () => {
    roundDirector.continueFromCheckpoint();
    gameState = 'playing';
    input.gameplayActive = true;
    input.requestPointerLock();
  };

  postRoundUI.onFinishConfirmed = () => {
    gameState = 'summary';
    input.gameplayActive = false;
    input.releasePointerLock();
    postRoundUI.openRunSummary(roundDirector.completedRounds, roundDirector.totalPlayTimeSec, weaponSys);
  };

  postRoundUI.onRestartTitle = () => {
    gameState = 'title';
    input.gameplayActive = false;
    entityWorld.clearAllEnemies();
    loadingScreen.classList.remove('hidden');
  };

  function startMatch() {
    gameAudio.enable();
    loadingScreen.classList.add('hidden');
    pauseScreen.classList.add('hidden');
    statsOverlay.classList.add('hidden');
    postRoundUI.checkpointEl.classList.add('hidden');
    postRoundUI.summaryEl.classList.add('hidden');

    player.resetToCourtyard();
    weaponSys.resetLoadout();
    roundDirector.startRun(flags.round);

    if (flags.bot) {
      bot = new AutomatedBot(player, input, weaponSys, entityWorld, roundDirector, postRoundUI, flags.round);
    }

    gameState = 'playing';
    input.gameplayActive = !flags.bot;
    if (!flags.bot) input.requestPointerLock();
  }

  document.addEventListener('visibilitychange', () => gameAudio.updateVolume());

  function enterPause() {
    if (flags.bot || (gameState !== 'playing' && gameState !== 'touchEdit')) return;
    gameState = 'paused';
    input.gameplayActive = false;
    input.releasePointerLock();
    pauseHint.textContent = (input.activeScheme === 'kbm') ? 'CLICK TO RESUME' : 'PRESS RESUME';
    pauseScreen.classList.remove('hidden');
  }

  function resumePlay() {
    if (settingsUI.isOpen) settingsUI.close();
    statsPinnedFromPause = false;
    statsOverlay.classList.add('hidden');
    pauseScreen.classList.add('hidden');
    gameState = 'playing';
    input.gameplayActive = true;
    input.requestPointerLock();
  }

  function refreshStatsDom() {
    const acc = weaponSys.shotsFired > 0 ? Math.round((weaponSys.shotsHit / weaponSys.shotsFired) * 100) : 0;
    const pad2 = (n) => (n < 10 ? '0' + n : '' + n);
    statsBody.innerHTML =
      `<span>ROUND</span><strong>${pad2(roundDirector.roundNum)} (${roundDirector.phase.toUpperCase()})</strong>` +
      `<span>TOTAL PLAY TIME</span><strong>${formatDurationMMSS(roundDirector.totalPlayTimeSec)}</strong>` +
      `<span>HOSTILES ELIMINATED</span><strong>${weaponSys.totalKills}</strong>` +
      `<span>MELEE KILLS</span><strong>${weaponSys.meleeKills}</strong>` +
      `<span>ACCURACY</span><strong>${acc}% (${weaponSys.shotsHit}/${weaponSys.shotsFired})</strong>` +
      `<span>LONGEST HEADSHOT</span><strong>${weaponSys.longestHeadshotM.toFixed(1)} m</strong>` +
      `<span>ACTIVE INPUT</span><strong>${input.activeScheme.toUpperCase()}</strong>`;
  }

  input.onPauseRequested = () => enterPause();

  btnPlay.addEventListener('click', () => startMatch());
  btnTitleSettings.addEventListener('click', () => settingsUI.open('controls'));

  document.getElementById('btn-resume').addEventListener('click', () => resumePlay());
  document.getElementById('btn-pause-controls').addEventListener('click', () => settingsUI.open('controls'));
  document.getElementById('btn-pause-settings').addEventListener('click', () => settingsUI.open('kbm'));
  document.getElementById('btn-pause-stats').addEventListener('click', () => {
    statsPinnedFromPause = true;
    refreshStatsDom();
    btnCloseStats.classList.remove('hidden');
    statsOverlay.classList.remove('hidden');
  });
  btnCloseStats.addEventListener('click', () => {
    statsPinnedFromPause = false;
    btnCloseStats.classList.add('hidden');
    statsOverlay.classList.add('hidden');
  });
  document.getElementById('btn-pause-quit').addEventListener('click', () => {
    pauseScreen.classList.add('hidden');
    statsOverlay.classList.add('hidden');
    gameState = 'title';
    input.gameplayActive = false;
    entityWorld.clearAllEnemies();
    loadingScreen.classList.remove('hidden');
  });

  pauseScreen.addEventListener('click', (e) => {
    if (e.target === pauseScreen && !settingsUI.isOpen && !statsPinnedFromPause) {
      resumePlay();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (gameState === 'paused' && e.code === 'Escape' && !settingsUI.isOpen) {
      resumePlay();
    }
  });

  loadStatus.textContent = 'INSTALLATION 04-ASHEN // READY';
  titleActions.classList.remove('hidden');

  if (autoPlay) {
    startMatch();
  }

  let lastTime = performance.now();
  let simTime = 0.0;
  let lastRenderTime = 0.0;

  const stepSimulationSlice = (sliceDt) => {
    simTime += sliceDt;

    if (bot) {
      bot.drive(sliceDt);
    } else {
      player.computeAimAssist(sliceDt, input, settings, entityWorld);
      input.poll(sliceDt, weaponSys.currentZoomFactor(), player.aimFriction, player.strafeAssistYaw);
      if (input.pausePressed) {
        enterPause();
        return;
      }
      if (input.toggleHudPressed) {
        hudSys.hidden = !hudSys.hidden;
      }
      if (input.statsHeld && !statsPinnedFromPause) {
        refreshStatsDom();
        statsOverlay.classList.remove('hidden');
      } else if (!statsPinnedFromPause && !statsOverlay.classList.contains('hidden')) {
        statsOverlay.classList.add('hidden');
      }
    }

    roundDirector.update(sliceDt);
    if (gameState !== 'playing') return;

    player.update(sliceDt, input, settings);
    weaponSys.update(sliceDt, player, input, entityWorld);
    entityWorld.update(sliceDt, simTime, player, weaponSys, WEAPON_DEFS, collision, input);

    // Player defeated -> show 5-card Wrapped Run Summary!
    if (player.health <= 0 && !player.godMode && !bot) {
      gameState = 'summary';
      input.gameplayActive = false;
      input.releasePointerLock();
      postRoundUI.openRunSummary(roundDirector.completedRounds, roundDirector.totalPlayTimeSec, weaponSys);
    }
  };

  const loop = (now) => {
    requestAnimationFrame(loop);

    const cap = settings.values.fpsCap;
    if (cap > 0 && !botTurbo) {
      const minInterval = 1000.0 / cap - 0.5;
      if (now - lastRenderTime < minInterval) return;
    }
    lastRenderTime = now;

    const dt = Math.min(Math.max((now - lastTime) * 0.001, 0.0005), 0.05);
    lastTime = now;

    if (settingsUI.isOpen) {
      settingsUI.tickWhileOpen();
    }

    renderer.resizeIfNeeded(false, settings.values.resScale * 0.01);
    const brightMult = 0.5 + (settings.values.brightness * 0.01);

    if (gameState === 'title') {
      simTime += dt;
      const ang = -1.35 + Math.sin(simTime * 0.12) * 0.35;
      const rx = Math.cos(ang) * 38.0;
      const ry = Math.sin(ang) * 38.0;
      const rz = 8.5;
      const yaw = Math.atan2(-ry, -rx);
      entityWorld.update(dt, simTime);
      renderer.renderFrame(rx, ry, rz, yaw, 0.06, 78.0, simTime, entityWorld, false, -1, brightMult);
      return;
    }

    if (gameState === 'playing' && (!bot || !bot.finished)) {
      if (botTurbo) {
        // Fixed 50ms deterministic simulation slices for fast automated CI verification (?bot=1&fast=1)
        for (let s = 0; s < 32; s++) {
          if (bot && (bot.finished || bot.verifyingPostFlow)) break;
          stepSimulationSlice(0.05);
        }
      } else {
        stepSimulationSlice(dt);
      }
    }

    const baseFov = (input.activeScheme === 'touch') ? settings.values.fovMobile : settings.values.fovDesktop;
    const zoomF = weaponSys.currentZoomFactor();
    const effFov = (2.0 * Math.atan(Math.tan(baseFov * 0.5 * DEG2RAD) / zoomF)) / DEG2RAD;

    const shakeScale = settings.values.reduceMotion ? 0.0 : (settings.values.cameraShake * 0.01);
    const sx = Math.sin(simTime * 47.0) * player.shakeAmp * shakeScale;
    const sz = Math.cos(simTime * 53.0) * player.shakeAmp * shakeScale;

    const eyeX = player.x + sx;
    const eyeY = player.y;
    const eyeZ = player.z + player.eyeOffset + sz + Math.sin(player.bobPhase) * 0.018 * player.bobAmount;
    const viewYaw = player.yaw + player.recoilYaw;
    const viewPitch = Math.max(-1.53, Math.min(1.53, player.pitch + player.recoilPitch));

    hudSys.render(
      gameState === 'playing' ? dt : 0.0,
      simTime, renderer.hud, player, weaponSys, entityWorld, input, settings,
      roundDirector.roundNum, roundDirector.remainingClockSec()
    );

    renderer.renderFrame(eyeX, eyeY, eyeZ, viewYaw, viewPitch, effFov, simTime, entityWorld, true, -1, brightMult);
  };

  requestAnimationFrame(loop);
}

boot();
