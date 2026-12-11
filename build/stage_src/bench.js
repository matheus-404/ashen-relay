// Built-in Benchmark Harness (?bench=1) — Zero-Allocation Telemetry for 60s Fly-Through + Round-10 Stress Run

import { GPU_PASS_BUDGETS_MS } from './constants.js';
import { evalCatmullRom3 } from './math.js';

const MAX_SAMPLES = 32768;

// Closed 12-point Catmull-Rom Camera Position Spline touring all 5 map sections over 60 seconds
const FLY_CAM_PTS = new Float32Array([
  -16.0, -45.0,  5.5, // 0: South Courtyard overlooking Road & Relay
   -4.0, -24.0,  5.2, // 1: South Ramp rising onto Relay Platform
   16.0,  -6.0,  6.0, // 2: East side of Relay Platform looking W into 12-deg Dusk Sun
   12.0,  22.0,  6.5, // 3: North Ramp approaching North Bridge
   -6.0,  52.0,  6.8, // 4: Mid-span along 60m North Bridge & 25m Ravine
   18.0,  66.0, 10.5, // 5: Sweeping east of Collapsed North Archway
   54.0,  22.0, 15.8, // 6: North-west crest of 12m East Sniper Ridge & Bent Violet Spire
   64.5,   4.0, 14.5, // 7: Atop East Sniper Ridge behind basalt boulders looking W across canyon
   38.0, -24.0,  7.5, // 8: Descending East Ridge switchback ramp past parked Ghost (+50, -8)
   -8.0, -34.0,  5.5, // 9: Crossing asphalt road toward West Basin
  -35.0, -19.0,  5.4, // 10: Rim of West Flooded Basin (-55, 0) & Crashed 22m Hauler
  -44.0,  16.0,  6.2  // 11: North of West Basin looking at Purple Staging Pad & Relay Obelisk
]);

const FLY_LOOK_PTS = new Float32Array([
    0.0,   0.0,  7.5, // 0 -> Obelisk & Sky Ring
    0.0,   4.0,  6.5, // 1 -> Relay Deck & Obelisk
  -35.0,   2.0,  5.0, // 2 -> Western Dusk Sun & Long Shadows
    0.0,  58.0,  5.0, // 3 -> North Bridge & Collapsed Archway
    0.0,  82.0,  4.5, // 4 -> North Archway & Ravine
   35.0,  15.0, 10.0, // 5 -> East Sniper Ridge
   60.0,  15.0, 13.0, // 6 -> Bent Violet Spire
  -10.0,   0.0,  5.5, // 7 -> Panoramic Relay & Western Sun
    0.0, -58.0,  3.5, // 8 -> South Bunker & Garage
  -48.0,   2.0,  1.5, // 9 -> West Basin Water & Hauler
  -56.0,   3.0,  1.2, // 10 -> Crashed Hauler, Containers & Staging Pad
    0.0, -48.0,  4.0  // 11 -> South Courtyard & Bunker
]);

// High-load Round-10 Stress Camera Spline keeping maximum enemies, Hunters, Dropship, Water & Shadows in frustum
const STRESS_CAM_PTS = new Float32Array([
  -20.0, -24.0,  8.0,
   22.0,  -8.0,  8.2,
   15.0,  26.0,  8.5,
  -16.0,  30.0,  8.5,
  -30.0,  -4.0,  7.2,
    0.0, -42.0,  6.5
]);

const STRESS_LOOK_PTS = new Float32Array([
    0.0,  10.0,  3.8,
   -6.0,   6.0,  3.5,
    0.0,  46.0,  5.0,
    0.0,  12.0,  4.0,
  -50.0,   2.0,  1.2,
    0.0, -10.0,  3.8
]);

class PhaseStatsBuffer {
  constructor() {
    this.cpuCount = 0;
    this.gpuCount = 0;
    this.cpuMs = new Float64Array(MAX_SAMPLES);
    this.dtMs = new Float64Array(MAX_SAMPLES);
    this.gpuTotal = new Float64Array(MAX_SAMPLES);
    this.gpuPass0 = new Float64Array(MAX_SAMPLES);
    this.gpuPass1 = new Float64Array(MAX_SAMPLES);
    this.gpuPass2 = new Float64Array(MAX_SAMPLES);
    this.gpuPass3 = new Float64Array(MAX_SAMPLES);
    this.gpuPass4 = new Float64Array(MAX_SAMPLES);
  }

  recordCpu(cpuExecMs, frameDtMs) {
    if (this.cpuCount >= MAX_SAMPLES) return;
    const i = this.cpuCount++;
    this.cpuMs[i] = cpuExecMs;
    this.dtMs[i] = frameDtMs;
  }

  recordGpu(totalMs, passArr) {
    if (this.gpuCount >= MAX_SAMPLES) return;
    const i = this.gpuCount++;
    this.gpuTotal[i] = totalMs;
    this.gpuPass0[i] = passArr[0];
    this.gpuPass1[i] = passArr[1];
    this.gpuPass2[i] = passArr[2];
    this.gpuPass3[i] = passArr[3];
    this.gpuPass4[i] = passArr[4];
  }

  summarize(hasGpuTimestamps) {
    const statOf = (arr, n) => {
      if (n <= 0) return { count: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
      const copy = Array.from(arr.subarray(0, n)).sort((a, b) => a - b);
      let sum = 0;
      for (let i = 0; i < n; i++) sum += copy[i];
      const pick = (q) => Number(copy[Math.min(n - 1, Math.floor(n * q))].toFixed(4));
      return {
        count: n,
        avg: Number((sum / n).toFixed(4)),
        p50: pick(0.50),
        p95: pick(0.95),
        p99: pick(0.99),
        max: Number(copy[n - 1].toFixed(4))
      };
    };

    const useGpu = hasGpuTimestamps && this.gpuCount > 10;
    return {
      framesMeasured: this.cpuCount,
      gpuSamplesResolved: this.gpuCount,
      cpuExecutionMs: statOf(this.cpuMs, this.cpuCount),
      frameIntervalMs: statOf(this.dtMs, this.cpuCount),
      gpuTotalMs: useGpu ? statOf(this.gpuTotal, this.gpuCount) : null,
      gpuPerPassMs: useGpu ? {
        shadowCSM:           statOf(this.gpuPass0, this.gpuCount),
        opaqueWorldEntities: statOf(this.gpuPass1, this.gpuCount),
        skyWaterParticles:   statOf(this.gpuPass2, this.gpuCount),
        hdrBloom:            statOf(this.gpuPass3, this.gpuCount),
        taaTonemapHud:       statOf(this.gpuPass4, this.gpuCount)
      } : null
    };
  }
}

export class BenchmarkRunner {
  constructor(renderer, entityWorld) {
    this.renderer = renderer;
    this.entityWorld = entityWorld;

    this.flyStats = new PhaseStatsBuffer();
    this.stressStats = new PhaseStatsBuffer();

    this.phase = 1; // 1 = 60s fly-through, 2 = Round-10 stress run, 3 = finished
    this.phaseElapsed = 0;
    this.flyDurationSec = 60.0;
    this.minStressDurationSec = 18.0;
    // Guarantee >= 3000 frames in Round-10 stress run (or >= 3000 total fallback frames)
    this.minStressFrames = 3000;

    this.camPos = new Float32Array(3);
    this.lookPos = new Float32Array(3);
    this.camOut = { x: 0, y: -45, z: 5.5, yawRad: 1.57, pitchRad: 0, fovDeg: 78 };

    this.heapStartMB = (performance.memory && performance.memory.usedJSHeapSize)
      ? performance.memory.usedJSHeapSize / (1024 * 1024)
      : null;

    // Bind GPU timestamp listener once (zero per-frame closures!)
    this.renderer.enableGpuTiming = true;
    this.renderer.onGpuSample = (totalMs, passArr) => {
      // Skip first 4 warmup frames after phase transition
      if (this.phase === 1 && this.phaseElapsed > 0.15) {
        this.flyStats.recordGpu(totalMs, passArr);
      } else if (this.phase === 2 && this.phaseElapsed > 0.15) {
        this.stressStats.recordGpu(totalMs, passArr);
      }
    };
  }

  stepCamera(dt) {
    this.phaseElapsed += dt;

    if (this.phase === 1 && this.phaseElapsed >= this.flyDurationSec) {
      this.phase = 2;
      this.phaseElapsed = 0.0;
      this.entityWorld.activateRound10Stress(true);
      this.renderer.resetHistory = true;
    } else if (
      this.phase === 2 &&
      this.phaseElapsed >= this.minStressDurationSec &&
      this.stressStats.cpuCount >= this.minStressFrames
    ) {
      this.phase = 3;
    }

    if (this.phase === 1) {
      const tNorm = (this.phaseElapsed / this.flyDurationSec) % 1.0;
      evalCatmullRom3(this.camPos, FLY_CAM_PTS, 12, tNorm);
      evalCatmullRom3(this.lookPos, FLY_LOOK_PTS, 12, tNorm);
    } else {
      const tNorm = (this.phaseElapsed / 24.0) % 1.0;
      evalCatmullRom3(this.camPos, STRESS_CAM_PTS, 6, tNorm);
      evalCatmullRom3(this.lookPos, STRESS_LOOK_PTS, 6, tNorm);
    }

    const dx = this.lookPos[0] - this.camPos[0];
    const dy = this.lookPos[1] - this.camPos[1];
    const dz = this.lookPos[2] - this.camPos[2];
    const horiz = Math.hypot(dx, dy) || 1e-5;

    this.camOut.x = this.camPos[0];
    this.camOut.y = this.camPos[1];
    this.camOut.z = this.camPos[2];
    this.camOut.yawRad = Math.atan2(dy, dx);
    this.camOut.pitchRad = Math.atan2(dz, horiz);
    return this.camOut;
  }

  recordFrameCpu(cpuExecMs, dtMs) {
    if (this.phase === 1 && this.phaseElapsed > 0.15) {
      this.flyStats.recordCpu(cpuExecMs, dtMs);
    } else if (this.phase === 2 && this.phaseElapsed > 0.15) {
      this.stressStats.recordCpu(cpuExecMs, dtMs);
    }
  }

  // Zero-allocation HUD overlay while benchmark runs
  drawBenchHud(hud) {
    hud.begin(this.renderer.width, this.renderer.height);
    hud.drawRect(24, 22, 470, 62, 0.03, 0.05, 0.09, 0.72);
    hud.drawRect(24, 22, 3, 62, 0.0, 0.90, 1.0, 0.95);
    if (this.phase === 1) {
      hud.drawText('BENCHMARK 1/2: 60S CANYON FLY-THROUGH', 38, 30, 24, 0.0, 0.90, 1.0, 0.95);
      hud.drawText('SEC:', 38, 62, 24, 0.9, 0.93, 0.96, 0.85);
      hud.drawUint(this.phaseElapsed | 0, 2, 86, 54, 24, 1.0, 1.0, 1.0, 0.95);
      hud.drawText('/ 60   FRAMES:', 190, 62, 24, 0.9, 0.93, 0.96, 0.85);
      hud.drawUint(this.flyStats.cpuCount, 5, 255, 54, 24, 1.0, 1.0, 1.0, 0.95);
    } else {
      hud.drawText('BENCHMARK 2/2: ROUND 10 STRESS (56 ENEMIES)', 38, 30, 24, 1.0, 0.60, 0.24, 0.95);
      hud.drawText('FRAMES:', 38, 62, 24, 0.9, 0.93, 0.96, 0.85);
      hud.drawUint(this.stressStats.cpuCount, 4, 118, 54, 24, 1.0, 1.0, 1.0, 0.95);
      hud.drawText('/ 3000', 280, 62, 24, 0.9, 0.93, 0.96, 0.85);
    }
  }

  // Run a 150-frame uncapped GPU queue-saturation probe (15 batches x 10 frames at native 1920x1080
  // with all 56 Round-10 enemies, Hunters, Dropship, Vehicles & Particles active) via onSubmittedWorkDone()
  // so true uncapped GPU execution time is measured even when browser privacy policy zeroes timestamp-query!
  async runUncappedGpuStressProbe(simTime) {
    const renderer = this.renderer;
    const prevTiming = renderer.enableGpuTiming;
    renderer.enableGpuTiming = false;

    const batchAvgs = [];
    // 1 warmup batch + 15 measured batches of 10 full 5-pass 1920x1080 frames
    for (let b = 0; b < 16; b++) {
      const cam = this.stepCamera(0.016);
      this.entityWorld.update(0.016, simTime + b * 0.016);
      await renderer.device.queue.onSubmittedWorkDone();
      const t0 = performance.now();
      for (let k = 0; k < 10; k++) {
        renderer.renderFrame(cam.x, cam.y, cam.z, cam.yawRad, cam.pitchRad, cam.fovDeg, simTime + b * 0.016 + k * 0.001, this.entityWorld, false);
      }
      await renderer.device.queue.onSubmittedWorkDone();
      const perFrameMs = (performance.now() - t0) / 10.0;
      if (b > 0) batchAvgs.push(perFrameMs);
    }

    renderer.enableGpuTiming = prevTiming;
    batchAvgs.sort((a, b) => a - b);
    const n = batchAvgs.length;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += batchAvgs[i];
    this.uncappedGpuProbe = {
      batches: n,
      framesPerBatch: 10,
      totalFrames: n * 10,
      avgMs: Number((sum / n).toFixed(4)),
      p50Ms: Number(batchAvgs[Math.floor(n * 0.50)].toFixed(4)),
      p99Ms: Number(batchAvgs[Math.min(n - 1, Math.floor(n * 0.99))].toFixed(4)),
      maxMs: Number(batchAvgs[n - 1].toFixed(4))
    };
  }

  buildFinalReport() {
    const hasValidGpuTs = this.renderer.hasTimestampQuery && this.renderer.gpuNonZeroSamples > 10 && this.stressStats.gpuCount > 10;
    const heapEndMB = (performance.memory && performance.memory.usedJSHeapSize)
      ? performance.memory.usedJSHeapSize / (1024 * 1024)
      : null;

    const flySummary = this.flyStats.summarize(hasValidGpuTs);
    const stressSummary = this.stressStats.summarize(hasValidGpuTs);

    let timingMethodStr = 'gpu-timestamp-query';
    if (!hasValidGpuTs) {
      timingMethodStr = this.renderer.hasTimestampQuery
        ? 'cpu-frame-timing-fallback (>=3000 frames; browser zeroed timestamp-query ticks for privacy) + onSubmittedWorkDone saturated GPU probe'
        : 'cpu-frame-timing-fallback (>=3000 frames; timestamp-query feature unavailable) + onSubmittedWorkDone saturated GPU probe';
    }

    return {
      milestone: 'M3',
      timestamp: new Date().toISOString(),
      resolution: { width: this.renderer.width, height: this.renderer.height },
      adapter: this.renderer.adapterDescription,
      timingMethod: timingMethodStr,
      visualTechniques: {
        antiAliasing: '16-phase Halton(2,3) Temporal Anti-Aliasing (TAA) with tone-compressed YCoCg 3x3 variance clipping, exact per-instance motion vectors, fwidth analytical procedural band-limiting, and CAS sharpening',
        shadows: '2-Cascade Directional Cascaded Shadow Maps (2048x2048x2 depth32float) with bounding-sphere texel-snapped stabilization, slope-scaled normal offset, and 12-tap Vogel-disk PCF + cascade cross-fade',
        skyAtmosphere: 'Early-Z dusk Rayleigh/Mie analytical sky (#1B1F3B zenith indigo to #D9622B western horizon, 12-deg sun disc + 2 stars), ray-cylinder Ring Megastructure (eastern horizon to zenith, 1:1 continents, ocean glint, cloud swirls, metallic rim), and knee-height wind-drifting dust haze',
        tonemapping: 'Dusk-calibrated ACES Filmic tonemapping with 1.5-LSB Interleaved Gradient Noise sRGB dithering (zero sky gradient banding)',
        bloom: '4-Mip HDR Dual-Filter Bloom with 13-tap Karis anti-firefly soft-knee downsample and 9-tap tent upsample',
        water: 'Depth-reconstructed murky teal Beers-law absorption (0.4m ankle-deep West Basin & -24.85m North Ravine trickle), fwidth-attenuated multi-octave organic normal ripples, shoreline foam, and Fresnel sky+Ring reflection'
      },
      gpuPassBudgetsMs: GPU_PASS_BUDGETS_MS,
      heapMB: heapEndMB !== null ? {
        start: Number(this.heapStartMB.toFixed(2)),
        end: Number(heapEndMB.toFixed(2)),
        delta: Number((heapEndMB - this.heapStartMB).toFixed(2))
      } : 'unavailable-in-browser',
      uncappedGpuStressProbe1080p: this.uncappedGpuProbe || null,
      flythrough60s: flySummary,
      stressRound10_56Enemies: stressSummary
    };
  }
}
