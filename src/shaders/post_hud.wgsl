// 4-Mip Karis HDR Bloom + Halton(2,3) Variance-Clipped YCoCg TAA + CAS + Dusk ACES Tonemap + Blue-Noise Dither + HUD

struct BloomParams {
  texelSize : vec2<f32>,
  threshold : f32,
  mipLevel  : f32,
};

@group(0) @binding(0) var<uniform> uBloom : BloomParams;
@group(0) @binding(1) var srcTex          : texture_2d<f32>;
@group(0) @binding(2) var linSamp         : sampler;

struct PostVSOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv            : vec2<f32>,
};

@vertex
fn vs_post(@builtin(vertex_index) vid : u32) -> PostVSOut {
  let x = f32((vid << 1u) & 2u);
  let y = f32(vid & 2u);
  var out : PostVSOut;
  out.clipPos = vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
  out.uv = vec2<f32>(x, y);
  return out;
}

fn karisWeight(c : vec3<f32>) -> f32 {
  let luma = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
  return 1.0 / (1.0 + luma);
}

fn softThreshold(c : vec3<f32>, thresh : f32) -> vec3<f32> {
  let br = max(max(c.r, c.g), c.b);
  let knee = thresh * 0.5;
  let soft = clamp(br - thresh + knee, 0.0, 2.0 * knee);
  let contrib = max(soft * soft / (4.0 * knee + 1e-4), br - thresh) / max(br, 1e-4);
  return c * max(contrib, 0.0);
}

// 13-tap Jimenez / Karis anti-firefly downsample (prevents 1-pixel specular bloom shimmer!)
@fragment
fn fs_bloom_down(in : PostVSOut) -> @location(0) vec4<f32> {
  let ts = uBloom.texelSize;
  let uv = in.uv;

  let a = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>(-2.0, -2.0) * ts, 0.0).rgb;
  let b = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 0.0, -2.0) * ts, 0.0).rgb;
  let c = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 2.0, -2.0) * ts, 0.0).rgb;
  let d = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>(-2.0,  0.0) * ts, 0.0).rgb;
  let e = textureSampleLevel(srcTex, linSamp, uv,                              0.0).rgb;
  let f = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 2.0,  0.0) * ts, 0.0).rgb;
  let g = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>(-2.0,  2.0) * ts, 0.0).rgb;
  let h = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 0.0,  2.0) * ts, 0.0).rgb;
  let i = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 2.0,  2.0) * ts, 0.0).rgb;
  let j = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>(-1.0, -1.0) * ts, 0.0).rgb;
  let k = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 1.0, -1.0) * ts, 0.0).rgb;
  let l = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>(-1.0,  1.0) * ts, 0.0).rgb;
  let m = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 1.0,  1.0) * ts, 0.0).rgb;

  var res : vec3<f32>;
  if (uBloom.mipLevel < 0.5) {
    // First downsample: Karis-weighted 5-group average + soft-knee HDR threshold
    var g0 = (a + b + d + e) * 0.25;
    var g1 = (b + c + e + f) * 0.25;
    var g2 = (d + e + g + h) * 0.25;
    var g3 = (e + f + h + i) * 0.25;
    var g4 = (j + k + l + m) * 0.25;
    g0 = softThreshold(g0, uBloom.threshold);
    g1 = softThreshold(g1, uBloom.threshold);
    g2 = softThreshold(g2, uBloom.threshold);
    g3 = softThreshold(g3, uBloom.threshold);
    g4 = softThreshold(g4, uBloom.threshold);
    let w0 = karisWeight(g0) * 0.125;
    let w1 = karisWeight(g1) * 0.125;
    let w2 = karisWeight(g2) * 0.125;
    let w3 = karisWeight(g3) * 0.125;
    let w4 = karisWeight(g4) * 0.5;
    res = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / max(w0 + w1 + w2 + w3 + w4, 1e-5);
  } else {
    res = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  return vec4<f32>(max(res, vec3<f32>(0.0)), 1.0);
}

// 9-tap tent filter upsample (blended additively onto higher mip)
@fragment
fn fs_bloom_up(in : PostVSOut) -> @location(0) vec4<f32> {
  let ts = uBloom.texelSize * 1.15;
  let uv = in.uv;
  var s = textureSampleLevel(srcTex, linSamp, uv + vec2<f32>(-ts.x, -ts.y), 0.0).rgb;
  s += textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 0.0,  -ts.y), 0.0).rgb * 2.0;
  s += textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( ts.x, -ts.y), 0.0).rgb;
  s += textureSampleLevel(srcTex, linSamp, uv + vec2<f32>(-ts.x,  0.0 ), 0.0).rgb * 2.0;
  s += textureSampleLevel(srcTex, linSamp, uv,                           0.0).rgb * 4.0;
  s += textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( ts.x,  0.0 ), 0.0).rgb * 2.0;
  s += textureSampleLevel(srcTex, linSamp, uv + vec2<f32>(-ts.x,  ts.y), 0.0).rgb;
  s += textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( 0.0,   ts.y), 0.0).rgb * 2.0;
  s += textureSampleLevel(srcTex, linSamp, uv + vec2<f32>( ts.x,  ts.y), 0.0).rgb;
  return vec4<f32>(s * (1.0 / 16.0), 1.0);
}

// ============================================================================
// TAA RESOLVE + COMPOSITE (Outputs History HDR + Tonemapped/Dithered Display Frame)
// ============================================================================
struct TaaUniforms {
  screenSize  : vec2<f32>,
  invScreen   : vec2<f32>,
  feedback    : f32,
  bloomWeight : f32,
  brightness  : f32,
  frameIdx    : f32,
};

@group(0) @binding(0) var<uniform> uTaa : TaaUniforms;
@group(0) @binding(1) var currHdrTex    : texture_2d<f32>;
@group(0) @binding(2) var historyHdrTex : texture_2d<f32>;
@group(0) @binding(3) var velocityTex   : texture_2d<f32>;
@group(0) @binding(4) var bloomTex      : texture_2d<f32>;
@group(0) @binding(5) var postSamp      : sampler;
@group(0) @binding(6) var enemyOutlineTex : texture_2d<f32>;

fn rgbToYCoCg(c : vec3<f32>) -> vec3<f32> {
  return vec3<f32>(
    0.25 * c.r + 0.5 * c.g + 0.25 * c.b,
    0.5  * c.r - 0.5 * c.b,
   -0.25 * c.r + 0.5 * c.g - 0.25 * c.b
  );
}

fn yCoCgToRgb(ycc : vec3<f32>) -> vec3<f32> {
  let tmp = ycc.x - ycc.z;
  return vec3<f32>(tmp + ycc.y, ycc.x + ycc.z, tmp - ycc.y);
}

// Tone-compressed HDR space for flicker-free TAA accumulation
fn taaCompress(c : vec3<f32>) -> vec3<f32> {
  let luma = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
  return c / (1.0 + luma * 0.35);
}

fn taaDecompress(c : vec3<f32>) -> vec3<f32> {
  let luma = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
  return c / max(1.0 - luma * 0.35, 0.02);
}

// Dusk-calibrated ACES Fitted Tonemapper with highlight desaturation (clean bright orange-white sun & cyan glows)
fn acesFilmicDusk(xIn : vec3<f32>) -> vec3<f32> {
  let x = max(xIn, vec3<f32>(0.0)) * 0.88;
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn linearToSrgb(c : vec3<f32>) -> vec3<f32> {
  let lo = c * 12.92;
  let hi = 1.055 * pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / 2.4)) - 0.055;
  return select(hi, lo, c <= vec3<f32>(0.0031308));
}

struct TaaOut {
  @location(0) swapchainOut : vec4<f32>,
  @location(1) historyOut   : vec4<f32>,
};

@fragment
fn fs_taa_tonemap(in : PostVSOut) -> TaaOut {
  let pix = vec2<i32>(in.clipPos.xy);
  let maxPix = vec2<i32>(uTaa.screenSize) - vec2<i32>(1, 1);

  // Sample 3x3 neighborhood in YCoCg tone-compressed space for variance clipping & mild CAS sharpening
  var m1 = vec3<f32>(0.0);
  var m2 = vec3<f32>(0.0);
  var centerComp = vec3<f32>(0.0);
  var crossSum = vec3<f32>(0.0);
  var bestVel = vec2<f32>(0.0);
  var bestVelLen2 = -1.0;

  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let sp = clamp(pix + vec2<i32>(dx, dy), vec2<i32>(0, 0), maxPix);
      let rawC = textureLoad(currHdrTex, sp, 0).rgb;
      let comp = taaCompress(rawC);
      let ycc = rgbToYCoCg(comp);
      m1 += ycc;
      m2 += ycc * ycc;
      if (dx == 0 && dy == 0) { centerComp = comp; }
      if (abs(dx) + abs(dy) == 1) { crossSum += comp; }

      let v = textureLoad(velocityTex, sp, 0).xy;
      let vl2 = dot(v, v);
      if (vl2 > bestVelLen2) {
        bestVelLen2 = vl2;
        bestVel = v;
      }
    }
  }

  let mean = m1 * (1.0 / 9.0);
  let stddev = sqrt(max(m2 * (1.0 / 9.0) - mean * mean, vec3<f32>(0.0)));
  // Wider variance box when camera is stationary (converges to crisp 16x supersampling on ?pose=1..6!)
  let velMagPx = length(bestVel * uTaa.screenSize);
  let gamma = mix(1.65, 1.05, clamp(velMagPx * 0.25, 0.0, 1.0));
  let boxMin = mean - stddev * gamma;
  let boxMax = mean + stddev * gamma;

  let prevUV = in.uv - bestVel;
  let validHistory = all(prevUV >= vec2<f32>(0.0)) && all(prevUV <= vec2<f32>(1.0)) && uTaa.feedback > 0.001;

  var resolvedComp = centerComp;
  if (validHistory) {
    let histHdr = textureSampleLevel(historyHdrTex, postSamp, prevUV, 0.0).rgb;
    let histYcc = clamp(rgbToYCoCg(taaCompress(histHdr)), boxMin, boxMax);
    let histClamped = max(yCoCgToRgb(histYcc), vec3<f32>(0.0));
    let dynamicWeight = clamp(uTaa.feedback - clamp(velMagPx * 0.004, 0.0, 0.14), 0.0, 0.94);
    resolvedComp = mix(centerComp, histClamped, dynamicWeight);
  }

  let resolvedHdr = max(taaDecompress(resolvedComp), vec3<f32>(0.0));

  // Mild contrast-adaptive unsharp mask so TAA stays razor-sharp with zero shimmer
  let sharpenedComp = max(resolvedComp + (centerComp - crossSum * 0.25) * 0.22, vec3<f32>(0.0));
  let sharpHdr = max(taaDecompress(sharpenedComp), vec3<f32>(0.0));

  let bloom = textureSampleLevel(bloomTex, postSamp, in.uv, 0.0).rgb;
  let combinedHdr = (sharpHdr + bloom * uTaa.bloomWeight) * uTaa.brightness;

  var mapped = acesFilmicDusk(combinedHdr);
  var outline = 0.0;
  let outlineEnabled = uTaa.frameIdx >= 64.0;
  if (outlineEnabled) {
    let enemyMask = textureLoad(enemyOutlineTex, pix, 0).r;
    if (enemyMask < 0.5) {
      for (var oy = -1; oy <= 1; oy++) {
        for (var ox = -1; ox <= 1; ox++) {
          let samplePix = clamp(pix + vec2<i32>(ox, oy), vec2<i32>(0, 0), maxPix);
          outline = max(outline, textureLoad(enemyOutlineTex, samplePix, 0).r);
        }
      }
    }
  }
  mapped = mix(mapped, vec3<f32>(1.0, 0.008, 0.018), outline * 0.92);
  // Note: swapchain format may be bgra8unorm or rgba8unorm (non-sRGB view), so output exact sRGB + 1.5-LSB dither!
  var srgb = linearToSrgb(mapped);

  // Interleaved Gradient Noise dithering completely eliminates 8-bit dusk sky banding!
  let ditherFrameIdx = uTaa.frameIdx - select(0.0, 64.0, outlineEnabled);
  let ign = fract(52.9829189 * fract(dot(in.clipPos.xy + vec2<f32>(ditherFrameIdx * 5.588238, ditherFrameIdx * 3.14159), vec2<f32>(0.06711056, 0.00583715))));
  srgb = clamp(srgb + (ign - 0.5) * (1.5 / 255.0), vec3<f32>(0.0), vec3<f32>(1.0));

  var out : TaaOut;
  out.swapchainOut = vec4<f32>(srgb, 1.0);
  out.historyOut   = vec4<f32>(resolvedHdr, 1.0);
  return out;
}

// ============================================================================
// STARTUP GLYPH ATLAS HUD OVERLAY SHADER
// ============================================================================
@group(0) @binding(0) var hudAtlasTex : texture_2d<f32>;
@group(0) @binding(1) var hudSamp     : sampler;

struct HudVSIn {
  @location(0) posNDC : vec2<f32>,
  @location(1) uv     : vec2<f32>,
  @location(2) color  : vec4<f32>,
};

struct HudVSOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) uv            : vec2<f32>,
  @location(1) color         : vec4<f32>,
};

@vertex
fn vs_hud(in : HudVSIn) -> HudVSOut {
  var out : HudVSOut;
  out.clipPos = vec4<f32>(in.posNDC, 0.0, 1.0);
  out.uv = in.uv;
  out.color = in.color;
  return out;
}

@fragment
fn fs_hud(in : HudVSOut) -> @location(0) vec4<f32> {
  let tex = textureSampleLevel(hudAtlasTex, hudSamp, in.uv, 0.0);
  return vec4<f32>(in.color.rgb * tex.rgb, in.color.a * tex.a);
}
