// Zero-allocation linear algebra, WebGPU Z-in-[0,1] projections, PRNG, and Halton sequences

export function createRng(seed) {
  let s = (seed >>> 0) || 0x12345678;
  return function rng() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function halton(index, base) {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

// Precomputed 16-sample Halton(2,3) jitter in [-0.5, +0.5] pixel units
export const HALTON_JITTER_X = new Float32Array(16);
export const HALTON_JITTER_Y = new Float32Array(16);
for (let i = 0; i < 16; i++) {
  HALTON_JITTER_X[i] = halton(i + 1, 2) - 0.5;
  HALTON_JITTER_Y[i] = halton(i + 1, 3) - 0.5;
}

export function mat4Identity(out) {
  out.fill(0);
  out[0] = 1; out[5] = 1; out[10] = 1; out[15] = 1;
  return out;
}

export function mat4Copy(out, a) {
  out.set(a);
  return out;
}

export function mat4Multiply(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  let b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3];
  out[0] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[4]; b1 = b[5]; b2 = b[6]; b3 = b[7];
  out[4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[5] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[6] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[7] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[8]; b1 = b[9]; b2 = b[10]; b3 = b[11];
  out[8]  = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[9]  = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[10] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[11] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;

  b0 = b[12]; b1 = b[13]; b2 = b[14]; b3 = b[15];
  out[12] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
  out[13] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
  out[14] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
  out[15] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  return out;
}

// Right-handed LookAt where world Up is (0, 0, 1) by default
export function mat4LookAt(out, eyeX, eyeY, eyeZ, targetX, targetY, targetZ, upX, upY, upZ) {
  let zx = eyeX - targetX;
  let zy = eyeY - targetY;
  let zz = eyeZ - targetZ;
  let len = Math.hypot(zx, zy, zz);
  if (len < 1e-8) { zx = 0; zy = -1; zz = 0; } else { zx /= len; zy /= len; zz /= len; }

  let xx = upY * zz - upZ * zy;
  let xy = upZ * zx - upX * zz;
  let xz = upX * zy - upY * zx;
  len = Math.hypot(xx, xy, xz);
  if (len < 1e-8) { xx = 1; xy = 0; xz = 0; } else { xx /= len; xy /= len; xz /= len; }

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx; out[1] = yx; out[2]  = zx; out[3]  = 0;
  out[4] = xy; out[5] = yy; out[6]  = zy; out[7]  = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eyeX + xy * eyeY + xz * eyeZ);
  out[13] = -(yx * eyeX + yy * eyeY + yz * eyeZ);
  out[14] = -(zx * eyeX + zy * eyeY + zz * eyeZ);
  out[15] = 1;
  return out;
}

// Right-handed Perspective with WebGPU depth range [0, 1] and optional NDC sub-pixel jitter
export function mat4PerspectiveZO(out, fovYRad, aspect, near, far, jitterNdcX, jitterNdcY) {
  const f = 1.0 / Math.tan(fovYRad * 0.5);
  const nf = 1.0 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[8] = jitterNdcX;
  out[9] = jitterNdcY;
  out[10] = far * nf;
  out[11] = -1;
  out[14] = far * near * nf;
  return out;
}

// Right-handed Orthographic with WebGPU depth range [0, 1]
export function mat4OrthoZO(out, left, right, bottom, top, near, far) {
  const lr = 1 / (left - right);
  const bt = 1 / (bottom - top);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = -2 * lr;
  out[5] = -2 * bt;
  out[10] = nf;
  out[12] = (left + right) * lr;
  out[13] = (top + bottom) * bt;
  out[14] = near * nf;
  out[15] = 1;
  return out;
}

export function mat4Invert(out, a) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return mat4Identity(out);
  det = 1.0 / det;

  out[0]  = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1]  = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2]  = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3]  = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4]  = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5]  = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6]  = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7]  = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8]  = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9]  = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

// Stabilized, texel-snapped Directional Cascade Shadow Matrix (zero shadow swimming)
const _lightView = new Float32Array(16);
const _lightProj = new Float32Array(16);

export function computeStabilizedCascadeMatrix(
  outVP,
  camX, camY, camZ,
  fwdX, fwdY, fwdZ,
  sunDirX, sunDirY, sunDirZ,
  centerDist, radius, shadowRes
) {
  const cx = camX + fwdX * centerDist;
  const cy = camY + fwdY * centerDist;
  const cz = camZ + fwdZ * centerDist;

  // Build consistent light view basis around world origin so texel grid never rotates/drifts
  mat4LookAt(
    _lightView,
    sunDirX * 160.0, sunDirY * 160.0, sunDirZ * 160.0,
    0.0, 0.0, 0.0,
    0.0, 0.0, 1.0
  );

  // Transform cascade sphere center into light view space
  const lx = _lightView[0] * cx + _lightView[4] * cy + _lightView[8] * cz + _lightView[12];
  const ly = _lightView[1] * cx + _lightView[5] * cy + _lightView[9] * cz + _lightView[13];

  // Snap light-space XY bounds to exact shadow-map texel increments!
  const worldUnitsPerTexel = (radius * 2.0) / shadowRes;
  const snappedLx = Math.floor(lx / worldUnitsPerTexel) * worldUnitsPerTexel;
  const snappedLy = Math.floor(ly / worldUnitsPerTexel) * worldUnitsPerTexel;

  const left = snappedLx - radius;
  const right = snappedLx + radius;
  const bottom = snappedLy - radius;
  const top = snappedLy + radius;

  // Deep Z range so tall distant western cliffs / obelisk cast long 12-deg shadows cleanly
  mat4OrthoZO(_lightProj, left, right, bottom, top, 10.0, 340.0);
  mat4Multiply(outVP, _lightProj, _lightView);
  return outVP;
}

// Smooth Catmull-Rom interpolation into outPos [x, y, z] (zero allocations)
export function evalCatmullRom3(out3, ptsFlat, count, tNorm) {
  const scaled = tNorm * count;
  const seg = Math.floor(scaled) % count;
  const u = scaled - Math.floor(scaled);
  const i0 = ((seg - 1 + count) % count) * 3;
  const i1 = (seg % count) * 3;
  const i2 = ((seg + 1) % count) * 3;
  const i3 = ((seg + 2) % count) * 3;

  const u2 = u * u;
  const u3 = u2 * u;
  for (let k = 0; k < 3; k++) {
    const p0 = ptsFlat[i0 + k];
    const p1 = ptsFlat[i1 + k];
    const p2 = ptsFlat[i2 + k];
    const p3 = ptsFlat[i3 + k];
    out3[k] = 0.5 * (
      (2 * p1) +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3
    );
  }
  return out3;
}
