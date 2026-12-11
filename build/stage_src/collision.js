// Zero-Allocation World Collision & Raycasting System (Terrain + Multi-Story Architecture + Cover OBBs + Enemy Capsules)

import { AMMO_CRATE_POS } from './constants.js';
import { DEG2RAD, clampVal, lerpVal } from './constants_ext.js';
import { sampleTerrainHeight } from './world_gen.js';

const MAX_OBBS = 160;
const RAMP_RAY_SURFACES = [
  [1, 0, 19.4, 27.6, 3.0, -3.05 / 8.2],
  [-1, 0, 19.4, 27.6, 3.0, -3.05 / 8.2],
  [0, -1, 19.4, 27.6, 3.0, -2.98 / 8.2],
  [0, 1, 19.4, 25.4, 3.0, 0.25 / 6.0]
];

export class CollisionWorld {
  constructor() {
    // 8 floats per OBB: cx, cy, cz, hx, hy, hz, cosYaw, sinYaw
    this.obbs = new Float32Array(MAX_OBBS * 8);
    this.obbCount = 0;

    // Preallocated scratch results (zero per-frame allocations)
    this.floorCeilOut = new Float32Array(2); // [floorZ, ceilZ]
    this.pushNormal = new Float32Array(2);
    this.buildStaticColliders();
  }

  addOBB(cx, cy, cz, hx, hy, hz, yawRad = 0) {
    if (this.obbCount >= MAX_OBBS) return;
    const o = this.obbCount * 8;
    this.obbs[o]     = cx;
    this.obbs[o + 1] = cy;
    this.obbs[o + 2] = cz;
    this.obbs[o + 3] = hx;
    this.obbs[o + 4] = hy;
    this.obbs[o + 5] = hz;
    this.obbs[o + 6] = Math.cos(yawRad);
    this.obbs[o + 7] = Math.sin(yawRad);
    this.obbCount++;
  }

  buildStaticColliders() {
    // A. Relay Platform Center 9m Obelisk + 8 Waist-High Half-Wall Barriers
    this.addOBB(0, 0, 7.5, 1.35, 1.35, 4.5, 0);
    const rampAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
    for (let i = 0; i < 4; i++) {
      const a = rampAngles[i];
      const ca = Math.cos(a), sa = Math.sin(a);
      const px = -sa, py = ca;
      for (const side of [-1, 1]) {
        const bx = ca * 17.6 + px * (side * 4.9);
        const by = sa * 17.6 + py * (side * 4.9);
        this.addOBB(bx, by, 3.55, 0.34, 1.35, 0.55, a + side * 0.24);
      }
    }

    // Closely fitted ramp cheek colliders. Segment boxes follow each sloped top
    // and the matching lower edge, avoiding a tall invisible slab over the ramp.
    const rampDirs = [[1, 0], [-1, 0], [0, -1, 0], [0, 1, 1]];
    for (const [dx, dy, isNorth] of rampDirs) {
      const start = 19.4, end = isNorth ? 25.4 : 27.6;
      const length = end - start, segCount = 6, segLen = length / segCount;
      const slope = isNorth ? 0.25 / 6.0 : (dy === -1 ? -2.98 / 8.2 : -3.05 / 8.2);
      const bottomZ = isNorth ? 1.8 : -1.25;
      const sideX = -dy, sideY = dx, yaw = Math.atan2(dy, dx);
      for (let seg = 0; seg < segCount; seg++) {
        const axis = start + (seg + 0.5) * segLen;
        const topZ = 3.0 + slope * (axis - start) + 0.16;
        const halfHeight = (topZ - bottomZ) * 0.5;
        const cx = dx * axis, cy = dy * axis;
        for (const side of [-1, 1]) {
          this.addOBB(cx + sideX * side * 3.19, cy + sideY * side * 3.19,
            bottomZ + halfHeight, segLen * 0.5 + 0.025, 0.19, halfHeight, yaw);
        }
      }
    }

    // B. North Bridge: Collapsed North Archway Pillars & 4 Uneven 1.2m Rubble Piles
    this.addOBB(-3.65, 84.5, 6.45, 0.95, 0.98, 3.2, 0);
    this.addOBB( 3.65, 84.5, 5.30, 0.95, 0.98, 2.05, 0);
    this.addOBB( 1.55, 83.4, 3.73, 1.15, 0.58, 0.48, 0.42);
    const rubbleSpots = [[-1.85, 35.5], [1.75, 47.0], [-1.55, 60.5], [1.65, 73.0]];
    for (const [rx, ry] of rubbleSpots) {
      this.addOBB(rx, ry, 3.85, 1.35, 0.95, 0.62, 0);
    }

    // C. West Basin: Crashed 22m Cargo Hauler (2 broken halves) & 6 Shipping Containers
    this.addOBB(-44.8,  4.0, 1.35, 5.6, 2.45, 1.85, -0.32);
    this.addOBB(-56.2, 11.2, 1.35, 5.2, 2.45, 1.85, -0.62);

    const containers = [
      [-42.5, -16.2, -0.38, 18 * DEG2RAD],
      [-42.4, -16.1,  2.12, 24 * DEG2RAD],
      [-51.5, -17.5, -0.35, -22 * DEG2RAD],
      [-39.5,  15.8, -0.38, 34 * DEG2RAD],
      [-64.5,  14.0, -0.18, -14 * DEG2RAD],
      [-37.2,  -3.2, -0.44, 76 * DEG2RAD]
    ];
    for (const [cx, cy, cz, cyaw] of containers) {
      this.addOBB(cx, cy, cz + 1.25, 3.0, 1.2, 1.25, cyaw);
    }

    // D. East Sniper Ridge: Three 1.5m Basalt Boulders & Bent 40-Deg Violet Spire
    this.addOBB(57.2, -4.2, 12.75, 1.30, 1.15, 0.85, 0);
    this.addOBB(56.9,  4.8, 12.75, 1.40, 1.20, 0.85, 0);
    this.addOBB(57.3, 13.2, 12.75, 1.25, 1.15, 0.85, 0);
    this.addOBB(61.5, 17.2, 13.50, 1.25, 1.25, 1.65, 0.4);

    // E. South Bunker, Courtyard Jersey Barriers, Garage & Road Crates
    // Courtyard 1m Jersey Barriers
    this.addOBB(-11.8, -45.2, 0.51, 2.8, 0.35, 0.51, 0);
    this.addOBB( -6.8, -45.2, 0.51, 1.9, 0.35, 0.51, 0);
    this.addOBB(  6.8, -45.2, 0.51, 1.9, 0.35, 0.51, 0);
    this.addOBB( 11.8, -45.2, 0.51, 2.8, 0.35, 0.51, 0);
    this.addOBB(-14.8, -49.5, 0.51, 0.35, 3.6, 0.51, 0);
    this.addOBB(-14.8, -59.5, 0.51, 0.35, 3.8, 0.51, 0);

    // Bunker Exterior Back/East/West Walls (Z = 0..6.1m)
    this.addOBB(  0.0, -78.65, 3.05, 14.0, 0.38, 3.05, 0);
    this.addOBB(-13.65, -72.0, 3.05, 0.38, 7.0,  3.05, 0);
    this.addOBB( 13.65, -72.0, 3.05, 0.38, 7.0,  3.05, 0);
    // Bunker Ground-Floor North Pillars (leaving two wide 7m door bays X in [-10,-3] & [+3,+10] open!)
    this.addOBB(-12.0, -65.35, 1.45, 2.0, 0.40, 1.45, 0);
    this.addOBB(  0.0, -65.35, 1.45, 3.0, 0.40, 1.45, 0);
    this.addOBB( 12.0, -65.35, 1.45, 2.0, 0.40, 1.45, 0);
    // Bunker 2nd-Floor North Waist-Wall & Window Pillars (shoot over Z=4.1m embrasures!)
    this.addOBB(  0.0, -65.35, 3.55, 14.0, 0.38, 0.55, 0);
    this.addOBB(  0.0, -65.35, 5.45, 14.0, 0.38, 0.55, 0);
    for (const px of [-12.5, -5.5, 0.0, 5.5, 12.5]) {
      this.addOBB(px, -65.35, 4.5, 1.35, 0.38, 0.45, 0);
    }
    // Bunker Roof Parapet & Sandbag Firing Position (Z = 6.1..7.1m)
    this.addOBB(-10.5, -65.25, 6.32, 3.6, 0.28, 0.26, 0);
    this.addOBB( 10.5, -65.25, 6.32, 3.6, 0.28, 0.26, 0);
    this.addOBB(  0.0, -65.45, 6.62, 5.9, 0.36, 0.52, 0);

    // Vehicle Garage East Wall & West Support Pillars
    this.addOBB(13.98, -58.0, 1.9, 0.25, 7.0, 1.9, 0);
    for (const py of [-64.5, -58.0, -51.3]) {
      this.addOBB(6.44, py, 1.9, 0.26, 0.34, 1.9, 0);
    }

    // Burnt Road Crates & 3 Ammo Crates
    this.addOBB(-4.8, -35.2, 0.45, 0.68, 0.62, 0.48, 0.35);
    this.addOBB(-4.2, -33.6, 0.36, 0.52, 0.50, 0.38, -0.4);
    this.addOBB( 4.6, -29.8, 0.42, 0.65, 0.58, 0.45, 0.62);
    for (const ac of AMMO_CRATE_POS) {
      this.addOBB(ac.x, ac.y, ac.z + 0.32, 0.62, 0.38, 0.32, ac.yawDeg * DEG2RAD);
    }
  }

  // Analytical Walkable Floor & Ceiling Height at (x, y) given current feetZ
  queryFloorAndCeiling(x, y, feetZ) {
    let floorZ = sampleTerrainHeight(x, y);
    let ceilZ = 999.0;

    // 1. Relay Platform Circular Deck (r <= 20.05m => Z = 3.00m) + 4 Cardinal 6m Ramps
    const r = Math.hypot(x, y);
    if (r <= 20.08 && feetZ >= 2.25) {
      floorZ = Math.max(floorZ, 3.00);
    }
    // East & West Ramps (|y| <= 3.04, |x| in [19.4, 27.6])
    if (Math.abs(y) <= 3.04 && Math.abs(x) >= 19.3 && Math.abs(x) <= 27.7) {
      const t = clampVal((Math.abs(x) - 19.4) / 8.2, 0, 1);
      floorZ = Math.max(floorZ, lerpVal(3.00, -0.05, t));
    }
    // South Ramp (|x| <= 3.04, y in [-27.6, -19.4])
    if (Math.abs(x) <= 3.04 && y >= -27.7 && y <= -19.3) {
      const t = clampVal((-19.4 - y) / 8.2, 0, 1);
      floorZ = Math.max(floorZ, lerpVal(3.00, 0.02, t));
    }
    // North Ramp (|x| <= 3.04, y in [19.4, 25.4])
    if (Math.abs(x) <= 3.04 && y >= 19.3 && y <= 25.5 && feetZ >= 1.8) {
      const t = clampVal((y - 19.4) / 6.0, 0, 1);
      floorZ = Math.max(floorZ, lerpVal(3.00, 3.25, t));
    }

    // 2. North Bridge Deck (60m x 8m: Y in [25.0, 88.2], |X| <= 4.05, Z = 3.25m)
    if (y >= 25.0 && y <= 88.2 && Math.abs(x) <= 4.06 && feetZ >= 2.10) {
      floorZ = Math.max(floorZ, 3.25);
    }

    // 3. West Basin Purple Staging Pad (-58.5, -1.0, radius 6.75m, Z = 0.36m)
    if (Math.hypot(x + 58.5, y + 1.0) <= 6.75) {
      floorZ = Math.max(floorZ, 0.36);
    }

    // 4. Courtyard & Asphalt Road
    if (Math.abs(x) <= 15.0 && y >= -65.2 && y <= -45.0) {
      floorZ = Math.max(floorZ, 0.03);
    }
    if (Math.abs(x) <= 3.65 && y >= -45.2 && y <= -20.2) {
      floorZ = Math.max(floorZ, 0.06);
    }

    // 5. East Courtyard Vehicle Garage (X in [6.2, 14.2], Y in [-65.0, -51.0])
    if (x >= 6.2 && x <= 14.2 && y >= -65.0 && y <= -51.0) {
      if (feetZ >= 3.35) {
        floorZ = Math.max(floorZ, 3.98);
      } else {
        ceilZ = Math.min(ceilZ, 3.66);
      }
    }

    // 6. South Two-Story Concrete Bunker (X in [-14.0, +14.0], Y in [-79.0, -65.0])
    if (x >= -14.1 && x <= 14.1 && y >= -79.1 && y <= -65.0) {
      floorZ = Math.max(floorZ, 0.04);
      const inWestStairLane = (x >= -13.35 && x <= -9.65);

      // Interior Ramp 1: Ground -> 2nd Floor (Y: -67.2 -> -76.5 => Z: 0.04 -> 3.11)
      if (inWestStairLane && y <= -67.0 && y >= -76.7 && feetZ < 3.55) {
        const t1 = clampVal((-67.2 - y) / 9.3, 0, 1);
        floorZ = Math.max(floorZ, lerpVal(0.04, 3.11, t1));
      }

      // 2nd Floor Slab (Z = 3.11m)
      const onFloor2Area = (!inWestStairLane) || (y < -76.3);
      if (onFloor2Area && feetZ >= 2.45 && feetZ < 5.6) {
        floorZ = Math.max(floorZ, 3.11);
      }

      // Interior Ramp 2: 2nd Floor -> Roof (Y: -78.2 -> -69.5 => Z: 3.11 -> 6.10)
      if (inWestStairLane && y >= -78.4 && y <= -69.2 && feetZ >= 2.55) {
        const t2 = clampVal((y - (-78.2)) / 8.7, 0, 1);
        floorZ = Math.max(floorZ, lerpVal(3.11, 6.10, t2));
      }

      // Roof Slab (Z = 6.10m, leaving stairwell hatch open at X in [-13.35, -9.75], Y in [-78.4, -70.0] to walk back down!)
      const inRoofHatch = inWestStairLane && (y >= -78.4 && y <= -70.0);
      if (!inRoofHatch && feetZ >= 5.35) {
        floorZ = Math.max(floorZ, 6.10);
      }

      // Interior Ceilings
      if (!inWestStairLane) {
        if (feetZ < 2.2) ceilZ = Math.min(ceilZ, 2.79);
        else if (feetZ < 5.2) ceilZ = Math.min(ceilZ, 5.74);
      }
    }

    this.floorCeilOut[0] = floorZ;
    this.floorCeilOut[1] = ceilZ;
    return this.floorCeilOut;
  }

  // Resolve Player/Entity Vertical Capsule vs Map Bounds, Relay Platform Skirt & All Solid OBBs
  // Modifies state { x, y, z, vx, vy, vz } in-place; returns effective floorZ (including OBB tops!)
  resolveCapsule(state, radius, height, maxStepUp = 0.52) {
    // Canyon outer boundary safety clamp
    state.x = clampVal(state.x, -92.0, 92.0);
    state.y = clampVal(state.y, -85.0, 89.0);

    // Relay Platform vertical cylinder skirt block when below deck outside the 4 cardinal 6m ramps
    const rCenter = Math.hypot(state.x, state.y);
    const rampHalfWidth = 3.0 + radius;
    const inEastWestRamp = Math.abs(state.y) < rampHalfWidth && Math.abs(state.x) >= 19.0 - radius && Math.abs(state.x) <= 27.8 + radius;
    const inNorthSouthRamp = Math.abs(state.x) < rampHalfWidth && Math.abs(state.y) >= 19.0 - radius && Math.abs(state.y) <= 27.8 + radius;
    const inCardRamp = inEastWestRamp || inNorthSouthRamp;
    if (state.z < 2.45 && rCenter < 20.65 + radius && !inCardRamp && rCenter > 1.0) {
      const pushR = 20.65 + radius;
      const invR = 1.0 / rCenter;
      const nx = state.x * invR, ny = state.y * invR;
      state.x = nx * pushR;
      state.y = ny * pushR;
      const vn = state.vx * nx + state.vy * ny;
      if (vn < 0) { state.vx -= vn * nx; state.vy -= vn * ny; }
    }

    const fc = this.queryFloorAndCeiling(state.x, state.y, state.z);
    let bestFloorZ = fc[0];
    const ceilZ = fc[1];

    // Check all solid OBBs (2 passes for crisp corner sliding)
    const arr = this.obbs;
    const count = this.obbCount;

    for (let pass = 0; pass < 2; pass++) {
      const headZ = state.z + height;
      for (let i = 0; i < count; i++) {
        const o = i * 8;
        const cx = arr[o], cy = arr[o + 1], cz = arr[o + 2];
        const hx = arr[o + 3], hy = arr[o + 4], hz = arr[o + 5];

        // Quick broadphase Manhattan check
        const maxH = hx + hy + radius + 0.5;
        if (Math.abs(state.x - cx) > maxH || Math.abs(state.y - cy) > maxH) continue;

        const boxBot = cz - hz;
        const boxTop = cz + hz;
        if (headZ <= boxBot || state.z >= boxTop + 0.08) continue;

        const c = arr[o + 6], s = arr[o + 7];
        const dx = state.x - cx;
        const dy = state.y - cy;
        // Transform into local OBB frame
        const lx =  dx * c + dy * s;
        const ly = -dx * s + dy * c;

        const clx = clampVal(lx, -hx, hx);
        const cly = clampVal(ly, -hy, hy);
        const dlx = lx - clx;
        const dly = ly - cly;
        const dist2 = dlx * dlx + dly * dly;

        if (dist2 < radius * radius) {
          // Can the player step up / stand on top of this box?
          if (state.z >= boxTop - maxStepUp && state.vz <= 0.5 && (boxTop + height) < ceilZ) {
            if (boxTop > bestFloorZ) bestFloorZ = boxTop;
            continue;
          }

          // Horizontal push-out in local OBB space
          let pushLX = 0, pushLY = 0;
          if (dist2 > 1e-7) {
            const dist = Math.sqrt(dist2);
            const pen = radius - dist;
            pushLX = (dlx / dist) * pen;
            pushLY = (dly / dist) * pen;
          } else {
            // Capsule center inside OBB footprint: push out along shallowest local axis
            const px = hx - Math.abs(lx);
            const py = hy - Math.abs(ly);
            if (px < py) pushLX = (lx >= 0 ? 1 : -1) * (px + radius);
            else         pushLY = (ly >= 0 ? 1 : -1) * (py + radius);
          }

          // Rotate push vector back to world XY
          const wx = pushLX * c - pushLY * s;
          const wy = pushLX * s + pushLY * c;
          state.x += wx;
          state.y += wy;

          const plen = Math.hypot(wx, wy);
          if (plen > 1e-6) {
            const nx = wx / plen, ny = wy / plen;
            const vn = state.vx * nx + state.vy * ny;
            if (vn < 0) {
              state.vx -= vn * nx;
              state.vy -= vn * ny;
            }
          }
        }
      }
    }

    // Re-query floor & ceiling at final resolved XY
    const fc2 = this.queryFloorAndCeiling(state.x, state.y, state.z);
    if (fc2[0] > bestFloorZ) bestFloorZ = fc2[0];
    if (state.z + height > fc2[1]) {
      state.z = Math.min(state.z, fc2[1] - height);
      if (state.vz > 0) state.vz = 0;
    }

    return bestFloorZ;
  }

  // Zero-Allocation 3D Raycast against OBBs, Architectural Decks, Terrain, and Active Enemy Capsules
  // Writes into outHit = { hit: bool, t, x, y, z, nx, ny, nz, entityIdx (-1 = world), isHeadshot, isWeakPoint, hitShield }
  raycast(ox, oy, oz, dx, dy, dz, maxDist, entityWorld, outHit) {
    let bestT = maxDist;
    let hit = false;
    let bestNX = 0, bestNY = 0, bestNZ = 1;
    let bestEnt = -1;
    let isHead = false;
    let isWeak = false;
    let hitShield = false;

    // 1. Test all Static OBBs via slab method
    const arr = this.obbs;
    for (let i = 0; i < this.obbCount; i++) {
      const o = i * 8;
      const cx = arr[o], cy = arr[o + 1], cz = arr[o + 2];
      const hx = arr[o + 3], hy = arr[o + 4], hz = arr[o + 5];
      const c = arr[o + 6], s = arr[o + 7];

      const rx = ox - cx, ry = oy - cy, rz = oz - cz;
      const lox =  rx * c + ry * s;
      const loy = -rx * s + ry * c;
      const ldx =  dx * c + dy * s;
      const ldy = -dx * s + dy * c;

      let tMin = 0.0, tMax = bestT;
      let nAxis = 0, nSign = 1;

      // X slab
      if (Math.abs(ldx) < 1e-7) {
        if (Math.abs(lox) > hx) continue;
      } else {
        const inv = 1.0 / ldx;
        let t1 = (-hx - lox) * inv, t2 = (hx - lox) * inv;
        let sgn = -1;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
        if (t1 > tMin) { tMin = t1; nAxis = 0; nSign = sgn; }
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }
      // Y slab
      if (Math.abs(ldy) < 1e-7) {
        if (Math.abs(loy) > hy) continue;
      } else {
        const inv = 1.0 / ldy;
        let t1 = (-hy - loy) * inv, t2 = (hy - loy) * inv;
        let sgn = -1;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
        if (t1 > tMin) { tMin = t1; nAxis = 1; nSign = sgn; }
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }
      // Z slab
      if (Math.abs(dz) < 1e-7) {
        if (Math.abs(rz) > hz) continue;
      } else {
        const inv = 1.0 / dz;
        let t1 = (-hz - rz) * inv, t2 = (hz - rz) * inv;
        let sgn = -1;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sgn = 1; }
        if (t1 > tMin) { tMin = t1; nAxis = 2; nSign = sgn; }
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      if (tMin > 0.01 && tMin < bestT) {
        bestT = tMin;
        hit = true;
        if (nAxis === 0) { bestNX = nSign * c; bestNY = nSign * s; bestNZ = 0; }
        else if (nAxis === 1) { bestNX = -nSign * s; bestNY = nSign * c; bestNZ = 0; }
        else { bestNX = 0; bestNY = 0; bestNZ = nSign; }
      }
    }

    // 2. Test Relay Platform Deck (Z = 3.0, r <= 20m), four sloped ramp decks,
    // and North Bridge Deck (Z = 3.25, |X| <= 4, Y in [25..85]).
    if (Math.abs(dz) > 1e-5) {
      const tPlat = (3.0 - oz) / dz;
      if (tPlat > 0.02 && tPlat < bestT) {
        const hx = ox + dx * tPlat, hy = oy + dy * tPlat;
        if (Math.hypot(hx, hy) <= 20.1) {
          bestT = tPlat; hit = true; bestNX = 0; bestNY = 0; bestNZ = dz < 0 ? 1 : -1;
        }
      }
      const tBr = (3.25 - oz) / dz;
      if (tBr > 0.02 && tBr < bestT) {
        const hx = ox + dx * tBr, hy = oy + dy * tBr;
        if (Math.abs(hx) <= 4.05 && hy >= 25.0 && hy <= 85.5) {
          bestT = tBr; hit = true; bestNX = 0; bestNY = 0; bestNZ = dz < 0 ? 1 : -1;
        }
      }

      // Ray/plane intersections for the four raised ramp surfaces. These are
      // not part of the terrain heightfield, so grenades otherwise pass through.
      for (let i = 0; i < RAMP_RAY_SURFACES.length; i++) {
        const [rx, ry, start, end, z0, slope] = RAMP_RAY_SURFACES[i];
        const denom = dz - slope * (rx * dx + ry * dy);
        if (Math.abs(denom) < 1e-6) continue;
        const originAxis = rx * ox + ry * oy;
        const t = (z0 + slope * (originAxis - start) - oz) / denom;
        if (t <= 0.02 || t >= bestT) continue;
        const hx = ox + dx * t, hy = oy + dy * t;
        const axis = rx * hx + ry * hy;
        const cross = -ry * hx + rx * hy;
        if (axis < start || axis > end || Math.abs(cross) > 3.0) continue;
        bestT = t; hit = true; bestEnt = -1;
        const invN = 1 / Math.hypot(slope * rx, slope * ry, 1);
        bestNX = -slope * rx * invN; bestNY = -slope * ry * invN; bestNZ = invN;
      }
    }

    // 3. Coarse-to-Fine Terrain Heightfield Ray March
    const step = bestT < 4.0 ? 0.08 : 1.25;
    let prevT = 0.0;
    for (let t = step; t <= bestT + step * 0.5; t += step) {
      const marchT = Math.min(t, bestT);
      const px = ox + dx * marchT, py = oy + dy * marchT, pz = oz + dz * marchT;
      const th = sampleTerrainHeight(px, py);
      if (pz <= th) {
        // Binary refine 4 iterations
        let lo = prevT, hi = marchT;
        for (let k = 0; k < 4; k++) {
          const mid = 0.5 * (lo + hi);
          if (oz + dz * mid <= sampleTerrainHeight(ox + dx * mid, oy + dy * mid)) hi = mid;
          else lo = mid;
        }
        bestT = hi;
        hit = true;
        bestNX = 0; bestNY = 0; bestNZ = 1;
        break;
      }
      prevT = t;
    }

    // 4. Test Active Enemy Cylinders (Grunts 1.2m, Jackals 1.75m, Elites 2.6m, Hunters 3.5m)
    if (entityWorld && entityWorld.enemyCount > 0) {
      const ec = entityWorld.enemyCount;
      const hdX = dx, hdY = dy;
      const a2d = hdX * hdX + hdY * hdY;

      for (let i = 0; i < ec; i++) {
        if (entityWorld.eAlive && !entityWorld.eAlive[i]) continue;
        const type = entityWorld.eType[i];
        const ex = entityWorld.eX[i], ey = entityWorld.eY[i], ez = entityWorld.eZ[i];
        const rad = type === 3 ? 0.92 : (type === 2 ? 0.56 : (type === 1 ? 0.46 : 0.44));
        const hgt = type === 3 ? 3.45 : (type === 2 ? 2.55 : (type === 1 ? 1.75 : 1.22));

        if (a2d > 1e-8) {
          const fx = ox - ex, fy = oy - ey;
          const b = 2.0 * (fx * hdX + fy * hdY);
          const cVal = fx * fx + fy * fy - rad * rad;
          const disc = b * b - 4.0 * a2d * cVal;
          if (disc < 0) continue;
          const tEnt = (-b - Math.sqrt(disc)) / (2.0 * a2d);
          if (tEnt > 0.05 && tEnt < bestT) {
            const hz = oz + dz * tEnt;
            if (hz >= ez && hz <= ez + hgt) {
              bestT = tEnt;
              hit = true;
              bestEnt = i;
              const hx = ox + dx * tEnt, hy = oy + dy * tEnt;
              const invR = 1.0 / Math.max(rad, 1e-4);
              bestNX = (hx - ex) * invR;
              bestNY = (hy - ey) * invR;
              bestNZ = 0;

              const relH = (hz - ez) / hgt;
              isHead = (type !== 3 && relH > 0.76);

              // Enemy facing vector
              const eyaw = entityWorld.eYaw[i];
              const efX = Math.cos(eyaw), efY = Math.sin(eyaw);
              const frontDot = bestNX * efX + bestNY * efY;

              // Jackal front energy shield blocks shots hitting frontal-left arc
              hitShield = (type === 1 && frontDot > 0.25 && relH > 0.25 && relH < 0.85);
              // Hunter weak point: exposed orange flesh on the BACK (frontDot < -0.25, mid-torso height!)
              isWeak = (type === 3 && frontDot < -0.22 && relH > 0.35 && relH < 0.75);
            }
          }
        }
      }
    }

    outHit.hit = hit;
    outHit.t = bestT;
    outHit.x = ox + dx * bestT;
    outHit.y = oy + dy * bestT;
    outHit.z = oz + dz * bestT;
    outHit.nx = bestNX;
    outHit.ny = bestNY;
    outHit.nz = bestNZ;
    outHit.entityIdx = bestEnt;
    outHit.isHeadshot = isHead;
    outHit.isWeakPoint = isWeak;
    outHit.hitShield = hitShield;
    return outHit;
  }
}
