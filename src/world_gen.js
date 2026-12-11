// Procedural World & Collision Geometry Generator for Ashen Relay
// Exact coordinates & dimensions from Level Design Document Section 2, 5, 6.
// Coordinate system: +X = East, +Y = North, +Z = Up (meters from Relay center 0,0,0)

import { MAT, AMMO_CRATE_POS, DEG2RAD } from './constants.js';
import { createRng } from './math.js';

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
function lerp(a, b, t) { return a + (b - a) * t; }

// Deterministic 2D value noise for terrain micro-relief & cliff strata modulation
function hash2(ix, iy) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296.0;
}

function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3.0 - 2.0 * fx);
  const uy = fy * fy * (3.0 - 2.0 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

function fbm2(x, y) {
  let v = 0.0, amp = 0.5, freq = 1.0;
  for (let i = 0; i < 4; i++) {
    v += amp * (noise2(x * freq, y * freq) * 2.0 - 1.0);
    freq *= 2.03;
    amp *= 0.5;
  }
  return v;
}

// Analytical terrain heightfield (shared by terrain mesh, prop placement, and M2/M3 collision)
export function sampleTerrainHeight(x, y) {
  // Base desert sand dunes (flattened around built structures)
  const rCenter = Math.hypot(x, y);
  const flatPlatform = smoothstep(23.0, 31.0, rCenter);
  const flatSouth = 1.0 - (1.0 - smoothstep(17.0, 23.0, Math.abs(x))) *
                          (1.0 - smoothstep(-82.0, -86.0, -Math.abs(y + 52.0) - 52.0)) *
                          (y < -18.0 && y > -84.0 ? 1.0 : 0.0);

  let dune = (fbm2(x * 0.035, y * 0.035) * 0.38 + Math.sin(x * 0.14 + y * 0.05) * 0.09) * flatPlatform * flatSouth;
  let z = dune;

  // 1. North Ravine: 25m deep ravine under North Bridge (center Y = +55, spanning Y in [+26, +84])
  if (y > 24.0 && y < 96.0) {
    const southDrop = smoothstep(25.5, 42.0, y);
    const northRise = smoothstep(69.0, 84.5, y);
    // Ravine floor at -25.0m; north bank rises to +3.25m bridge abutment shelf!
    const ravineProfile = -25.0 * southDrop * (1.0 - northRise) + 3.25 * northRise;
    // Narrow central stream bed trickle at Y ~ 55 + meander
    const streamY = 55.0 + Math.sin(x * 0.08) * 3.2;
    const streamDip = -0.32 * (1.0 - smoothstep(0.6, 2.8, Math.abs(y - streamY))) * southDrop * (1.0 - northRise);
    // Craggy ravine wall noise
    const wallRough = fbm2(x * 0.11, y * 0.11) * 1.4 * southDrop * (1.0 - northRise) *
                      smoothstep(2.5, 9.0, Math.abs(y - 55.0));
    z = lerp(z, ravineProfile + streamDip + wallRough, smoothstep(24.5, 27.5, y));
  }

  // 2. West Flooded Basin: centered around (-52, 0), ~45m wide, ankle-deep water (floor Z = -0.50m, water at -0.10m = 0.40m deep)
  {
    const bx = (x + 51.0) / 21.5;
    const by = y / 22.5;
    const bDist = Math.hypot(bx, by);
    if (bDist < 1.25) {
      const basinMask = 1.0 - smoothstep(0.72, 1.15, bDist);
      // Keep western staging pad shelf around (-58.5, -1) dry (Z = +0.18m)
      const padDist = Math.hypot((x + 59.0) / 8.0, (y + 1.0) / 8.5);
      const padDry = 1.0 - smoothstep(0.65, 1.05, padDist);
      const targetBasinZ = lerp(-0.52, 0.18, padDry);
      z = lerp(z, targetBasinZ, basinMask);
    }
  }

  // 3. East Sniper Ridge (+60, +5): 12m high rock shelf, 30m wide N-S (Y in [-10, +20]) x 10-12m deep E-W (X in [+56, +69])
  // Sheer cliff on North (Y = +20), packed-sand switchback ramp on South (Y in [-26, -10])
  {
    if (x > 45.0 && x < 95.0 && y > -30.0 && y < 26.0) {
      // Main mesa top mask
      const westEdge = smoothstep(52.5, 56.5, x);
      const eastBack = 1.0 - smoothstep(69.0, 76.0, x);
      const northSheer = 1.0 - smoothstep(19.6, 21.3, y); // Sheer north cliff!
      const southMesa = smoothstep(-11.5, -9.2, y);
      const mesaMask = westEdge * eastBack * northSheer * southMesa;

      // Switchback ramp on south side (Y in [-26, -9.5], X in [50, 68]):
      // Leg 1: climbs from (51, -10, Z=0) south-east to landing (61..67, -23..-18, Z=6m)
      // Leg 2: climbs from landing (63, -19, Z=6m) north up to ridge top (63, -9.5, Z=12m)
      let rampZ = 0.0;
      let rampMask = 0.0;
      if (y >= -26.0 && y <= -8.5 && x >= 49.5 && x <= 69.5) {
        // Leg 1 (west lane X in [51..59]): Y goes -9.5 -> -22 => Z goes 0 -> 6.0
        const leg1X = smoothstep(49.8, 52.0, x) * (1.0 - smoothstep(58.2, 60.2, x));
        const leg1Y = (1.0 - smoothstep(-9.0, -7.5, y)) * smoothstep(-24.5, -22.5, y);
        const t1 = clamp((-9.5 - y) / 11.5, 0.0, 1.0);

        // Turnaround landing at south end (X in [56..68], Y in [-25..-18]) => Z = 6.0m
        const landX = smoothstep(55.5, 58.0, x) * (1.0 - smoothstep(67.5, 69.5, x));
        const landY = smoothstep(-25.5, -23.5, y) * (1.0 - smoothstep(-18.0, -16.2, y));

        // Leg 2 (east lane X in [60..68]): Y goes -18.5 -> -9.5 => Z goes 6.0 -> 12.0
        const leg2X = smoothstep(59.2, 61.0, x) * (1.0 - smoothstep(67.5, 69.5, x));
        const leg2Y = smoothstep(-20.0, -18.2, y) * (1.0 - smoothstep(-8.8, -7.5, y));
        const t2 = clamp((y - (-18.5)) / 9.0, 0.0, 1.0);

        const h1 = t1 * 6.0;
        const hLand = 6.0;
        const h2 = 6.0 + t2 * 6.0;

        const w1 = leg1X * leg1Y;
        const wL = landX * landY;
        const w2 = leg2X * leg2Y;
        const wSum = Math.max(w1, wL, w2);
        if (wSum > 0.001) {
          rampZ = Math.max(w1 * h1, wL * hLand, w2 * h2) / Math.max(wSum, 1e-4) * wSum;
          // Blend cleanly where lanes meet landing
          if (w2 >= wL && w2 >= w1) rampZ = h2;
          else if (wL >= w1) rampZ = Math.max(hLand, w2 > 0.2 ? lerp(hLand, h2, w2) : hLand);
          else rampZ = h1;
          rampMask = wSum;
        }
      }

      const combinedZ = Math.max(12.0 * mesaMask, rampZ * rampMask);
      const ridgeInfluence = Math.max(mesaMask, rampMask);
      // Stepped sandstone cliff strata detail on slopes
      const strata = (ridgeInfluence > 0.02 && ridgeInfluence < 0.96)
        ? Math.sin(combinedZ * 2.2) * 0.18
        : 0.0;
      z = Math.max(z, combinedZ + strata);
    }
  }

  // 4. Canyon Perimeter Walls (~200m E-W x 170m N-S: X beyond +-84..104, Y beyond +-78..94)
  // Western canyon pass (X < -82, |Y| < 34) keeps the afternoon sun visible inside the canyon.
  {
    const eastRim = smoothstep(82.0, 106.0, x);
    const westRim = smoothstep(80.0, 102.0, -x);
    const northRim = smoothstep(87.0, 104.0, y);
    const southRim = smoothstep(82.0, 102.0, -y);

    // Western canyon rim: an uninterrupted cliff face with no cave opening.
    const westPassFactor = smoothstep(18.0, 44.0, Math.abs(y));
    const westHeight = lerp(11.5, 31.0, westPassFactor);

    const rimRaw = Math.max(
      eastRim * 30.0,
      westRim * westHeight,
      northRim * 27.0,
      southRim * 25.0
    );

    if (rimRaw > 0.05) {
      // Stepped Colorado-plateau sandstone terraces
      const n = fbm2(x * 0.045, y * 0.045) * 3.8;
      const h = Math.max(0.0, rimRaw + n);
      const terraced = h + Math.sin(h * 1.15) * 0.42;
      z = Math.max(z, terraced);
    }
  }

  return z;
}

export function buildWorldGeometry() {
  const vArr = [], idxArr = [];

  const addVert = (x, y, z, nx, ny, nz, u, v, matId, ao = 1.0) => {
    const id = (vArr.length / 10) | 0;
    vArr.push(x, y, z, nx, ny, nz, u, v, matId, ao);
    return id;
  };

  const addQuad = (p0, p1, p2, p3, u0, v0, u1, v1, matId, ao0 = 1.0, ao1 = ao0, ao2 = ao0, ao3 = ao0) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1.0;
    nx /= len; ny /= len; nz /= len;
    const i0 = addVert(p0[0], p0[1], p0[2], nx, ny, nz, u0, v0, matId, ao0);
    const i1 = addVert(p1[0], p1[1], p1[2], nx, ny, nz, u1, v0, matId, ao1);
    const i2 = addVert(p2[0], p2[1], p2[2], nx, ny, nz, u1, v1, matId, ao2);
    const i3 = addVert(p3[0], p3[1], p3[2], nx, ny, nz, u0, v1, matId, ao3);
    idxArr.push(i0, i1, i2, i0, i2, i3);
  };

  const addTri = (p0, p1, p2, uv0, uv1, uv2, matId, ao = 1.0) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1.0;
    nx /= len; ny /= len; nz /= len;
    idxArr.push(
      addVert(p0[0], p0[1], p0[2], nx, ny, nz, uv0[0], uv0[1], matId, ao),
      addVert(p1[0], p1[1], p1[2], nx, ny, nz, uv1[0], uv1[1], matId, ao),
      addVert(p2[0], p2[1], p2[2], nx, ny, nz, uv2[0], uv2[1], matId, ao)
    );
  };

  const addOrientedBox = (cx, cy, cz, hx, hy, hz, yawRad, matId, aoBottom = 0.65, aoTop = 1.0, pitchRad = 0, rollRad = 0, omitBottom = false) => {
    const cyaw = Math.cos(yawRad), syaw = Math.sin(yawRad);
    const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
    const cr = Math.cos(rollRad), sr = Math.sin(rollRad);
    const xform = (lx, ly, lz) => {
      const y1 = ly * cr - lz * sr, z1 = ly * sr + lz * cr;
      const x2 = lx * cp + z1 * sp, z2 = -lx * sp + z1 * cp;
      return [cx + x2 * cyaw - y1 * syaw, cy + x2 * syaw + y1 * cyaw, cz + z2];
    };
    const p000 = xform(-hx, -hy, -hz), p100 = xform(hx, -hy, -hz), p110 = xform(hx, hy, -hz), p010 = xform(-hx, hy, -hz);
    const p001 = xform(-hx, -hy,  hz), p101 = xform(hx, -hy,  hz), p111 = xform(hx, hy,  hz), p011 = xform(-hx, hy,  hz);
    addQuad(p001, p101, p111, p011, 0, 0, hx * 2, hy * 2, matId, aoTop);
    if (!omitBottom) addQuad(p010, p110, p100, p000, 0, 0, hx * 2, hy * 2, matId, aoBottom);
    addQuad(p000, p100, p101, p001, 0, 0, hx * 2, hz * 2, matId, aoBottom, aoBottom, aoTop, aoTop);
    addQuad(p110, p010, p011, p111, 0, 0, hx * 2, hz * 2, matId, aoBottom, aoBottom, aoTop, aoTop);
    addQuad(p100, p110, p111, p101, 0, 0, hy * 2, hz * 2, matId, aoBottom, aoBottom, aoTop, aoTop);
    addQuad(p010, p000, p001, p011, 0, 0, hy * 2, hz * 2, matId, aoBottom, aoBottom, aoTop, aoTop);
  };

  const addFrustum4 = (cx, cy, z0, z1, hx0, hy0, hx1, hy1, yawRad, matSide, matTop, ao0 = 0.75, ao1 = 1.0) => {
    const c = Math.cos(yawRad), s = Math.sin(yawRad);
    const xf = (lx, ly, z) => [cx + lx * c - ly * s, cy + lx * s + ly * c, z];
    const b0 = xf(-hx0, -hy0, z0), b1 = xf(hx0, -hy0, z0), b2 = xf(hx0, hy0, z0), b3 = xf(-hx0, hy0, z0);
    const t0 = xf(-hx1, -hy1, z1), t1 = xf(hx1, -hy1, z1), t2 = xf(hx1, hy1, z1), t3 = xf(-hx1, hy1, z1);
    addQuad(b0, b1, t1, t0, 0, 0, 1, 1, matSide, ao0, ao0, ao1, ao1);
    addQuad(b1, b2, t2, t1, 0, 0, 1, 1, matSide, ao0, ao0, ao1, ao1);
    addQuad(b2, b3, t3, t2, 0, 0, 1, 1, matSide, ao0, ao0, ao1, ao1);
    addQuad(b3, b0, t0, t3, 0, 0, 1, 1, matSide, ao0, ao0, ao1, ao1);
    if (hx1 > 0.001 && hy1 > 0.001) addQuad(t0, t1, t2, t3, 0, 0, 1, 1, matTop, ao1);
  };

  const addBoulder = (cx, cy, cz, rx, ry, rz, seedVal, matId) => {
    const rng = createRng(seedVal);
    const rings = 5, segs = 8, pts = [], ox = rng() * 10, oy = rng() * 10;
    for (let r = 0; r <= rings; r++) {
      const phi = (r / rings) * Math.PI, sp = Math.sin(phi), cp = Math.cos(phi), row = [];
      for (let s = 0; s < segs; s++) {
        const theta = (s / segs) * Math.PI * 2, ct = Math.cos(theta), st = Math.sin(theta);
        const lump = 0.78 + 0.34 * noise2(ox + ct * 1.7 + cp, oy + st * 1.7 - cp);
        const zFactor = cp < -0.25 ? cp * 0.55 : cp;
        row.push([cx + ct * sp * rx * lump, cy + st * sp * ry * lump, cz + (zFactor * 0.7 + 0.45) * rz * lump]);
      }
      pts.push(row);
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const sn = (s + 1) % segs;
        const p0 = pts[r][s], p1 = pts[r + 1][s], p2 = pts[r + 1][sn], p3 = pts[r][sn];
        const ao = lerp(1.0, 0.55, r / rings);
        if (r === 0) addTri(p0, p1, p2, [0, 0], [0, 1], [1, 1], matId, ao);
        else if (r === rings - 1) addTri(p0, p1, p3, [0, 0], [0, 1], [1, 0], matId, ao);
        else addQuad(p0, p1, p2, p3, 0, 0, 1, 1, matId, ao);
      }
    }
  };
  const mb = { v: vArr, idx: idxArr };

  // =========================================================================
  // 0. CANYON TERRAIN MESH (176 x 164 adaptive grid over [-118..118] x [-106..106])
  // =========================================================================
  const NX = 176, NY = 164;
  const X_MIN = -118.0, X_MAX = 118.0;
  const Y_MIN = -106.0, Y_MAX = 106.0;
  const gridH = new Float32Array((NX + 1) * (NY + 1));
  const gridIdx = new Int32Array((NX + 1) * (NY + 1));

  for (let iy = 0; iy <= NY; iy++) {
    const y = lerp(Y_MIN, Y_MAX, iy / NY);
    for (let ix = 0; ix <= NX; ix++) {
      const x = lerp(X_MIN, X_MAX, ix / NX);
      gridH[iy * (NX + 1) + ix] = sampleTerrainHeight(x, y);
    }
  }

  const dxStep = (X_MAX - X_MIN) / NX;
  const dyStep = (Y_MAX - Y_MIN) / NY;

  for (let iy = 0; iy <= NY; iy++) {
    const y = lerp(Y_MIN, Y_MAX, iy / NY);
    for (let ix = 0; ix <= NX; ix++) {
      const x = lerp(X_MIN, X_MAX, ix / NX);
      const hC = gridH[iy * (NX + 1) + ix];
      const hL = gridH[iy * (NX + 1) + Math.max(0, ix - 1)];
      const hR = gridH[iy * (NX + 1) + Math.min(NX, ix + 1)];
      const hD = gridH[Math.max(0, iy - 1) * (NX + 1) + ix];
      const hU = gridH[Math.min(NY, iy + 1) * (NX + 1) + ix];

      let nx = -(hR - hL) / (2.0 * dxStep);
      let ny = -(hU - hD) / (2.0 * dyStep);
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;

      // Classify rock strata vs packed sand floor by slope and elevation
      const isRock = (nz < 0.80 || hC > 2.2 || (hC < -2.5 && nz < 0.88));
      const matId = isRock ? MAT.SANDSTONE : MAT.SAND;

      // Subtle ambient occlusion in deep ravine & basin floor
      let ao = 1.0;
      if (hC < -1.0) ao = lerp(1.0, 0.52, clamp(-hC / 25.0, 0.0, 1.0));
      gridIdx[iy * (NX + 1) + ix] = addVert(x, y, hC, nx, ny, nz, x * 0.12, y * 0.12, matId, ao);
    }
  }

  for (let iy = 0; iy < NY; iy++) {
    for (let ix = 0; ix < NX; ix++) {
      const i00 = gridIdx[iy * (NX + 1) + ix];
      const i10 = gridIdx[iy * (NX + 1) + ix + 1];
      const i01 = gridIdx[(iy + 1) * (NX + 1) + ix];
      const i11 = gridIdx[(iy + 1) * (NX + 1) + ix + 1];
      mb.idx.push(i00, i10, i11, i00, i11, i01);
    }
  }

  // =========================================================================
  // A. THE RELAY PLATFORM (center 0, 0) — 40m circular deck (r = 20m), Z = +3.0m
  // =========================================================================
  {
    const SEGS = 64;
    const R_INNER = 19.65;
    const R_OUTER = 20.0;
    const R_BASE = 21.35;
    const Z_TOP = 3.0;
    const Z_LIP = 2.72;
    const Z_BASE = -0.35;

    const cTop = addVert(0, 0, Z_TOP, 0, 0, 1, 0, 0, MAT.RELAY_DECK, 1.0);
    const ringInner = [];
    for (let s = 0; s <= SEGS; s++) {
      const a = (s / SEGS) * Math.PI * 2;
      const x = Math.cos(a) * R_INNER;
      const y = Math.sin(a) * R_INNER;
      ringInner.push(addVert(x, y, Z_TOP, 0, 0, 1, x, y, MAT.RELAY_DECK, 1.0));
    }
    for (let s = 0; s < SEGS; s++) {
      mb.idx.push(cTop, ringInner[s], ringInner[s + 1]);
    }

    // Beveled metallic outer rim & sloped Forerunner base skirt
    for (let s = 0; s < SEGS; s++) {
      const a0 = (s / SEGS) * Math.PI * 2;
      const a1 = ((s + 1) / SEGS) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);

      // Top metallic trim ring (19.65 -> 20.0m)
      addQuad(
        [c0 * R_INNER, s0 * R_INNER, Z_TOP],
        [c0 * R_OUTER, s0 * R_OUTER, Z_TOP],
        [c1 * R_OUTER, s1 * R_OUTER, Z_TOP],
        [c1 * R_INNER, s1 * R_INNER, Z_TOP],
        0, 0, 0.35, 1.2, MAT.RELAY_TRIM, 0.96
      );
      // Upper chamfer
      addQuad(
        [c0 * R_OUTER, s0 * R_OUTER, Z_LIP],
        [c1 * R_OUTER, s1 * R_OUTER, Z_LIP],
        [c1 * R_OUTER, s1 * R_OUTER, Z_TOP],
        [c0 * R_OUTER, s0 * R_OUTER, Z_TOP],
        s, 0.85, s + 1, 1.0, MAT.RELAY_TRIM, 0.9
      );
      // Tapered armored skirt down to desert sand
      addQuad(
        [c0 * R_BASE, s0 * R_BASE, Z_BASE],
        [c1 * R_BASE, s1 * R_BASE, Z_BASE],
        [c1 * R_OUTER, s1 * R_OUTER, Z_LIP],
        [c0 * R_OUTER, s0 * R_OUTER, Z_LIP],
        s * 0.5, 0.0, (s + 1) * 0.5, 1.0, MAT.RELAY_TRIM, 0.55, 0.55, 0.92, 0.92
      );
    }

    // Four 6m-wide Cardinal Ramps (East, West, South from Z=0 to Z=3.0; North bridging to Z=3.25m bridge)
    const addRamp = (dirX, dirY, rStart, zStart, rEnd, zEnd) => {
      const px = -dirY, py = dirX; // perpendicular half-width axis
      const hw = 3.0;              // 6.0m wide
      const cw = 0.38;             // sleek side curb cheek

      const pS_L = [dirX * rStart - px * hw, dirY * rStart - py * hw, zStart];
      const pS_R = [dirX * rStart + px * hw, dirY * rStart + py * hw, zStart];
      const pE_R = [dirX * rEnd   + px * hw, dirY * rEnd   + py * hw, zEnd];
      const pE_L = [dirX * rEnd   - px * hw, dirY * rEnd   - py * hw, zEnd];
      addQuad(pS_L, pS_R, pE_R, pE_L, 0, 0, 6.0, Math.abs(rEnd - rStart), MAT.RELAY_DECK, 0.9, 0.9, 1.0, 1.0);

      // Left and Right sloped ramp cheek-walls down to Z = -1.5 (or ravine edge)
      for (const side of [-1, 1]) {
        const inOff = side * hw;
        const outOff = side * (hw + cw);
        const topS_in  = [dirX * rStart + px * inOff,  dirY * rStart + py * inOff,  zStart + 0.16];
        const topS_out = [dirX * rStart + px * outOff, dirY * rStart + py * outOff, zStart + 0.16];
        const topE_in  = [dirX * rEnd   + px * inOff,  dirY * rEnd   + py * inOff,  zEnd + 0.16];
        const topE_out = [dirX * rEnd   + px * outOff, dirY * rEnd   + py * outOff, zEnd + 0.16];
        const botS_out = [dirX * rStart + px * outOff, dirY * rStart + py * outOff, Math.min(zStart, zEnd) - 1.2];
        const botE_out = [dirX * rEnd   + px * outOff, dirY * rEnd   + py * outOff, Math.min(zStart, zEnd) - 1.2];

        if (side === 1) {
          addQuad(topS_in, topS_out, topE_out, topE_in, 0, 0, 0.4, 7.5, MAT.RELAY_TRIM, 0.95);
          addQuad(botS_out, topS_out, topE_out, botE_out, 0, 0, 1, 1, MAT.RELAY_TRIM, 0.6, 0.95, 0.95, 0.6);
        } else {
          addQuad(topS_out, topS_in, topE_in, topE_out, 0, 0, 0.4, 7.5, MAT.RELAY_TRIM, 0.95);
          addQuad(topS_out, botS_out, botE_out, topE_out, 0, 0, 1, 1, MAT.RELAY_TRIM, 0.95, 0.6, 0.6, 0.95);
        }
      }
    };

    addRamp( 1,  0, 27.6, -0.05, 19.4, 3.0); // East Ramp
    addRamp(-1,  0, 27.6, -0.05, 19.4, 3.0); // West Ramp
    addRamp( 0, -1, 27.6,  0.02, 19.4, 3.0); // South Ramp (meets asphalt road)
    addRamp( 0,  1, 25.4,  3.25, 19.4, 3.0); // North Ramp (connects cleanly to North Bridge)

    // Center 9m Obelisk (Z = 3.0 -> 12.0m): four-sided tapered pylon in matte graphite w/ vertical cyan line down each face
    addFrustum4(0, 0, 3.0, 3.45, 1.85, 1.85, 1.45, 1.45, Math.PI * 0.25, MAT.RELAY_TRIM, MAT.RELAY_TRIM, 0.65, 0.9);
    addFrustum4(0, 0, 3.45, 11.15, 1.15, 1.15, 0.52, 0.52, 0.0, MAT.OBELISK, MAT.OBELISK, 0.78, 1.0);
    // Pyramidion apex (11.15 -> 12.0m, exact 9.0m above Z=3.0m deck!)
    addFrustum4(0, 0, 11.15, 12.0, 0.52, 0.52, 0.02, 0.02, 0.0, MAT.OBELISK, MAT.OBELISK, 0.95, 1.0);

    // Eight waist-high (1.1m) half-wall barriers in pairs near each ramp base on the platform
    const rampAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
    for (let i = 0; i < 4; i++) {
      const a = rampAngles[i];
      const ca = Math.cos(a), sa = Math.sin(a);
      const px = -sa, py = ca;
      for (const side of [-1, 1]) {
        const bx = ca * 17.6 + px * (side * 4.9);
        const by = sa * 17.6 + py * (side * 4.9);
        const yaw = a + side * 0.24;
        // Main 1.1m tall angled ballistic cover wall
        addOrientedBox(bx, by, 3.0 + 0.55, 0.24, 1.25, 0.55, yaw, MAT.RELAY_TRIM, 0.7, 1.0, 0, 0, true);
        // Heavy base plinth
        addOrientedBox(bx, by, 3.0 + 0.12, 0.34, 1.35, 0.12, yaw, MAT.OBELISK, 0.55, 0.85, 0, 0, true);
      }
    }
  }

  // =========================================================================
  // B. NORTH BRIDGE (0, +55) — 60m long (Y=+25..+85) x 8m wide, spanning 25m deep ravine
  // =========================================================================
  {
    const Y0 = 25.0, Y1 = 85.0;
    const Z_DECK = 3.25;
    const SEG_COUNT = 15;
    const segLen = (Y1 - Y0) / SEG_COUNT;

    for (let i = 0; i < SEG_COUNT; i++) {
      const ya = Y0 + i * segLen;
      const yb = ya + segLen;
      const ym = 0.5 * (ya + yb);
      const hh = segLen * 0.5;

      // Cracked pale stone outer deck lanes (X in [-4.0, -0.85] and [+0.85, +4.0])
      addOrientedBox(-2.425, ym, Z_DECK - 0.32, 1.575, hh, 0.32, 0, MAT.BRIDGE_STONE, 0.55, 1.0);
      addOrientedBox( 2.425, ym, Z_DECK - 0.32, 1.575, hh, 0.32, 0, MAT.BRIDGE_STONE, 0.55, 1.0);
      // Metal center strip (X in [-0.85, +0.85])
      addOrientedBox(0.0, ym, Z_DECK - 0.30, 0.85, hh, 0.31, 0, MAT.BRIDGE_METAL, 0.55, 0.98);

      // Broken low stone edge curbs (intermittent weathered blocks so bridge looks ancient/battle-worn)
      if ((i % 3) !== 1) {
        addOrientedBox(-3.82, ym, Z_DECK + 0.16, 0.22, hh * 0.82, 0.16, 0, MAT.BRIDGE_STONE, 0.75, 1.0, 0, 0, true);
      }
      if ((i % 3) !== 2) {
        addOrientedBox( 3.82, ym, Z_DECK + 0.16, 0.22, hh * 0.82, 0.16, 0, MAT.BRIDGE_STONE, 0.75, 1.0, 0, 0, true);
      }

      // Twin Parabolic Stone-and-Metal Under-Arches spanning the 25m ravine
      const u0 = (ya - 55.0) / 28.0;
      const u1 = (yb - 55.0) / 28.0;
      if (Math.abs(u0) <= 1.05 && Math.abs(u1) <= 1.05) {
        const za = 2.1 - 21.5 * (u0 * u0);
        const zb = 2.1 - 21.5 * (u1 * u1);
        const zm = 0.5 * (za + zb);
        const dy = yb - ya, dz = zb - za;
        const archLen = Math.hypot(dy, dz);
        const pitch = Math.atan2(dz, dy); // tilt along Y

        for (const sx of [-3.1, 3.1]) {
          // Sloped arch rib segment
          const cP = Math.cos(pitch), sP = Math.sin(pitch);
          const p0 = [sx - 0.45, ya, za - 0.65 * cP];
          const p1 = [sx + 0.45, ya, za - 0.65 * cP];
          const p2 = [sx + 0.45, yb, zb - 0.65 * cP];
          const p3 = [sx - 0.45, yb, zb - 0.65 * cP];
          const t0 = [sx - 0.45, ya, za + 0.65 * cP];
          const t1 = [sx + 0.45, ya, za + 0.65 * cP];
          const t2 = [sx + 0.45, yb, zb + 0.65 * cP];
          const t3 = [sx - 0.45, yb, zb + 0.65 * cP];
          addQuad(t0, t1, t2, t3, 0, 0, 0.9, archLen, MAT.BRIDGE_METAL, 0.8);
          addQuad(p3, p2, p1, p0, 0, 0, 0.9, archLen, MAT.BRIDGE_METAL, 0.45);
          addQuad(p1, p2, t2, t1, 0, 0, archLen, 1.3, MAT.BRIDGE_STONE, 0.72);
          addQuad(p3, t3, t0, p0, 0, 0, archLen, 1.3, MAT.BRIDGE_STONE, 0.72);

          // Vertical spandrel columns connecting arch rib to bridge deck underside
          const colTop = Z_DECK - 0.62;
          if (colTop - zm > 0.8 && (i % 2 === 0)) {
            const colH = (colTop - zm) * 0.5;
            addOrientedBox(sx, ym, zm + colH, 0.32, 0.34, colH, 0, MAT.BRIDGE_METAL, 0.55, 0.8);
          }
        }
        // Lateral cross-brace between twin arch ribs
        if (i % 3 === 1) {
          addOrientedBox(0.0, ym, zm, 2.7, 0.28, 0.28, 0, MAT.BRIDGE_METAL, 0.5, 0.75);
        }
      }
    }

    // South and North Stone Abutment Piers
    addOrientedBox(-3.2, 25.6, -3.5, 0.95, 1.2, 6.6, 0, MAT.BRIDGE_STONE, 0.5, 0.9);
    addOrientedBox( 3.2, 25.6, -3.5, 0.95, 1.2, 6.6, 0, MAT.BRIDGE_STONE, 0.5, 0.9);
    addOrientedBox( 0.0, 86.5, 1.2,  5.2,  2.2, 2.05, 0, MAT.BRIDGE_STONE, 0.6, 0.98);

    // Collapsed Archway at North End (Y = +84.5): towering broken masonry/metal pillars + fractured arch ribs
    addFrustum4(-3.65, 84.5, Z_DECK, Z_DECK + 6.4, 0.92, 0.95, 0.72, 0.78, 0, MAT.BRIDGE_STONE, MAT.BRIDGE_STONE, 0.65, 1.0);
    addOrientedBox(-3.65, 84.5, Z_DECK + 3.2, 0.96, 0.98, 0.22, 0, MAT.BRIDGE_METAL, 0.7, 0.95);
    addOrientedBox(-2.25, 84.5, Z_DECK + 6.45, 1.65, 0.68, 0.55, 0, MAT.BRIDGE_STONE, 0.75, 1.0, 0, -0.26);
    addOrientedBox(-1.10, 84.5, Z_DECK + 6.75, 0.95, 0.52, 0.38, 0, MAT.BRIDGE_METAL, 0.75, 1.0, 0, -0.44);
    // Shattered east pillar stump (4.2m) + fallen masonry lintel blocks on north apron
    addFrustum4( 3.65, 84.5, Z_DECK, Z_DECK + 4.1, 0.92, 0.95, 0.76, 0.82, 0, MAT.BRIDGE_STONE, MAT.BRIDGE_STONE, 0.65, 0.98);
    addOrientedBox( 2.95, 84.5, Z_DECK + 4.15, 0.85, 0.62, 0.42, 0, MAT.BRIDGE_STONE, 0.7, 0.98, 0, 0.32);
    addOrientedBox( 1.55, 83.4, Z_DECK + 0.48, 1.15, 0.58, 0.48, 0.42, MAT.BRIDGE_STONE, 0.6, 0.96, 0.12, -0.2);

    // Four Waist-High Rubble Piles (1.2m tall) placed unevenly along the bridge
    const rubbleSpots = [
      [-1.85, 35.5, 0.25],
      [ 1.75, 47.0, -0.35],
      [-1.55, 60.5, 0.52],
      [ 1.65, 73.0, -0.22]
    ];
    for (let r = 0; r < rubbleSpots.length; r++) {
      const [rx, ry, ryaw] = rubbleSpots[r];
      addBoulder(rx, ry, Z_DECK - 0.15, 1.35, 0.95, 1.18, 9100 + r * 37, MAT.BRIDGE_STONE);
      addOrientedBox(rx + 0.35, ry - 0.2, Z_DECK + 0.48, 0.85, 0.38, 0.48, ryaw, MAT.BRIDGE_STONE, 0.6, 0.98, 0.18, -0.14);
      addOrientedBox(rx - 0.4,  ry + 0.25, Z_DECK + 0.72, 0.95, 0.08, 0.08, ryaw + 0.7, MAT.BRIDGE_METAL, 0.7, 0.95, -0.25, 0.1);
    }
  }

  // =========================================================================
  // C. WEST BASIN (-55, 0) — Crashed 22m Cargo Hauler, 6 Containers, Purple Staging Pad
  // =========================================================================
  {
    // 1. Purple Concord Staging Pad on dry western edge (-58.5, -1.0), 12m wide hexagonal slab
    // Houses Ghost #1 (-58, +4) and Ghost #2 (-58, -6)
    const PAD_X = -58.5, PAD_Y = -1.0, PAD_Z = 0.36;
    const PAD_R = 6.8;
    const cPad = addVert(PAD_X, PAD_Y, PAD_Z, 0, 0, 1, 0, 0, MAT.CONCORD_VIOLET, 1.0);
    const padTop = [], padBot = [];
    for (let s = 0; s <= 6; s++) {
      const a = (s / 6) * Math.PI * 2 + Math.PI / 6;
      const vx = Math.cos(a), vy = Math.sin(a);
      padTop.push([PAD_X + vx * PAD_R, PAD_Y + vy * PAD_R, PAD_Z]);
      padBot.push([PAD_X + vx * (PAD_R + 0.65), PAD_Y + vy * (PAD_R + 0.65), -0.45]);
    }
    for (let s = 0; s < 6; s++) {
      const i0 = addVert(padTop[s][0], padTop[s][1], PAD_Z, 0, 0, 1, padTop[s][0] - PAD_X, padTop[s][1] - PAD_Y, MAT.CONCORD_VIOLET, 1.0);
      const i1 = addVert(padTop[s + 1][0], padTop[s + 1][1], PAD_Z, 0, 0, 1, padTop[s + 1][0] - PAD_X, padTop[s + 1][1] - PAD_Y, MAT.CONCORD_VIOLET, 1.0);
      mb.idx.push(cPad, i0, i1);
      addQuad(padBot[s], padBot[s + 1], padTop[s + 1], padTop[s], 0, 0, 6.8, 0.9, MAT.CONCORD_VIOLET, 0.55, 0.55, 0.95, 0.95);
    }

    // 2. Crashed 22m Terran Cargo Hauler broken in two halves (olive green upper, scorched black belly, torn ribs)
    // Fore Hull Section (~11.5m long) at (-45.0, +4.2)
    const buildHaulerHalf = (cx, cy, cz, lenH, yaw, roll, isFore) => {
      // Scorched black lower hull belly submerged in ankle-deep water
      addOrientedBox(cx, cy, cz + 0.75, lenH, 2.45, 0.85, yaw, MAT.SCORCHED_METAL, 0.35, 0.78, 0.04, roll);
      // Olive-green upper armored cargo deck & angled side sponsons
      addOrientedBox(cx, cy, cz + 2.15, lenH * 0.96, 2.25, 0.95, yaw, MAT.TERRAN_OLIVE, 0.65, 1.0, 0.04, roll);
      addOrientedBox(cx, cy, cz + 3.25, lenH * 0.82, 1.55, 0.35, yaw, MAT.TERRAN_OLIVE, 0.8, 1.0, 0.04, roll);
      if (isFore) {
        // Angled forward cockpit nose cone facing ESE
        const c = Math.cos(yaw), s = Math.sin(yaw);
        addOrientedBox(cx + c * (lenH + 1.3), cy + s * (lenH + 1.3), cz + 1.55, 1.5, 1.65, 0.95, yaw, MAT.TERRAN_OLIVE, 0.55, 0.98, 0.22, roll);
        addOrientedBox(cx + c * (lenH + 1.1), cy + s * (lenH + 1.1), cz + 2.35, 1.1, 1.25, 0.38, yaw, MAT.SCORCHED_METAL, 0.7, 0.95, 0.32, roll);
      } else {
        // Twin heavy thruster nacelles on aft section
        const c = Math.cos(yaw), s = Math.sin(yaw);
        for (const side of [-1.65, 1.65]) {
          const nx = cx - c * (lenH - 0.6) - s * side;
          const ny = cy - s * (lenH - 0.6) + c * side;
          addOrientedBox(nx, ny, cz + 1.9, 2.1, 0.78, 0.82, yaw, MAT.SCORCHED_METAL, 0.5, 0.92, -0.05, roll);
        }
      }
    };

    buildHaulerHalf(-44.8, 4.0, -0.45, 5.4, -0.32, 0.18, true);   // Fore 11m section
    buildHaulerHalf(-56.2, 11.2, -0.45, 5.1, -0.62, -0.14, false); // Aft 10.5m section

    // Torn structural hull ribs arching out of the central fracture breach (-50.4, +7.6)
    for (let r = 0; r < 6; r++) {
      const t = (r / 5) - 0.5;
      const rx = -50.4 + t * 2.8;
      const ry = 7.6 - t * 1.9;
      const side = (r % 2 === 0) ? 1 : -1;
      addOrientedBox(rx + side * 0.9, ry + side * 0.7, 1.35, 0.14, 0.18, 1.75, -0.45 + t * 0.3, MAT.SCORCHED_METAL, 0.4, 0.9, 0.15 * side, -0.38 * side);
    }

    // 3. Six Shipping Containers (6.0m x 2.4m x 2.5m; rust red, faded white, olive; stacked 1-2 high around basin)
    const containers = [
      { x: -42.5, y: -16.2, z: -0.38, yaw: 18 * DEG2RAD,  mat: MAT.CONTAINER_OLIVE },
      { x: -42.4, y: -16.1, z:  2.12, yaw: 24 * DEG2RAD,  mat: MAT.CONTAINER_WHITE }, // stacked 2nd tier!
      { x: -51.5, y: -17.5, z: -0.35, yaw: -22 * DEG2RAD, mat: MAT.CONTAINER_RUST  },
      { x: -39.5, y: 15.8,  z: -0.38, yaw: 34 * DEG2RAD,  mat: MAT.CONTAINER_RUST  },
      { x: -64.5, y: 14.0,  z: -0.18, yaw: -14 * DEG2RAD, mat: MAT.CONTAINER_OLIVE },
      { x: -37.2, y: -3.2,  z: -0.44, yaw: 76 * DEG2RAD,  mat: MAT.CONTAINER_WHITE }
    ];
    for (const c of containers) {
      addOrientedBox(c.x, c.y, c.z + 1.25, 3.0, 1.2, 1.25, c.yaw, c.mat, 0.55, 1.0);
    }

  }

  // =========================================================================
  // D. EAST SNIPER RIDGE (+60, +5) — 12m shelf, three 1.5m basalt boulders, bent 40-deg violet spire
  // =========================================================================
  {
    // Three 1.5m-tall black basalt boulders along the western sniper lip (Z = 12.0m)
    addBoulder(57.2, -4.2, 11.85, 1.35, 1.15, 1.55, 701, MAT.BASALT);
    addBoulder(56.9,  4.8, 11.85, 1.45, 1.25, 1.52, 702, MAT.BASALT);
    addBoulder(57.3, 13.2, 11.85, 1.30, 1.18, 1.50, 703, MAT.BASALT);

    // Collapsed Concord Antenna Spire on northern end (+61.5, +17.2, Z = 12.0m) — violet metal bent at 40 deg!
    const sx = 61.5, sy = 17.2, sz = 12.0;
    const tilt = 40.0 * DEG2RAD;
    // Hexagonal alien base socket
    addFrustum4(sx, sy, sz - 0.2, sz + 1.1, 1.25, 1.25, 0.72, 0.72, 0.4, MAT.CONCORD_VIOLET, MAT.CONCORD_VIOLET, 0.65, 0.95);
    // Bent 40-degree main 7.8m spire shaft + 3 sleek tuning fins
    const dx = -Math.sin(tilt) * 3.6;
    const dz =  Math.cos(tilt) * 3.6;
    addOrientedBox(sx + dx, sy + 0.4, sz + 0.9 + dz, 0.28, 0.28, 3.9, 0.12, MAT.CONCORD_VIOLET, 0.75, 1.0, -tilt, 0);
    for (let f = 0; f < 3; f++) {
      const fyaw = f * (Math.PI * 2 / 3);
      addOrientedBox(
        sx + dx * 0.65 + Math.cos(fyaw) * 0.42,
        sy + 0.4 + Math.sin(fyaw) * 0.42,
        sz + 0.9 + dz * 0.65,
        0.10, 0.45, 2.2, fyaw, MAT.CONCORD_VIOLET, 0.75, 1.0, -tilt * 0.85, 0
      );
    }
  }

  // =========================================================================
  // E. SOUTH BUNKER, COURTYARD, GARAGE & CRACKED ASPHALT ROAD (0, -55)
  // =========================================================================
  {
    // 1. Courtyard Concrete Pad (30m x 20m: X in [-15, +15], Y in [-65, -45])
    addOrientedBox(0.0, -55.0, -0.10, 15.0, 10.0, 0.13, 0, MAT.CONCRETE, 0.8, 0.98);

    // Low Concrete Jersey Barriers (1.0m tall) bordering courtyard perimeter (with north road opening X in [-4.2, +4.2])
    const addJersey = (cx, cy, yaw, halfLen) => {
      addFrustum4(
        cx, cy, 0.0, 0.42,
        yaw === 0 ? halfLen : 0.36, yaw === 0 ? 0.36 : halfLen,
        yaw === 0 ? halfLen : 0.22, yaw === 0 ? 0.22 : halfLen,
        0, MAT.CONCRETE, MAT.CONCRETE, 0.65, 0.92
      );
      addFrustum4(
        cx, cy, 0.42, 1.02,
        yaw === 0 ? halfLen : 0.22, yaw === 0 ? 0.22 : halfLen,
        yaw === 0 ? halfLen : 0.13, yaw === 0 ? 0.13 : halfLen,
        0, MAT.CONCRETE, MAT.CONCRETE, 0.90, 1.0
      );
    };
    // North courtyard border
    addJersey(-11.8, -45.2, 0, 2.8);
    addJersey( -6.8, -45.2, 0, 1.9);
    addJersey(  6.8, -45.2, 0, 1.9);
    addJersey( 11.8, -45.2, 0, 2.8);
    // West courtyard border
    addJersey(-14.8, -49.5, 1, 3.6);
    addJersey(-14.8, -59.5, 1, 3.8);

    // 2. Terran Concrete Bunker (28m x 14m: X in [-14, +14], Y in [-79, -65], 2 floors, roof Z = 6.0m)
    const BY0 = -79.0, BY1 = -65.0, BYM = -72.0;
    // Floor slab, 2nd floor slab (Z=3.0m, leaving interior stairwell cutout on west side), and 6.0m roof slab
    addOrientedBox(0.0, BYM, -0.08, 14.0, 7.0, 0.12, 0, MAT.CONCRETE, 0.7, 0.88);
    addOrientedBox(2.2, BYM, 2.95, 11.8, 6.8, 0.16, 0, MAT.CONCRETE, 0.48, 0.90); // 2nd floor slab
    addOrientedBox(0.0, -68.5, 5.92, 14.2, 3.6, 0.18, 0, MAT.CONCRETE, 0.55, 1.0); // North half of 6m roof
    addOrientedBox(2.4, -75.5, 5.92, 11.8, 3.5, 0.18, 0, MAT.CONCRETE, 0.55, 1.0); // South-east 6m roof (west stair hatch open!)

    // Back (south) wall & East/West exterior bunker walls (Z = 0..6.1m)
    addOrientedBox(  0.0, BY0 + 0.35, 3.05, 14.0, 0.35, 3.05, 0, MAT.CONCRETE, 0.65, 0.98);
    addOrientedBox(-13.65, BYM,       3.05, 0.35, 7.0,  3.05, 0, MAT.CONCRETE, 0.65, 0.98);
    addOrientedBox( 13.65, BYM,       3.05, 0.35, 7.0,  3.05, 0, MAT.CONCRETE, 0.65, 0.98);

    // North facade (Y = -65.35): Ground floor has TWO WIDE OPENINGS (X in [-10, -3] and [+3, +10])
    // Ground-floor north pillars: Left [-14..-10], Center [-3..+3], Right [+10..+14]
    addOrientedBox(-12.0, -65.35, 1.45, 2.0, 0.38, 1.45, 0, MAT.CONCRETE, 0.65, 0.95);
    addOrientedBox(  0.0, -65.35, 1.45, 3.0, 0.38, 1.45, 0, MAT.CONCRETE, 0.65, 0.95);
    addOrientedBox( 12.0, -65.35, 1.45, 2.0, 0.38, 1.45, 0, MAT.CONCRETE, 0.65, 0.95);

    // Yellow-black hazard stripes framing BOTH wide ground-floor north door openings!
    for (const doorCenterX of [-6.5, 6.5]) {
      // Left jamb, Right jamb, and Top lintel frame in MAT.HAZARD_STRIPE
      addOrientedBox(doorCenterX - 3.35, -65.32, 1.35, 0.18, 0.42, 1.35, 0, MAT.HAZARD_STRIPE, 0.75, 1.0);
      addOrientedBox(doorCenterX + 3.35, -65.32, 1.35, 0.18, 0.42, 1.35, 0, MAT.HAZARD_STRIPE, 0.75, 1.0);
      addOrientedBox(doorCenterX,        -65.32, 2.78, 3.53, 0.42, 0.16, 0, MAT.HAZARD_STRIPE, 0.85, 1.0);
    }

    // 2nd-floor North Facade (Z = 2.9..6.0m) with firing embrasure windows
    addOrientedBox(0.0,   -65.35, 3.55, 14.0, 0.36, 0.55, 0, MAT.CONCRETE, 0.8, 0.95);  // spandrel sill
    addOrientedBox(0.0,   -65.35, 5.45, 14.0, 0.36, 0.55, 0, MAT.CONCRETE, 0.9, 1.0);   // upper fascia
    for (const pillarX of [-12.5, -5.5, 0.0, 5.5, 12.5]) {
      addOrientedBox(pillarX, -65.35, 4.5, 1.35, 0.36, 0.45, 0, MAT.CONCRETE, 0.85, 0.96);
    }

    // Interior Concrete Ramps (Floor 1 -> Floor 2 -> Roof at Z=6.0m) so player & AI can climb smoothly
    addOrientedBox(-11.4, -71.5, 1.5, 1.6, 4.6, 0.16, 0, MAT.CONCRETE, 0.45, 0.8, 0); // placeholder adjusted below with true sloped ramp
    // True walkable sloped interior ramps:
    addQuad([-13.2, -67.2, 0.0], [-9.8, -67.2, 0.0], [-9.8, -76.5, 3.05], [-13.2, -76.5, 3.05], 0, 0, 3.4, 9.8, MAT.CONCRETE, 0.5, 0.5, 0.85, 0.85);
    addQuad([-13.2, -78.2, 3.05], [-9.8, -78.2, 3.05], [-9.8, -69.5, 6.08], [-13.2, -69.5, 6.08], 0, 0, 3.4, 9.2, MAT.CONCRETE, 0.7, 0.7, 1.0, 1.0);

    // Roof (Z = 6.1m) low concrete parapet + Sandbag Firing Position overlooking north courtyard & Relay
    addOrientedBox(-10.5, -65.25, 6.32, 3.6, 0.25, 0.24, 0, MAT.CONCRETE, 0.88, 1.0);
    addOrientedBox( 10.5, -65.25, 6.32, 3.6, 0.25, 0.24, 0, MAT.CONCRETE, 0.88, 1.0);
    // Central curved/stacked Sandbag Firing Position (X in [-6.2, +6.2], Y = -65.4, Z = 6.1..7.15m)
    for (let tier = 0; tier < 3; tier++) {
      const zBag = 6.26 + tier * 0.31;
      for (let b = -5; b <= 5; b++) {
        if (tier === 2 && (b === -2 || b === 2)) continue; // firing notches!
        const bx = b * 1.08 + (tier % 2) * 0.35;
        const by = -65.45 - Math.abs(b) * 0.06;
        addOrientedBox(bx, by, zBag, 0.50, 0.28, 0.16, b * -0.02, MAT.SANDBAG, 0.75, 1.0);
      }
    }

    // 3. Open-Fronted Vehicle Garage on East Side of Courtyard (8m x 14m: X in [+6.2, +14.2], Y in [-65, -51])
    // Houses Gungooses at (+10, -58) and (+10, -62) facing North!
    const GX0 = 6.2, GX1 = 14.2, GXM = 10.2, GYM = -58.0;
    // Concrete garage floor & sloped metal/concrete roof at Z = 3.85m
    addOrientedBox(GXM, GYM, 3.82, 4.15, 7.1, 0.16, 0, MAT.TERRAN_OLIVE, 0.6, 1.0);
    addOrientedBox(GXM, -51.05, 3.55, 4.05, 0.18, 0.20, 0, MAT.HAZARD_STRIPE, 0.8, 1.0); // North open-front hazard header!
    // East garage wall & structural support pillars on West (courtyard side)
    addOrientedBox(GX1 - 0.22, GYM, 1.9, 0.22, 7.0, 1.9, 0, MAT.CONCRETE, 0.6, 0.95);
    for (const py of [-64.5, -58.0, -51.3]) {
      addOrientedBox(GX0 + 0.24, py, 1.9, 0.24, 0.32, 1.9, 0, MAT.CONCRETE, 0.65, 0.95);
    }

    // 4. Cracked Asphalt Road (25m stretch leading north from courtyard Y=-45 to Relay ramp Y=-20)
    addOrientedBox(0.0, -32.8, 0.01, 3.65, 12.6, 0.05, 0, MAT.ASPHALT, 0.85, 1.0);

    // Abandoned burnt-out civilian crates along road + Toppled Lamp Post
    addOrientedBox(-4.8, -35.2, 0.45, 0.68, 0.62, 0.48, 0.35, MAT.SCORCHED_METAL, 0.45, 0.9);
    addOrientedBox(-4.2, -33.6, 0.36, 0.52, 0.50, 0.38, -0.4, MAT.SCORCHED_METAL, 0.45, 0.9);
    addOrientedBox( 4.6, -29.8, 0.42, 0.65, 0.58, 0.45, 0.62, MAT.SCORCHED_METAL, 0.45, 0.9);

    // Toppled metal lamp post across eastern road shoulder (+5.2, -38.5)
    addOrientedBox(5.6, -39.5, 0.25, 0.32, 0.32, 0.25, 0, MAT.CONCRETE, 0.6, 0.95); // snapped concrete pedestal
    addOrientedBox(2.4, -37.2, 0.16, 3.8, 0.08, 0.08, 2.55, MAT.BRIDGE_METAL, 0.55, 0.95, 0.03, 0);
    addOrientedBox(-0.9, -35.1, 0.18, 0.38, 0.22, 0.12, 2.55, MAT.RELAY_TRIM, 0.6, 0.98);
  }

  // =========================================================================
  // F. SCATTERED BASALT ROCKS (0.3-1.0m), AMMO CRATES (3), AND WIND BANNERS (6)
  // =========================================================================
  {
    const rng = createRng(0x5A17BEEF);
    let placed = 0;
    let attempts = 0;
    while (placed < 96 && attempts < 600) {
      attempts++;
      const rx = (rng() * 2.0 - 1.0) * 82.0;
      const ry = (rng() * 2.0 - 1.0) * 76.0;
      const rCenter = Math.hypot(rx, ry);
      // Avoid Relay platform, asphalt road, courtyard interior, and bridge deck
      if (rCenter < 22.5) continue;
      if (Math.abs(rx) < 6.0 && ry > -46.0 && ry < 86.0) continue;
      if (Math.abs(rx) < 16.0 && ry < -44.0 && ry > -80.0) continue;

      const hz = sampleTerrainHeight(rx, ry);
      if (hz > 14.0 || hz < -22.0) continue;

      const w = 0.18 + rng() * 0.38; // radius 0.18..0.56 => width 0.36..1.1m (matches 0.3-1m spec!)
      addBoulder(rx, ry, hz - w * 0.25, w * 1.1, w * 0.9, w * 0.72, 2000 + placed, MAT.BASALT);
      placed++;
    }

    // 3 Ammo Crates (Doc Section 5: bunker courtyard, platform north ramp, east ridge)
    for (const ac of AMMO_CRATE_POS) {
      const yaw = ac.yawDeg * DEG2RAD;
      addOrientedBox(ac.x, ac.y, ac.z + 0.32, 0.62, 0.38, 0.32, yaw, MAT.AMMO_CRATE, 0.6, 1.0);
    }

    // 6 Torn Terran Banners blowing west-to-east (+X) in the light desert wind
    const bannerPoles = [
      [-5.2, -45.2, 0.0],
      [ 5.2, -45.2, 0.0],
      [-15.5, -21.0, 0.0],
      [ 15.5, -21.0, 0.0],
      [-40.5,  8.5, -0.35],
      [ 56.8, -8.5, 12.0]
    ];
    for (let b = 0; b < bannerPoles.length; b++) {
      const [px, py, pz] = bannerPoles[b];
      // 5.2m slender metallic flagpole
      addOrientedBox(px, py, pz + 2.6, 0.05, 0.05, 2.6, 0, MAT.BRIDGE_METAL, 0.6, 1.0);
      // Subdivided cloth strip extending +X (eastward with the wind), uv.x in [0..1] drives vertex wind ripple!
      const SEGS_U = 7;
      const lenX = 2.35;
      const zTop = pz + 5.05;
      const zBot = pz + 3.45;
      for (let s = 0; s < SEGS_U; s++) {
        const u0 = s / SEGS_U;
        const u1 = (s + 1) / SEGS_U;
        // Tapered / torn trailing edge
        const tear0 = 1.0 - u0 * 0.28;
        const tear1 = 1.0 - u1 * 0.28;
        const p0 = [px + 0.06 + u0 * lenX, py, zTop - (1.0 - tear0) * 0.2];
        const p1 = [px + 0.06 + u1 * lenX, py, zTop - (1.0 - tear1) * 0.2];
        const p2 = [px + 0.06 + u1 * lenX, py, zBot + (1.0 - tear1) * 0.45];
        const p3 = [px + 0.06 + u0 * lenX, py, zBot + (1.0 - tear0) * 0.45];
        // Double-sided cloth quads
        addQuad(p0, p1, p2, p3, u0, 0.0, u1, 1.0, MAT.BANNER_CLOTH, 0.95);
        addQuad(p1, p0, p3, p2, u1, 0.0, u0, 1.0, MAT.BANNER_CLOTH, 0.95);
      }
    }
  }

  return {
    vertices: new Float32Array(mb.v),
    indices: new Uint32Array(mb.idx),
    vertexCount: (mb.v.length / 10) | 0,
    indexCount: mb.idx.length
  };
}
