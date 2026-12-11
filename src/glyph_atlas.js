// Startup Procedural Glyph & Vector HUD Icon Atlas Generator (Zero external font/image files, zero per-frame JS allocations)

const CHARSET = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~';

export function createGlyphAtlas(device) {
  const SCALE = 2;
  const W = 1024, H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);

  ctx.clearRect(0, 0, W, H);

  // 1. Solid white block at [0..14, 0..14] for rectangles, bars, lines, ticks
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 14, 14);

  // 2. Rasterize geometric thin sans-serif glyphs (Doc Section 7)
  const fontPx = 34;
  ctx.font = `500 ${fontPx}px "Segoe UI", "Inter", -apple-system, Roboto, Helvetica, Arial, sans-serif`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff';

  const glyphs = new Map();
  let penX = 20;
  let penY = 4;
  const rowH = 44;

  for (let i = 0; i < CHARSET.length; i++) {
    const ch = CHARSET[i];
    const code = ch.charCodeAt(0);
    const m = ctx.measureText(ch);
    const adv = Math.max(8, Math.ceil(m.width));
    const gw = adv + 4;

    if (penX + gw >= W / SCALE - 2) {
      penX = 4;
      penY += rowH;
    }

    ctx.fillText(ch, penX + 2, penY + 2);
    glyphs.set(code, {
      u0: (penX * SCALE + 1) / W,
      v0: (penY * SCALE + 1) / H,
      u1: (penX * SCALE + (3 + adv) * SCALE) / W,
      v1: (penY * SCALE + (1 + rowH - 4) * SCALE) / H,
      w: adv + 2,
      h: rowH - 4,
      advance: adv
    });

    penX += gw + 3;
  }

  // 3. Procedural Anti-Aliased Vector HUD Sprites in bottom region (Y = 360..508)
  // A) Filled Circle (64x64 at 12, 380)
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(44, 412, 29, 0, Math.PI * 2);
  ctx.fill();

  // B) Crisp 150px-scale Thin Ring (128x128 at 96, 368, ring radius 58, strokeWidth 3.2)
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(160, 432, 58, 0, Math.PI * 2);
  ctx.stroke();

  // C) Upward Vehicle Triangle (32x32 at 244, 396)
  ctx.beginPath();
  ctx.moveTo(260, 399);
  ctx.lineTo(273, 424);
  ctx.lineTo(247, 424);
  ctx.closePath();
  ctx.fill();

  // D) Frag Grenade Icon (32x32 at 292, 396)
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(299, 404, 18, 21, 6) : ctx.rect(299, 404, 18, 21);
  ctx.fill();
  ctx.fillRect(305, 398, 6, 5);

  // E) Plasma Grenade Icon (32x32 at 340, 396 — glowing star/orb silhouette)
  ctx.beginPath();
  ctx.arc(356, 413, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(356, 413, 13, 0, Math.PI * 2);
  ctx.stroke();

  const sprites = {
    circleFill: [12 * SCALE / W, 380 * SCALE / H, 76 * SCALE / W, 444 * SCALE / H],
    circleRing: [96 * SCALE / W, 368 * SCALE / H, 224 * SCALE / W, 496 * SCALE / H],
    triangle:   [244 * SCALE / W, 396 * SCALE / H, 276 * SCALE / W, 428 * SCALE / H],
    fragIcon:   [292 * SCALE / W, 396 * SCALE / H, 324 * SCALE / W, 428 * SCALE / H],
    plasmaIcon: [340 * SCALE / W, 396 * SCALE / H, 372 * SCALE / W, 428 * SCALE / H]
  };

  const asciiTable = new Float32Array(128 * 7);
  for (const [code, g] of glyphs.entries()) {
    if (code < 128) {
      const o = code * 7;
      asciiTable[o]     = g.u0;
      asciiTable[o + 1] = g.v0;
      asciiTable[o + 2] = g.u1;
      asciiTable[o + 3] = g.v1;
      asciiTable[o + 4] = g.w;
      asciiTable[o + 5] = g.h;
      asciiTable[o + 6] = g.advance;
    }
  }

  const imgData = ctx.getImageData(0, 0, W, H);
  const texture = device.createTexture({
    size: [W, H, 1],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  });
  device.queue.writeTexture(
    { texture },
    imgData.data,
    { bytesPerRow: W * 4, rowsPerImage: H },
    [W, H, 1]
  );

  return { texture, asciiTable, sprites, baseHeight: 40, whiteUV: [4 * SCALE / W, 4 * SCALE / H] };
}

export const MAX_HUD_QUADS = 1536;

export class HudBatcher {
  constructor(atlas) {
    this.atlas = atlas;
    this.verts = new Float32Array(MAX_HUD_QUADS * 6 * 8);
    this.quadCount = 0;
    this.screenW = 1920;
    this.screenH = 1080;
  }

  begin(screenW, screenH) {
    this.quadCount = 0;
    this.screenW = screenW;
    this.screenH = screenH;
  }

  pushQuad(x0, y0, x1, y1, u0, v0, u1, v1, r, g, b, a) {
    if (this.quadCount >= MAX_HUD_QUADS) return;
    const sw = 2.0 / this.screenW;
    const sh = 2.0 / this.screenH;
    const nx0 = x0 * sw - 1.0;
    const nx1 = x1 * sw - 1.0;
    const ny0 = 1.0 - y0 * sh;
    const ny1 = 1.0 - y1 * sh;

    const arr = this.verts;
    let o = this.quadCount * 48;
    arr[o++] = nx0; arr[o++] = ny0; arr[o++] = u0; arr[o++] = v0; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    arr[o++] = nx1; arr[o++] = ny0; arr[o++] = u1; arr[o++] = v0; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    arr[o++] = nx1; arr[o++] = ny1; arr[o++] = u1; arr[o++] = v1; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;

    arr[o++] = nx0; arr[o++] = ny0; arr[o++] = u0; arr[o++] = v0; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    arr[o++] = nx1; arr[o++] = ny1; arr[o++] = u1; arr[o++] = v1; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    arr[o++] = nx0; arr[o++] = ny1; arr[o++] = u0; arr[o++] = v1; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    this.quadCount++;
  }

  // Arbitrary screen-space rotated quad centered at (cx, cy) with half-extents (hx, hy) and rotation angleRad
  pushRotatedQuad(cx, cy, hx, hy, angleRad, u0, v0, u1, v1, r, g, b, a) {
    if (this.quadCount >= MAX_HUD_QUADS) return;
    const c = Math.cos(angleRad), s = Math.sin(angleRad);
    const sw = 2.0 / this.screenW, sh = 2.0 / this.screenH;

    const x0 = (cx + (-hx * c - (-hy) * s)) * sw - 1.0;
    const y0 = 1.0 - (cy + (-hx * s + (-hy) * c)) * sh;
    const x1 = (cx + ( hx * c - (-hy) * s)) * sw - 1.0;
    const y1 = 1.0 - (cy + ( hx * s + (-hy) * c)) * sh;
    const x2 = (cx + ( hx * c - ( hy) * s)) * sw - 1.0;
    const y2 = 1.0 - (cy + ( hx * s + ( hy) * c)) * sh;
    const x3 = (cx + (-hx * c - ( hy) * s)) * sw - 1.0;
    const y3 = 1.0 - (cy + (-hx * s + ( hy) * c)) * sh;

    const arr = this.verts;
    let o = this.quadCount * 48;
    arr[o++] = x0; arr[o++] = y0; arr[o++] = u0; arr[o++] = v0; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    arr[o++] = x1; arr[o++] = y1; arr[o++] = u1; arr[o++] = v0; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    arr[o++] = x2; arr[o++] = y2; arr[o++] = u1; arr[o++] = v1; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;

    arr[o++] = x0; arr[o++] = y0; arr[o++] = u0; arr[o++] = v0; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    arr[o++] = x2; arr[o++] = y2; arr[o++] = u1; arr[o++] = v1; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    arr[o++] = x3; arr[o++] = y3; arr[o++] = u0; arr[o++] = v1; arr[o++] = r; arr[o++] = g; arr[o++] = b; arr[o++] = a;
    this.quadCount++;
  }

  drawRect(x, y, w, h, r, g, b, a) {
    const wu = this.atlas.whiteUV[0], wv = this.atlas.whiteUV[1];
    this.pushQuad(x, y, x + w, y + h, wu, wv, wu, wv, r, g, b, a);
  }

  drawSprite(name, cx, cy, halfW, halfH, r, g, b, a, rotRad = 0) {
    const uv = this.atlas.sprites[name];
    if (rotRad === 0) {
      this.pushQuad(cx - halfW, cy - halfH, cx + halfW, cy + halfH, uv[0], uv[1], uv[2], uv[3], r, g, b, a);
    } else {
      this.pushRotatedQuad(cx, cy, halfW, halfH, rotRad, uv[0], uv[1], uv[2], uv[3], r, g, b, a);
    }
  }

  measureText(str, sizePx, letterSpacing = 1.5) {
    const scale = sizePx / 32.0;
    const tbl = this.atlas.asciiTable;
    let w = 0;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c >= 32 && c < 128) w += tbl[c * 7 + 6] * scale + letterSpacing;
    }
    return Math.max(0, w - letterSpacing);
  }

  drawText(str, x, y, sizePx, r, g, b, a, letterSpacing = 1.5) {
    const scale = sizePx / 32.0;
    const tbl = this.atlas.asciiTable;
    let cx = x;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c >= 32 && c < 128) {
        const o = c * 7;
        const gw = tbl[o + 4] * scale;
        const gh = tbl[o + 5] * scale;
        if (c > 32) {
          this.pushQuad(cx, y, cx + gw, y + gh, tbl[o], tbl[o + 1], tbl[o + 2], tbl[o + 3], r, g, b, a);
        }
        cx += tbl[o + 6] * scale + letterSpacing;
      }
    }
    return cx - x;
  }

  drawUint(val, digits, x, y, sizePx, r, g, b, a) {
    const scale = sizePx / 32.0;
    const tbl = this.atlas.asciiTable;
    let n = Math.max(0, val | 0);
    let len = 1;
    let tmp = n;
    while (tmp >= 10) { tmp = (tmp / 10) | 0; len++; }
    const total = Math.max(digits, len);
    const adv0 = tbl[48 * 7 + 6] * scale + 1.5;
    let rightX = x + (total - 1) * adv0;
    for (let d = 0; d < total; d++) {
      const digit = n % 10;
      n = (n / 10) | 0;
      const o = (48 + digit) * 7;
      this.pushQuad(
        rightX, y,
        rightX + tbl[o + 4] * scale, y + tbl[o + 5] * scale,
        tbl[o], tbl[o + 1], tbl[o + 2], tbl[o + 3],
        r, g, b, a
      );
      rightX -= adv0;
    }
    return total * adv0;
  }
}
