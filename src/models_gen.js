// High-Detail Parametric Procedural Model Builder for Ashen Relay
// Inspired by the 17 reference silhouettes while staying 100% procedural, IP-safe, and single-buffer GPU fast.
// Local Model Space: +X = Forward, +Y = Left, +Z = Up.
// Vertex stride: 8 floats (x, y, z, nx, ny, nz, partTag, ao)
//
// partTag shading channels in world_entities.wgsl:
//   0 = Primary tinted armor / receiver (uses instance tint RGB; alien micro-hex sheen if tag==6)
//   1 = Dark hex-weave tech undersuit / grip / rubber tire tread
//   2 = Brushed metallic steel / barrel / Hunter impervious slab shield
//   3 = Glowing emissive energy (uses instance emissive RGB)
//   4 = Organic warm skin / Hunter exposed ribbed orange dorsal worm-flesh weak-point
//   5 = Translucent cyan energy shield / sword blade
//   6 = Alien iridescent hex-plated carapace (uses instance tint RGB + subtle micro-hex normal/sheen)
//   7 = Secondary warm bronze / gold / hazard accent trim

export function buildAllGameMeshes() {
  const vArr = [], idxArr = [], ranges = {};
  const begin = () => idxArr.length;
  const end = (start) => ({ firstIndex: start, indexCount: idxArr.length - start });

  const vert = (x, y, z, nx, ny, nz, tag, ao = 1.0) => {
    const id = (vArr.length >>> 3);
    vArr.push(x, y, z, nx, ny, nz, tag, ao);
    return id;
  };

  const quad = (p0, p1, p2, p3, tag, ao = 1.0) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const i0 = vert(p0[0], p0[1], p0[2], nx, ny, nz, tag, ao);
    const i1 = vert(p1[0], p1[1], p1[2], nx, ny, nz, tag, ao);
    const i2 = vert(p2[0], p2[1], p2[2], nx, ny, nz, tag, ao);
    const i3 = vert(p3[0], p3[1], p3[2], nx, ny, nz, tag, ao);
    idxArr.push(i0, i1, i2, i0, i2, i3);
  };

  const tri = (p0, p1, p2, tag, ao = 1.0) => {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    idxArr.push(
      vert(p0[0], p0[1], p0[2], nx, ny, nz, tag, ao),
      vert(p1[0], p1[1], p1[2], nx, ny, nz, tag, ao),
      vert(p2[0], p2[1], p2[2], nx, ny, nz, tag, ao)
    );
  };

  const box = (cx, cy, cz, hx, hy, hz, tag, ao = 1.0, pitch = 0, yaw = 0, taperTop = 1.0) => {
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const xf = (lx, ly, lz) => {
      const x1 = lx * cp + lz * sp, z1 = -lx * sp + lz * cp;
      return [cx + x1 * cyw - ly * syw, cy + x1 * syw + ly * cyw, cz + z1];
    };
    const tx = hx * taperTop, ty = hy * taperTop;
    const p000 = xf(-hx, -hy, -hz), p100 = xf(hx, -hy, -hz), p110 = xf(hx, hy, -hz), p010 = xf(-hx, hy, -hz);
    const p001 = xf(-tx, -ty,  hz), p101 = xf(tx, -ty,  hz), p111 = xf(tx, ty,  hz), p011 = xf(-tx, ty,  hz);
    quad(p001, p101, p111, p011, tag, ao);
    quad(p010, p110, p100, p000, tag, ao * 0.68);
    quad(p000, p100, p101, p001, tag, ao * 0.90);
    quad(p110, p010, p011, p111, tag, ao * 0.90);
    quad(p100, p110, p111, p101, tag, ao * 0.96);
    quad(p010, p000, p001, p011, tag, ao * 0.86);
  };

  const tube = (ax, ay, az, bx, by, bz, r0, r1, segs, tag, ao = 1.0, capEnds = true, ryScale = 1.0) => {
    segs = Math.max(segs, 10);
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1e-4;
    dx /= len; dy /= len; dz /= len;
    let tx = 0, ty = 0, tz = 1;
    if (Math.abs(dz) > 0.92) { tx = 1; tz = 0; }
    let ux = ty * dz - tz * dy, uy = tz * dx - tx * dz, uz = tx * dy - ty * dx;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const wx = dy * uz - dz * uy, wy = dz * ux - dx * uz, wz = dx * uy - dy * ux;
    const ring0 = [], ring1 = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a) * ryScale;
      const nx = ux * ca + wx * sa, ny = uy * ca + wy * sa, nz = uz * ca + wz * sa;
      const nl = Math.hypot(nx, ny, nz) || 1;
      ring0.push(vert(ax + nx * r0, ay + ny * r0, az + nz * r0, nx / nl, ny / nl, nz / nl, tag, ao * 0.92));
      ring1.push(vert(bx + nx * r1, by + ny * r1, bz + nz * r1, nx / nl, ny / nl, nz / nl, tag, ao));
    }
    for (let s = 0; s < segs; s++) {
      const sn = (s + 1) % segs;
      idxArr.push(ring0[s], ring1[s], ring1[sn], ring0[s], ring1[sn], ring0[sn]);
    }
    if (capEnds) {
      if (r0 > 0.002) {
        const c0 = vert(ax, ay, az, -dx, -dy, -dz, tag, ao * 0.8);
        for (let s = 0; s < segs; s++) {
          const sn = (s + 1) % segs, a0 = (s / segs) * Math.PI * 2, a1 = (sn / segs) * Math.PI * 2;
          const pA = vert(ax + (ux * Math.cos(a0) + wx * Math.sin(a0) * ryScale) * r0, ay + (uy * Math.cos(a0) + wy * Math.sin(a0) * ryScale) * r0, az + (uz * Math.cos(a0) + wz * Math.sin(a0) * ryScale) * r0, -dx, -dy, -dz, tag, ao * 0.8);
          const pB = vert(ax + (ux * Math.cos(a1) + wx * Math.sin(a1) * ryScale) * r0, ay + (uy * Math.cos(a1) + wy * Math.sin(a1) * ryScale) * r0, az + (uz * Math.cos(a1) + wz * Math.sin(a1) * ryScale) * r0, -dx, -dy, -dz, tag, ao * 0.8);
          idxArr.push(c0, pB, pA);
        }
      }
      if (r1 > 0.002) {
        const c1 = vert(bx, by, bz, dx, dy, dz, tag, ao);
        for (let s = 0; s < segs; s++) {
          const sn = (s + 1) % segs, a0 = (s / segs) * Math.PI * 2, a1 = (sn / segs) * Math.PI * 2;
          const pA = vert(bx + (ux * Math.cos(a0) + wx * Math.sin(a0) * ryScale) * r1, by + (uy * Math.cos(a0) + wy * Math.sin(a0) * ryScale) * r1, bz + (uz * Math.cos(a0) + wz * Math.sin(a0) * ryScale) * r1, dx, dy, dz, tag, ao);
          const pB = vert(bx + (ux * Math.cos(a1) + wx * Math.sin(a1) * ryScale) * r1, by + (uy * Math.cos(a1) + wy * Math.sin(a1) * ryScale) * r1, bz + (uz * Math.cos(a1) + wz * Math.sin(a1) * ryScale) * r1, dx, dy, dz, tag, ao);
          idxArr.push(c1, pA, pB);
        }
      }
    }
  };

  const loftX = (sections, segs, tag, ao = 1.0) => {
    segs = Math.max(segs, 12);
    const rings = [];
    for (let i = 0; i < sections.length; i++) {
      const [cx, cy, cz, ry, rz] = sections[i];
      const prev = sections[Math.max(0, i - 1)], next = sections[Math.min(sections.length - 1, i + 1)];
      let tx = next[0] - prev[0], tz = next[2] - prev[2];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      const ux = -tz, uz = tx, row = [];
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const nx = ux * sa / Math.max(rz, 0.01), ny = ca / Math.max(ry, 0.01), nz = uz * sa / Math.max(rz, 0.01);
        const nl = Math.hypot(nx, ny, nz) || 1;
        row.push(vert(cx + ux * (sa * rz), cy + ca * ry, cz + uz * (sa * rz), nx / nl, ny / nl, nz / nl, tag, ao * (0.78 + 0.22 * (sa * 0.5 + 0.5))));
      }
      rings.push(row);
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let s = 0; s < segs; s++) {
        const sn = (s + 1) % segs;
        idxArr.push(rings[i][s], rings[i + 1][s], rings[i + 1][sn], rings[i][s], rings[i + 1][sn], rings[i][sn]);
      }
    }
    for (const [endIdx, flip] of [[0, true], [sections.length - 1, false]]) {
      const [cx, cy, cz, ry, rz] = sections[endIdx];
      if (ry < 0.003 && rz < 0.003) continue;
      const cId = vert(cx, cy, cz, flip ? -1 : 1, 0, 0, tag, ao);
      for (let s = 0; s < segs; s++) {
        const sn = (s + 1) % segs;
        if (flip) idxArr.push(cId, rings[endIdx][sn], rings[endIdx][s]);
        else idxArr.push(cId, rings[endIdx][s], rings[endIdx][sn]);
      }
    }
  };

  const wheel = (cx, cy, cz, radius, halfW, segs, tireTag, rimTag) => {
    for (let s = 0; s < segs; s++) {
      const a0 = (s / segs) * Math.PI * 2, a1 = ((s + 1) / segs) * Math.PI * 2;
      const rA = radius * ((s & 1) === 0 ? 1.06 : 0.97), rB = radius * ((s & 1) === 0 ? 0.97 : 1.06), rRim = radius * 0.56;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const tL0 = [cx + c0 * rA, cy + halfW, cz + s0 * rA], tL1 = [cx + c1 * rB, cy + halfW, cz + s1 * rB];
      const tR0 = [cx + c0 * rA, cy - halfW, cz + s0 * rA], tR1 = [cx + c1 * rB, cy - halfW, cz + s1 * rB];
      quad(tR0, tR1, tL1, tL0, tireTag, 0.88);
      const mL0 = [cx + c0 * rRim, cy + halfW * 0.88, cz + s0 * rRim], mL1 = [cx + c1 * rRim, cy + halfW * 0.88, cz + s1 * rRim];
      const mR0 = [cx + c0 * rRim, cy - halfW * 0.88, cz + s0 * rRim], mR1 = [cx + c1 * rRim, cy - halfW * 0.88, cz + s1 * rRim];
      quad(tL0, tL1, mL1, mL0, tireTag, 0.92);
      quad(mR0, mR1, tR1, tR0, tireTag, 0.92);
      tri([cx, cy + halfW * 0.82, cz], mL0, mL1, rimTag, 0.95);
      tri([cx, cy - halfW * 0.82, cz], mR1, mR0, rimTag, 0.95);
    }
  };
  const mb = { v: vArr, idx: idxArr };

  // ===========================================================================
  // 1. GRUNT / THRALL (1.2m — Grunt.png: dark rocky limbs, metallic orange chest
  //    & tall pointed dorsal methane shell w/ silver spine, conical rebreather mask)
  // ===========================================================================
  {
    const s = begin();
    // Chunky 3-toed scaly dark-brown legs & feet (tag 1/4)
    for (const sy of [-0.15, 0.15]) {
      tube(-0.02, sy, 0.44,  0.02, sy * 1.1, 0.16, 0.085, 0.115, 7, 1, 0.82);
      box(0.05, sy * 1.12, 0.07, 0.14, 0.10, 0.07, 1, 0.78, 0, 0, 0.82);
      // 3 toes + shin spike
      for (let t = -1; t <= 1; t++) box(0.18, sy * 1.12 + t * 0.055, 0.04, 0.05, 0.022, 0.035, 1, 0.75);
      tube(0.06, sy * 1.1, 0.22, 0.11, sy * 1.1, 0.31, 0.035, 0.005, 5, 1, 0.9);
    }
    // Hunched organic torso + metallic burnt-orange armored chest harness (tag 0)
    loftX([
      [-0.08, 0, 0.44, 0.17, 0.15],
      [ 0.03, 0, 0.64, 0.24, 0.21],
      [ 0.10, 0, 0.84, 0.19, 0.16]
    ], 8, 0, 1.0);
    // Chest V-plate & collar trim
    box(0.16, 0, 0.70, 0.09, 0.18, 0.14, 0, 1.0, 0.32, 0, 0.82);
    // Tall pointed dorsal methane backpack shell (Grunt.png iconic finned pyramid!)
    loftX([
      [-0.10, 0, 0.56, 0.21, 0.16],
      [-0.22, 0, 0.86, 0.22, 0.22],
      [-0.25, 0, 1.16, 0.11, 0.12],
      [-0.26, 0, 1.29, 0.03, 0.04]
    ], 8, 0, 1.0);
    // Silver central dorsal ridge & rear circular pressure valve
    tube(-0.14, 0, 0.88, -0.25, 0, 1.28, 0.038, 0.022, 6, 2, 1.0);
    tube(-0.34, 0, 0.86, -0.40, 0, 0.86, 0.095, 0.085, 8, 2, 0.95);
    // Head + Orange/Silver Conical Rebreather Mask + Side Filter Canisters
    loftX([
      [0.10, 0, 0.95, 0.11, 0.11],
      [0.20, 0, 0.97, 0.13, 0.125],
      [0.29, 0, 0.95, 0.08, 0.08]
    ], 8, 1, 1.0);
    tube(0.24, 0, 0.91, 0.37, 0, 0.87, 0.082, 0.046, 7, 0, 1.0); // orange nose mask
    tube(0.36, 0, 0.87, 0.40, 0, 0.86, 0.046, 0.042, 7, 2, 1.0); // silver front filter
    for (const sy of [-0.11, 0.11]) {
      tube(0.23, sy, 0.90, 0.24, sy * 1.32, 0.89, 0.038, 0.035, 6, 2, 0.95);
    }
    // Thick scaly gorilla-like arms + orange bicep bands
    for (const sy of [-1, 1]) {
      box(0.08, sy * 0.27, 0.78, 0.08, 0.07, 0.08, 0, 1.0, 0, sy * 0.2);
      tube(0.09, sy * 0.28, 0.74, 0.18, sy * 0.34, 0.56, 0.065, 0.085, 7, 1, 0.92);
      tube(0.18, sy * 0.34, 0.56, 0.31, sy * 0.25, 0.48, 0.095, 0.080, 7, 1, 0.95);
    }
    ranges.grunt = end(s);
  }

  // ===========================================================================
  // 2. JACKAL / TALON (1.75m — Jackal.png: avian digitigrade legs, dark teal-blue
  //    armor harness, reddish-tan raptor head/jaw + black quill fan, curved shield)
  // ===========================================================================
  {
    const s = begin();
    // Digitigrade 3-talon raptor legs (thigh -> reverse hock -> shin -> clawed foot)
    for (const sy of [-0.15, 0.15]) {
      tube( 0.00, sy, 0.84,  0.14, sy * 1.15, 0.56, 0.095, 0.072, 7, 6, 0.95); // armored thigh
      tube( 0.14, sy * 1.15, 0.56, -0.08, sy * 1.1, 0.30, 0.068, 0.055, 7, 1, 0.88);
      tube(-0.08, sy * 1.1, 0.30,  0.08, sy * 1.1, 0.07, 0.065, 0.078, 7, 6, 0.90); // armored greave
      for (let c = -1; c <= 1; c++) {
        tube(0.08, sy * 1.1 + c * 0.045, 0.06, 0.22, sy * 1.1 + c * 0.06, 0.015, 0.028, 0.006, 5, 1, 0.85);
      }
    }
    // Lean hunched avian torso in dark teal-blue Concord harness (tag 6)
    loftX([
      [-0.04, 0, 0.82, 0.14, 0.14],
      [ 0.06, 0, 1.08, 0.19, 0.17],
      [ 0.14, 0, 1.32, 0.16, 0.14]
    ], 8, 6, 1.0);
    box(-0.06, 0, 1.24, 0.12, 0.16, 0.15, 6, 0.96, 0.35, 0, 0.7); // dorsal harness fin
    // Long avian neck + predatory toothed raptor head (tag 4 warm skin) + glowing yellow eye
    tube(0.12, 0, 1.30, 0.24, 0, 1.50, 0.072, 0.062, 7, 4, 0.95);
    loftX([
      [0.18, 0, 1.52, 0.075, 0.075],
      [0.30, 0, 1.54, 0.062, 0.065],
      [0.44, 0, 1.51, 0.025, 0.030]
    ], 7, 4, 1.0);
    tube(0.24, 0, 1.46, 0.41, 0, 1.44, 0.042, 0.016, 6, 4, 0.9); // lower jaw
    // Fan of 6 dark head quills sweeping back from skull!
    for (let q = 0; q < 6; q++) {
      const qz = 1.56 + q * 0.022;
      tube(0.22 - q * 0.02, (q % 2 ? 0.02 : -0.02), qz, -0.06 - q * 0.02, (q - 2.5) * 0.02, qz + 0.10, 0.012, 0.002, 4, 1, 1.0, false);
    }
    // Lean sinewy arms (right weapon arm, left shield-gauntlet arm)
    tube(0.12, -0.20, 1.24, 0.24, -0.28, 1.06, 0.048, 0.040, 6, 4, 0.94);
    tube(0.24, -0.28, 1.06, 0.40, -0.22, 1.12, 0.040, 0.035, 6, 4, 0.96);
    tube(0.12,  0.20, 1.24, 0.28,  0.27, 1.08, 0.048, 0.042, 6, 4, 0.94);
    // Metallic shield-emitter gauntlet boss on left forearm
    box(0.35, 0.29, 1.08, 0.05, 0.09, 0.12, 6, 1.0, 0.1, 0.22);
    ranges.jackal = end(s);
  }

  // 2b. JACKAL CURVED DISH ENERGY SHIELD (Jackal.png: curved oval dome w/ firing notch!)
  {
    const s = begin();
    const SEGS = 14, RINGS = 3;
    const cx = 0.22, cy = 0.26, cz = 1.08;
    for (let r = 0; r < RINGS; r++) {
      const f0 = r / RINGS, f1 = (r + 1) / RINGS;
      for (let i = 0; i < SEGS; i++) {
        const a0 = (i / SEGS) * Math.PI * 2;
        const a1 = ((i + 1) / SEGS) * Math.PI * 2;
        // Side firing cutout notch facing right (-Y local = weapon side, angle ~ -pi/2)
        const notch0 = (Math.sin(a0) < -0.75 && f1 > 0.55) ? 0.62 : 1.0;
        const notch1 = (Math.sin(a1) < -0.75 && f1 > 0.55) ? 0.62 : 1.0;
        const pt = (f, a, n) => {
          const radY = 0.46 * f * n;
          const radZ = 0.62 * f * n;
          const dome = 0.16 * (1.0 - f * f * 0.85);
          // Rotate slight +16 deg yaw around Z toward front-left
          const ly = Math.cos(a) * radY;
          const lx = dome - ly * 0.28;
          return [cx + lx, cy + ly * 0.95, cz + Math.sin(a) * radZ];
        };
        if (r === 0) {
          tri([cx + 0.16, cy, cz], pt(f1, a0, notch0), pt(f1, a1, notch1), 5, 1.0);
        } else {
          quad(pt(f0, a0, 1.0), pt(f1, a0, notch0), pt(f1, a1, notch1), pt(f0, a1, 1.0), 5, 1.0);
        }
      }
    }
    ranges.jackalShield = end(s);
  }

  // ===========================================================================
  // 3. ELITE / ZEALOT (2.6m — Elite.png: digitigrade cloven boots, pointed thigh
  //    plates, hex undersuit, V-chest cuirass, tall finned pauldrons, swept twin-fin helmet)
  // ===========================================================================
  {
    const s = begin();
    // Digitigrade legs + two-toed armored hooves + pointed sweeping thigh armor (Elite.png)
    for (const sy of [-0.21, 0.21]) {
      // Swept pointed thigh armor plate
      loftX([
        [-0.04, sy, 1.24, 0.12, 0.13],
        [ 0.09, sy * 1.06, 0.94, 0.11, 0.12],
        [ 0.18, sy * 1.08, 0.68, 0.04, 0.05]
      ], 7, 6, 1.0);
      // Reverse hock dark hex undersuit
      tube(0.08, sy * 1.04, 0.82, -0.10, sy * 1.02, 0.48, 0.085, 0.075, 7, 1, 0.86);
      // Armored lower greave + two-toed cloven boot
      tube(-0.10, sy * 1.02, 0.48, 0.06, sy * 1.02, 0.12, 0.092, 0.11, 7, 6, 0.94);
      box(0.14, sy * 1.02 - 0.045, 0.06, 0.11, 0.038, 0.055, 6, 0.9, 0.1, 0, 0.75);
      box(0.14, sy * 1.02 + 0.045, 0.06, 0.11, 0.038, 0.055, 6, 0.9, 0.1, 0, 0.75);
    }
    // Narrow armored waist + broad sculpted V-shaped chest cuirass
    tube(-0.02, 0, 1.18, 0.02, 0, 1.46, 0.15, 0.18, 8, 1, 0.88);
    loftX([
      [-0.08, 0, 1.44, 0.22, 0.18],
      [ 0.06, 0, 1.72, 0.31, 0.24],
      [ 0.08, 0, 1.96, 0.25, 0.18]
    ], 8, 6, 1.0);
    // Tall angled vertical-fin shoulder pauldrons & contoured forearm gauntlets!
    for (const sy of [-1, 1]) {
      box(0.04, sy * 0.38, 1.88, 0.15, 0.08, 0.22, 6, 1.0, -0.12, sy * -0.18, 0.55);
      box(-0.04, sy * 0.41, 2.08, 0.11, 0.03, 0.16, 6, 1.0, -0.28, sy * -0.15, 0.35); // tall dorsal pauldron fin!
      tube(0.05, sy * 0.34, 1.80, 0.18, sy * 0.38, 1.50, 0.075, 0.068, 7, 1, 0.9);
      tube(0.18, sy * 0.38, 1.50, 0.36, sy * 0.27, 1.44, 0.082, 0.065, 7, 6, 0.98);
    }
    // Muscular forward-leaning neck + Swept Twin-Crest Helmet + Mandible guards
    tube(0.06, 0, 1.94, 0.20, 0, 2.22, 0.115, 0.10, 7, 1, 0.92);
    loftX([
      [-0.14, 0, 2.46, 0.05, 0.05], // swept rear helmet crest tip!
      [ 0.06, 0, 2.38, 0.14, 0.13],
      [ 0.24, 0, 2.32, 0.13, 0.12],
      [ 0.39, 0, 2.25, 0.07, 0.06]  // brow beak
    ], 8, 6, 1.0);
    // Glowing eyes & twin armored mandible cheek guards
    box(0.35, 0, 2.22, 0.05, 0.095, 0.025, 3, 1.0);
    for (const sy of [-0.08, 0.08]) {
      tube(0.24, sy * 1.3, 2.18, 0.38, sy * 0.9, 2.13, 0.032, 0.020, 5, 6, 0.95);
    }
    ranges.elite = end(s);
  }

  // ===========================================================================
  // 4. HUNTER / GOLIATH (3.5m — Hunter.png: dark navy-blue domed carapace, exposed
  //    orange worm-flesh neck/waist/back weak-point, 4 tall angled back spines,
  //    massive slotted dark-steel shield, 4-claw glowing lime-green fuel-rod cannon!)
  // ===========================================================================
  {
    const s = begin();
    // Massive elephantine armored legs & wide boots
    for (const sy of [-0.38, 0.38]) {
      tube(-0.04, sy, 1.20,  0.04, sy * 1.05, 0.62, 0.22, 0.19, 8, 6, 0.9);
      tube( 0.04, sy * 1.05, 0.62, 0.06, sy * 1.05, 0.16, 0.21, 0.24, 8, 6, 0.92);
      box(0.12, sy * 1.05, 0.10, 0.28, 0.22, 0.10, 6, 0.85, 0, 0, 0.85);
    }
    // Exposed orange worm-flesh abdomen & LARGE EXPOSED DORSAL BACK WEAK POINT (tag = 4!)
    tube(-0.04, 0, 1.15, 0.04, 0, 1.65, 0.38, 0.44, 10, 4, 0.95);
    loftX([
      [-0.54, 0, 1.88, 0.10, 0.12],
      [-0.44, 0, 1.94, 0.36, 0.38],
      [-0.22, 0, 1.96, 0.42, 0.40]
    ], 10, 4, 1.0);
    // Colossal hunched dark navy-blue armored chest & domed shoulder cowling (tag 6)
    loftX([
      [-0.20, 0, 1.62, 0.56, 0.42],
      [ 0.12, 0, 2.08, 0.66, 0.52],
      [ 0.36, 0, 2.38, 0.48, 0.38],
      [ 0.52, 0, 2.32, 0.24, 0.22]
    ], 10, 6, 1.0);
    // Forward-hunched curved visorless predator head + glowing lime-green eyes + orange neck colony
    tube(0.36, 0, 2.18, 0.52, 0, 2.22, 0.18, 0.16, 8, 4, 0.9);
    loftX([
      [0.34, 0, 2.54, 0.17, 0.18],
      [0.54, 0, 2.42, 0.18, 0.16],
      [0.68, 0, 2.24, 0.09, 0.08]
    ], 8, 6, 1.0);
    box(0.60, -0.11, 2.32, 0.04, 0.04, 0.025, 3, 1.0);
    box(0.60,  0.11, 2.32, 0.04, 0.04, 0.025, 3, 1.0);

    // 4 Tall Swept Dorsal Spines rising to 3.50m from armored shoulder sockets!
    const spineDefs = [
      [-0.18, -0.34, 2.36, -0.62, -0.52, 3.48],
      [-0.26, -0.20, 2.30, -0.68, -0.32, 3.32],
      [-0.18,  0.34, 2.36, -0.62,  0.52, 3.48],
      [-0.26,  0.20, 2.30, -0.68,  0.32, 3.32]
    ];
    for (const [x0, y0, z0, x1, y1, z1] of spineDefs) {
      tube(x0, y0, z0, x0 + (x1 - x0) * 0.18, y0 + (y1 - y0) * 0.18, z0 + (z1 - z0) * 0.18, 0.085, 0.075, 6, 1, 0.9);
      tube(x0 + (x1 - x0) * 0.18, y0 + (y1 - y0) * 0.18, z0 + (z1 - z0) * 0.18, x1, y1, z1, 0.082, 0.012, 6, 6, 1.0);
    }

    // Massive Jagged Dark-Steel Left-Arm Slab Shield w/ twin horizontal prong cutout (Hunter.png!)
    tube(0.18, 0.58, 2.05, 0.42, 0.72, 1.72, 0.19, 0.17, 7, 4, 0.9);
    // Upper & Lower jagged shield wings leaving central horizontal firing/viewing slot!
    box(0.56, 0.76, 2.08, 0.68, 0.09, 0.36, 2, 1.0, 0.14, 0.36, 0.82);
    box(0.56, 0.76, 1.36, 0.66, 0.09, 0.34, 2, 0.96, 0.14, 0.36, 0.85);
    box(0.22, 0.86, 1.72, 0.34, 0.10, 0.68, 2, 0.98, 0.14, 0.36); // solid rear shield spine

    // Heavy Right-Arm Fuel Rod Assault Cannon + Glowing Lime-Green Core & 4 Claws!
    tube(0.18, -0.58, 2.05, 0.44, -0.68, 1.78, 0.18, 0.20, 7, 4, 0.9);
    tube(0.40, -0.68, 1.78, 0.92, -0.64, 1.74, 0.25, 0.23, 9, 2, 1.0);
    tube(0.88, -0.64, 1.74, 1.04, -0.63, 1.73, 0.14, 0.13, 8, 3, 1.0); // glowing green muzzle core!
    for (let c = 0; c < 4; c++) {
      const ca = (c + 0.5) * Math.PI * 0.5;
      const cyOff = Math.cos(ca) * 0.21, czOff = Math.sin(ca) * 0.21;
      tube(0.88, -0.64 + cyOff, 1.74 + czOff, 1.18, -0.63 + cyOff * 0.78, 1.73 + czOff * 0.78, 0.062, 0.025, 5, c % 2 === 0 ? 3 : 2, 1.0);
    }
    ranges.hunter = end(s);
  }

  // ===========================================================================
  // 5. GHOST / VIPER SKIFF (Ghost.png: smooth bulbous curved violet dome, swept
  //    crescent wings, side turbine drums, twin dark plasma cannons, contoured saddle)
  // ===========================================================================
  {
    const s = begin();
    // Bulbous curved purple central cowling dome (tag 6 iridescent hex carapace!)
    loftX([
      [ 1.58, 0, 0.66, 0.16, 0.10],
      [ 1.25, 0, 0.84, 0.42, 0.24],
      [ 0.72, 0, 1.06, 0.56, 0.34],
      [ 0.12, 0, 1.14, 0.52, 0.32],
      [-0.36, 0, 1.06, 0.40, 0.24]
    ], 12, 6, 1.0);
    // Top recessed metallic spine radiator channel
    tube(0.95, 0, 1.16, -0.15, 0, 1.24, 0.085, 0.095, 7, 2, 0.95);
    // Swept Crescent Left & Right Hover Wings with pointed wingtips!
    for (const sy of [-1, 1]) {
      loftX([
        [ 0.68, sy * 0.52, 0.80, 0.22, 0.20],
        [ 0.46, sy * 0.96, 0.80, 0.26, 0.19],
        [ 0.10, sy * 1.34, 0.74, 0.22, 0.15],
        [-0.38, sy * 1.54, 0.60, 0.05, 0.06]
      ], 8, 6, 1.0);
      // Side turbine engine drum + Twin Forward Dark-Metal Plasma Cannons
      tube(-0.18, sy * 0.50, 0.74, -0.18, sy * 0.78, 0.74, 0.24, 0.21, 9, 2, 0.92);
      box(1.24, sy * 0.35, 0.72, 0.42, 0.085, 0.095, 2, 1.0, -0.06);
      tube(1.52, sy * 0.35, 0.70, 1.72, sy * 0.35, 0.69, 0.038, 0.032, 6, 3, 1.0);
    }
    // Glowing underside cyan anti-grav hover cushion
    tube(0.65, 0, 0.48, -0.10, 0, 0.48, 0.48, 0.42, 10, 3, 1.0, true, 1.5);
    // Contoured rear pilot saddle + curved purple tail fin shroud
    tube(-0.25, 0, 0.74, -1.05, 0, 0.72, 0.26, 0.22, 8, 1, 0.88);
    loftX([
      [-0.85, 0, 0.84, 0.30, 0.22],
      [-1.22, 0, 1.02, 0.34, 0.28],
      [-1.54, 0, 0.96, 0.20, 0.18]
    ], 9, 6, 0.98);
    box(-1.08, 0, 0.98, 0.16, 0.24, 0.24, 1, 0.9, -0.28); // padded seat backrest
    ranges.ghost = end(s);
  }

  // ===========================================================================
  // 6. GUNGOOSE / BADGER ATV (Gungoose.png: 4 round lugged tires, olive rims,
  //    tubular front brush-guard, twin hood gun pods w/ carry handles, tall seat)
  // ===========================================================================
  {
    const s = begin();
    // 4 Round Knobby Off-Road Tires + Olive Rims + Suspension A-arms & Red Shocks
    for (const wx of [-0.94, 0.96]) {
      for (const wy of [-0.72, 0.72]) {
        wheel(wx, wy, 0.40, 0.40, 0.17, 14, 1, 0);
        tube(wx * 0.75, 0, 0.56, wx, wy * 0.82, 0.40, 0.045, 0.038, 6, 2, 0.85);
      }
    }
    // Central chassis, metallic side drive drum, and sculpted olive fenders
    box(0.04, 0, 0.66, 1.08, 0.36, 0.18, 0, 0.95);
    tube(-0.22, -0.44, 0.62, -0.22, 0.44, 0.62, 0.20, 0.20, 10, 2, 0.92);
    loftX([
      [ 1.24, 0, 0.78, 0.44, 0.12],
      [ 0.82, 0, 0.96, 0.58, 0.18],
      [ 0.36, 0, 0.98, 0.46, 0.16]
    ], 8, 0, 1.0);
    // Twin Front-Mounted Quad-Barrel Gun Pods + Top Carry Handles (Gungoose.png signature!)
    for (const sy of [-0.38, 0.38]) {
      box(0.86, sy, 1.14, 0.34, 0.14, 0.14, 2, 1.0);
      tube(1.16, sy, 1.15, 1.44, sy, 1.15, 0.055, 0.048, 8, 2, 1.0); // protruding heavy muzzle!
      tube(0.72, sy, 1.28, 1.02, sy, 1.28, 0.018, 0.018, 5, 2, 1.0); // top carry handle rail
    }
    // Tubular Steel Front Brush-Guard Cage & Handlebars
    tube(1.36, -0.52, 0.78, 1.36,  0.52, 0.78, 0.024, 0.024, 6, 2, 1.0);
    tube(1.36, -0.52, 0.78, 0.68, -0.56, 0.94, 0.022, 0.022, 6, 2, 1.0);
    tube(1.36,  0.52, 0.78, 0.68,  0.56, 0.94, 0.022, 0.022, 6, 2, 1.0);
    tube(0.38, -0.38, 1.18, 0.38,  0.38, 1.18, 0.022, 0.022, 6, 1, 1.0); // handlebars
    // Tall Contoured Driver Backrest Arch + Rear Passenger Seat + Side Ammo Boxes
    box(-0.14, 0, 0.88, 0.32, 0.24, 0.08, 1, 0.92); // driver saddle
    box(-0.42, 0, 1.26, 0.10, 0.24, 0.38, 0, 1.0, 0.16, 0, 0.72); // tall olive backrest arch
    box(-0.39, 0, 1.26, 0.08, 0.18, 0.30, 1, 0.95, 0.16);
    box(-0.82, 0, 1.08, 0.34, 0.22, 0.12, 0, 0.98); // rear passenger deck
    box(-0.82, 0, 1.20, 0.26, 0.18, 0.05, 1, 0.95); // passenger pad
    for (const sy of [-0.42, 0.42]) {
      box(-0.56, sy, 0.96, 0.18, 0.10, 0.14, 2, 0.94); // side ammo panniers
    }
    ranges.gungoose = end(s);
  }

  // ===========================================================================
  // 7. HARBINGER / PHANTOM DROPSHIP (Curved twin-boom alien troop carrier)
  // ===========================================================================
  {
    const s = begin();
    loftX([
      [ 8.8, 0, -0.5, 0.8, 0.5],
      [ 5.4, 0,  0.2, 2.5, 1.2],
      [ 0.5, 0,  0.6, 3.4, 1.5],
      [-5.5, 0,  0.4, 2.6, 1.2],
      [-8.4, 0,  0.1, 1.2, 0.6]
    ], 10, 6, 1.0);
    for (const sy of [-1, 1]) {
      loftX([
        [ 3.8, sy * 3.1, -0.3, 0.7, 0.5],
        [-0.8, sy * 4.2, -0.1, 1.3, 0.9],
        [-6.8, sy * 3.6,  0.2, 0.6, 0.5]
      ], 8, 6, 0.96);
    }
    tube(1.8, 0, -1.45, -1.8, 0, -1.45, 2.1, 2.1, 12, 3, 1.0); // glowing cyan gravity lift ring!
    ranges.phantom = end(s);
  }

  // ===========================================================================
  // 8. ALL 13 INDIVIDUAL WEAPON MODELS (wpn_0 .. wpn_12)
  // ===========================================================================

  // wpn_0: VULCAN AR-32 (Assault Rifle — Halo bullpup cowling, glowing ammo display, flashlight barrel)
  {
    const s = begin();
    loftX([
      [-0.28, 0, -0.02, 0.032, 0.058],
      [-0.02, 0,  0.01, 0.036, 0.056],
      [ 0.24, 0,  0.01, 0.032, 0.048],
      [ 0.36, 0, -0.01, 0.022, 0.028]
    ], 8, 0, 1.0);
    box(0.08, 0, 0.068, 0.14, 0.028, 0.024, 2, 1.0, -0.08, 0, 0.8); // electronics cowling
    box(0.00, 0, 0.092, 0.032, 0.022, 0.006, 3, 1.0);               // glowing cyan ammo counter!
    tube(0.32, 0, 0.005, 0.50, 0, 0.005, 0.015, 0.013, 8, 2, 1.0);  // barrel
    tube(0.24, 0, -0.032, 0.38, 0, -0.032, 0.016, 0.018, 8, 1, 0.9);// under-barrel tactical light
    box(-0.07, 0, -0.08, 0.034, 0.022, 0.062, 1, 0.9, 0.26);        // pistol grip
    box(-0.22, 0, -0.07, 0.045, 0.024, 0.045, 1, 0.88);             // bullpup magazine
    ranges.wpn_0 = end(s);
  }

  // wpn_1: KESTREL P-12 (Magnum — heavy brushed slide, smart-link handguard, tritium sights)
  {
    const s = begin();
    box( 0.05, 0,  0.028, 0.145, 0.023, 0.032, 0, 1.0);
    tube(0.18, 0,  0.034, 0.23,  0,     0.034, 0.012, 0.012, 8, 2, 1.0);
    box( 0.14, 0,  0.062, 0.048, 0.018, 0.015, 2, 1.0);             // top smart-link module
    box(-0.04, 0, -0.062, 0.035, 0.021, 0.068, 1, 0.9, 0.25);       // grip
    box( 0.04, 0, -0.026, 0.058, 0.016, 0.024, 1, 0.86);            // handguard
    box( 0.18, 0,  0.078, 0.007, 0.007, 0.005, 3, 1.0);             // front glowing sight
    ranges.wpn_1 = end(s);
  }

  // wpn_2: LANCE BR-3 (Battle Rifle.png — carry handle rail, 2x optical scope, vented forend)
  {
    const s = begin();
    box(-0.01, 0,  0.00,  0.30,  0.032, 0.044, 0, 1.0);             // receiver + bullpup stock
    box( 0.18, 0, -0.042, 0.13,  0.030, 0.024, 1, 0.92, 0.06);      // sculpted polymer forend
    // Signature elevated carry-handle arch + cylindrical 2x optic scope!
    box( 0.02, 0,  0.078, 0.13,  0.022, 0.014, 0, 1.0);
    box( 0.15, 0,  0.056, 0.025, 0.022, 0.026, 0, 1.0, -0.45);
    box(-0.10, 0,  0.056, 0.025, 0.022, 0.026, 0, 1.0,  0.45);
    tube(-0.05, 0, 0.112, 0.09,  0,     0.112, 0.020, 0.022, 10, 2, 1.0); // 2x scope tube
    tube( 0.09, 0, 0.112, 0.12,  0,     0.112, 0.024, 0.025, 10, 1, 1.0); // scope hood
    tube( 0.28, 0, 0.010, 0.52,  0,     0.010, 0.013, 0.012, 8, 2, 1.0);  // long barrel + flash hider
    box(-0.05, 0, -0.082, 0.034, 0.021, 0.062, 1, 0.9, 0.26);
    ranges.wpn_2 = end(s);
  }

  // wpn_3: BREACHER SG-8 (Shotgun.png — top barrel + under-tube + ribbed pump forend + full stock + green sight)
  {
    const s = begin();
    box( 0.06, 0,  0.022, 0.22,  0.028, 0.032, 0, 1.0);             // sleek receiver
    tube(0.26, 0,  0.034, 0.56,  0,     0.034, 0.016, 0.016, 8, 2, 1.0);  // 8-gauge barrel
    tube(0.18, 0, -0.002, 0.48,  0,    -0.002, 0.015, 0.015, 8, 2, 0.92); // under-barrel mag tube
    tube(0.16, 0, -0.020, 0.38,  0,    -0.020, 0.032, 0.030, 8, 1, 0.95); // ribbed pump grip!
    box(-0.24, 0, -0.018, 0.13,  0.026, 0.044, 1, 0.94, 0.12);      // angled tactical stock
    box(-0.08, 0, -0.075, 0.032, 0.021, 0.058, 1, 0.9, 0.28);
    box( 0.44, 0,  0.056, 0.010, 0.008, 0.008, 3, 1.0);             // glowing optic sight
    ranges.wpn_3 = end(s);
  }

  // wpn_4: LONGBOW SR-4 (Sniper Rifle.png — long barrel, rectangular muzzle brake, dual-bell NV scope, bipod)
  {
    const s = begin();
    box(-0.06, 0,  0.00,  0.25,  0.030, 0.044, 0, 1.0);
    tube(0.18, 0,  0.018, 0.72,  0,     0.018, 0.014, 0.012, 8, 2, 1.0);  // very long heavy barrel
    box( 0.75, 0,  0.018, 0.048, 0.022, 0.018, 2, 1.0);                   // rectangular muzzle brake!
    // Large Night-Vision Scope w/ orange accent band
    tube(-0.10, 0, 0.088, 0.14,  0,     0.088, 0.024, 0.028, 10, 2, 1.0);
    tube( 0.05, 0, 0.088, 0.07,  0,     0.088, 0.029, 0.029, 10, 7, 1.0); // orange collar!
    // Folded bipod legs + heavy box magazine
    tube( 0.22, -0.025, -0.015, 0.42, -0.032, -0.048, 0.009, 0.008, 5, 1, 0.9);
    tube( 0.22,  0.025, -0.015, 0.42,  0.032, -0.048, 0.009, 0.008, 5, 1, 0.9);
    box( 0.02, 0, -0.075, 0.055, 0.024, 0.045, 1, 0.9);
    box(-0.28, 0, -0.015, 0.09,  0.026, 0.052, 1, 0.94);
    ranges.wpn_4 = end(s);
  }

  // wpn_5: TITAN RL-2 (Rocket Launcher.png — twin side-by-side heavy tubes, center clamp housing, orange rings)
  {
    const s = begin();
    for (const sy of [-0.046, 0.046]) {
      tube(-0.38, sy, 0.055, 0.54, sy, 0.055, 0.042, 0.042, 10, 2, 1.0); // twin launch tubes!
      tube( 0.50, sy, 0.055, 0.53, sy, 0.055, 0.044, 0.044, 10, 7, 1.0); // orange muzzle bands!
    }
    box( 0.06, 0,  0.055, 0.12,  0.098, 0.062, 0, 1.0);                  // heavy center housing clamp
    box(-0.30, 0,  0.055, 0.06,  0.096, 0.058, 1, 0.95);                 // rear breech clamp
    tube(0.08, 0.07, 0.135, 0.20, 0.07, 0.135, 0.022, 0.024, 8, 1, 1.0); // side/top smart optic
    box( 0.02, 0, -0.035, 0.22,  0.026, 0.036, 1, 0.92);                 // lower trigger frame
    tube(0.28, 0, -0.02,  0.28,  0,    -0.11,  0.018, 0.016, 6, 1, 0.9); // forward vertical grip
    ranges.wpn_5 = end(s);
  }

  // wpn_6: STINGER SMG (SMG.png — compact PDW, forward vertical grip, side/top caseless mag, L-stock)
  {
    const s = begin();
    box( 0.06,  0.00,  0.025, 0.18,  0.026, 0.036, 0, 1.0);
    box( 0.02,  0.022, 0.036, 0.14,  0.018, 0.020, 2, 0.98);             // side-mounted caseless magazine
    tube(0.24,  0.00,  0.028, 0.32,  0.00,  0.028, 0.013, 0.013, 8, 2, 1.0);
    box( 0.18,  0.00, -0.055, 0.024, 0.018, 0.052, 1, 0.9, -0.18);       // angled front vertical foregrip!
    box(-0.02,  0.00, -0.065, 0.032, 0.020, 0.062, 1, 0.9,  0.22);       // main grip
    box(-0.20,  0.00,  0.020, 0.10,  0.020, 0.022, 1, 0.92);             // L-shaped telescoping stock
    box(-0.27,  0.00, -0.035, 0.035, 0.020, 0.058, 1, 0.92);
    ranges.wpn_6 = end(s);
  }

  // wpn_7: ION PISTOL (Plasma Pistol.png — curved C-jaw alien pistol, green tip glow, gold energy vents)
  {
    const s = begin();
    loftX([
      [-0.08, 0, 0.06, 0.034, 0.034],
      [ 0.08, 0, 0.07, 0.038, 0.036],
      [ 0.24, 0, 0.05, 0.026, 0.026]
    ], 8, 6, 1.0); // upper curved jaw
    loftX([
      [ 0.02, 0, -0.09, 0.032, 0.028],
      [ 0.14, 0, -0.06, 0.028, 0.024],
      [ 0.23, 0, -0.02, 0.020, 0.020]
    ], 8, 6, 0.96); // lower curved jaw
    box( 0.04, 0, -0.01, 0.036, 0.028, 0.062, 7, 1.0, 0.22); // central yellow-gold vent bridge!
    tube(-0.08, 0, 0.05, -0.14, 0, -0.08, 0.024, 0.020, 6, 1, 0.92); // curved rear knuckle bow
    tube( 0.23, 0, 0.015, 0.25, 0,  0.015, 0.018, 0.018, 6, 3, 1.0); // glowing green plasma core!
    ranges.wpn_7 = end(s);
  }

  // wpn_8: ARC RIFLE (Plasma Rifle.png — iconic symmetrical upper & lower curved blue-violet fins + cyan core)
  {
    const s = begin();
    // Upper longer curved fin cowling
    loftX([
      [-0.22, 0, 0.075, 0.022, 0.024],
      [ 0.04, 0, 0.085, 0.046, 0.044],
      [ 0.26, 0, 0.072, 0.042, 0.040],
      [ 0.38, 0, 0.045, 0.022, 0.024]
    ], 9, 6, 1.0);
    // Lower symmetrical curved fin cowling
    loftX([
      [-0.14, 0, -0.085, 0.024, 0.024],
      [ 0.08, 0, -0.082, 0.044, 0.038],
      [ 0.26, 0, -0.068, 0.040, 0.036],
      [ 0.37, 0, -0.042, 0.020, 0.022]
    ], 9, 6, 0.96);
    box(0.04, 0, 0.00, 0.045, 0.026, 0.065, 1, 0.92);                 // central ribbed grip
    box(0.18, 0, 0.065, 0.075, 0.049, 0.016, 3, 1.0);                 // glowing cyan diamond side vents!
    tube(0.36, 0, -0.03, 0.36, 0, 0.03, 0.014, 0.014, 6, 3, 1.0);     // front plasma arc!
    ranges.wpn_8 = end(s);
  }

  // wpn_9: SHARD CARBINE (Carbine.png — plum/pewter alien rifle, skeleton stock, top purple optic, long green-core rail)
  {
    const s = begin();
    box(-0.16, 0,  0.00,  0.16,  0.024, 0.046, 2, 0.96);              // brushed pewter skeleton stock
    box(-0.16, 0,  0.048, 0.15,  0.028, 0.014, 6, 1.0);               // upper plum cheek-piece
    loftX([
      [-0.02, 0, 0.078, 0.026, 0.022],
      [ 0.10, 0, 0.072, 0.028, 0.024],
      [ 0.18, 0, 0.056, 0.020, 0.016]
    ], 7, 6, 1.0);                                                       // top purple optic pod!
    tube(0.06, 0,  0.018, 0.62,  0,     0.018, 0.022, 0.011, 8, 2, 1.0); // long tapered rail barrel
    box( 0.22, 0,  0.018, 0.16,  0.025, 0.008, 3, 1.0);               // glowing green rail strip!
    loftX([
      [-0.08, 0, -0.058, 0.024, 0.018],
      [ 0.16, 0, -0.038, 0.026, 0.020],
      [ 0.36, 0, -0.018, 0.014, 0.012]
    ], 7, 6, 0.95);                                                      // sweeping lower purple handguard
    ranges.wpn_9 = end(s);
  }

  // wpn_10: SHARDCASTER (Needler.png — curved blue-violet shell + 10 glowing pink crystalline dorsal needles!)
  {
    const s = begin();
    loftX([
      [-0.12, 0, 0.055, 0.038, 0.032],
      [ 0.06, 0, 0.065, 0.052, 0.044],
      [ 0.22, 0, 0.035, 0.040, 0.032]
    ], 9, 6, 1.0);                                                       // curved upper carapace
    loftX([
      [-0.14, 0, -0.075, 0.030, 0.022],
      [ 0.08, 0, -0.078, 0.036, 0.026],
      [ 0.24, 0, -0.032, 0.026, 0.020]
    ], 8, 6, 0.95);                                                      // lower curved jaw guard
    box(0.28, 0,  0.024, 0.055, 0.018, 0.012, 2, 1.0);                // twin metallic muzzle fangs
    box(0.28, 0, -0.020, 0.055, 0.018, 0.012, 2, 1.0);
    box(0.02, 0, -0.010, 0.035, 0.022, 0.055, 1, 0.9);                // open-ring grip
    // 10 Protruding Glowing Pink-Magenta Crystalline Needles!
    for (let n = 0; n < 10; n++) {
      const nx = -0.06 + (n >> 1) * 0.055;
      const ny = (n & 1) ? 0.022 : -0.022;
      tube(nx, ny, 0.08, nx - 0.055, ny * 1.45, 0.21 + (n % 3) * 0.02, 0.011, 0.0015, 5, 3, 1.0, false);
    }
    ranges.wpn_10 = end(s);
  }

  // wpn_11: PHASE BLADE (Energy Sword.png — curved metallic cross-hilt + twin sweeping forked cyan plasma blades!)
  {
    const s = begin();
    // Curved metallic lateral hilt gripped in fist
    tube(0.00, 0, -0.09, 0.00, 0, 0.09, 0.024, 0.024, 8, 2, 1.0);
    box( 0.04, 0,  0.10, 0.055, 0.022, 0.020, 2, 1.0, -0.25);
    box( 0.04, 0, -0.10, 0.055, 0.022, 0.020, 2, 1.0,  0.25);
    // Twin Sweeping Glowing Cyan Energy Blades (tag 3/5 bright emissive!)
    for (const sz of [-1, 1]) {
      loftX([
        [0.08, 0, sz * 0.11, 0.012, 0.042],
        [0.24, 0, sz * 0.08, 0.010, 0.048],
        [0.52, 0, sz * 0.045, 0.007, 0.028],
        [0.82, 0, sz * 0.024, 0.002, 0.004]
      ], 6, 3, 1.0);
    }
    ranges.wpn_11 = end(s);
  }

  // wpn_12: CORE CANNON (Fuel Rod Gun.png — heavy gold-ochre curved alien cannon + rear glowing green fuel drum)
  {
    const s = begin();
    loftX([
      [-0.36, 0,  0.075, 0.055, 0.048],
      [-0.04, 0,  0.095, 0.068, 0.056],
      [ 0.28, 0,  0.068, 0.054, 0.042],
      [ 0.52, 0,  0.048, 0.032, 0.024]
    ], 9, 7, 1.0);                                                       // bulbous gold upper cowling
    loftX([
      [-0.06, 0, -0.095, 0.048, 0.042],
      [ 0.24, 0, -0.055, 0.046, 0.036],
      [ 0.48, 0, -0.035, 0.028, 0.020]
    ], 8, 7, 0.95);                                                      // lower gold cowling
    tube( 0.12, 0,  0.008, 0.50,  0,     0.008, 0.028, 0.026, 8, 2, 1.0); // recessed inner barrel
    tube(-0.42, 0,  0.015, -0.14, 0,     0.015, 0.044, 0.044, 9, 2, 0.96);// rear cylindrical fuel-rod magazine
    box(-0.28, 0,  0.015, 0.10,  0.047, 0.012, 3, 1.0);               // glowing green fuel-rod strips!
    box(-0.02, 0, -0.035, 0.045, 0.026, 0.058, 1, 0.9);
    ranges.wpn_12 = end(s);
  }

  // 9. ORDNANCE MESH (Round Frag/Plasma Grenade Sphere & Finned Rocket)
  {
    const s = begin();
    loftX([
      [-0.16, 0, 0, 0.045, 0.045],
      [ 0.00, 0, 0, 0.075, 0.075],
      [ 0.16, 0, 0, 0.035, 0.035]
    ], 8, 3, 1.0);
    ranges.ordnance = end(s);
  }

  return {
    vertices: new Float32Array(mb.v),
    indices: new Uint32Array(mb.idx),
    ranges
  };
}
