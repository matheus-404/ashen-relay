// Static World + Instanced Entities/Vehicles Shaders (Shadow Depth + Main HDR PBR + Exact Motion Vectors)
// Note: common.wgsl is prepended at pipeline build time.

@group(0) @binding(0) var<uniform> uFrame : FrameUniforms;
@group(0) @binding(1) var shadowArrayTex : texture_depth_2d_array;
@group(0) @binding(2) var shadowCmpSamp  : sampler_comparison;

struct ShadowUniforms {
  lightVP : mat4x4<f32>,
};
@group(1) @binding(0) var<uniform> uShadow : ShadowUniforms;

// ============================================================================
// 1. STATIC WORLD VERTEX / FRAGMENT
// ============================================================================
struct WorldVSIn {
  @location(0) pos   : vec3<f32>,
  @location(1) norm  : vec3<f32>,
  @location(2) uv    : vec2<f32>,
  @location(3) matId : f32,
  @location(4) ao    : f32,
};

struct WorldVSOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) normal        : vec3<f32>,
  @location(2) uv            : vec2<f32>,
  @location(3) matAo         : vec2<f32>,
  @location(4) currClip      : vec4<f32>,
  @location(5) prevClip      : vec4<f32>,
};

fn deformBannerCloth(pos : vec3<f32>, uv : vec2<f32>, matId : i32, t : f32) -> vec3<f32> {
  if (matId != 18) { return pos; }
  let pin = clamp(uv.x, 0.0, 1.0);
  let waveY = sin(t * 4.8 - pin * 6.5 + pos.y * 0.7) * 0.22 * pin +
              sin(t * 9.3 - pin * 12.0) * 0.06 * pin * pin;
  let waveZ = cos(t * 3.9 - pin * 5.2) * 0.08 * pin;
  return vec3<f32>(pos.x, pos.y + waveY, pos.z + waveZ);
}

@vertex
fn vs_world_shadow(in : WorldVSIn) -> @builtin(position) vec4<f32> {
  let mid = i32(round(in.matId));
  let wp = deformBannerCloth(in.pos, in.uv, mid, uFrame.camPosTime.w);
  return uShadow.lightVP * vec4<f32>(wp, 1.0);
}

@vertex
fn vs_world_main(in : WorldVSIn) -> WorldVSOut {
  let mid = i32(round(in.matId));
  let t = uFrame.camPosTime.w;
  let wp = deformBannerCloth(in.pos, in.uv, mid, t);
  let prevWp = deformBannerCloth(in.pos, in.uv, mid, t - 0.01667);

  var out : WorldVSOut;
  out.clipPos = uFrame.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  out.normal = in.norm;
  out.uv = in.uv;
  out.matAo = vec2<f32>(in.matId, in.ao);
  out.currClip = uFrame.unjitteredVP * vec4<f32>(wp, 1.0);
  out.prevClip = uFrame.prevUnjitteredVP * vec4<f32>(prevWp, 1.0);
  return out;
}

// Analytical hexagonal distance to nearest hex edge (in meters) for Relay Platform 2cm grooves & 5cm cyan seams
fn hexEdgeDist(p : vec2<f32>) -> f32 {
  let s = vec2<f32>(1.0, 1.7320508);
  let a = (fract(p / s) - 0.5) * s;
  let b = (fract((p + s * 0.5) / s) - 0.5) * s;
  let gv = select(b, a, dot(a, a) < dot(b, b));
  let ax = abs(gv);
  // Nearest centers are +-1.0 along X (inradius = 0.5), so vertical hex edges sit at ax.x = 0.5
  let hexR = max(ax.x, ax.x * 0.5 + ax.y * 0.8660254);
  return 0.5 - hexR;
}

// Band-limited periodic stripe filter (zero aliasing/shimmer at distance or grazing angles!)
fn filteredStripe(coord : f32, fw : f32, duty : f32) -> f32 {
  let ph = fract(coord);
  let blur = clamp(fw * 1.35, 0.002, 0.48);
  let e1 = smoothstep(duty - blur, duty + blur, ph);
  let e2 = smoothstep(1.0 - blur, 1.0, ph);
  return mix(1.0 - e1 + e2, duty, clamp(fw * 1.8, 0.0, 1.0));
}

struct GBufferOut {
  @location(0) hdrColor : vec4<f32>,
  @location(1) velocity : vec2<f32>,
};

@fragment
fn fs_world_main(in : WorldVSOut) -> GBufferOut {
  // Compute derivatives unconditionally in uniform control flow (Naga/Firefox requirement!)
  let fwWorld = fwidth(in.worldPos);
  let fwUv    = fwidth(in.uv);
  let fwMax   = max(max(fwWorld.x, fwWorld.y), fwWorld.z);

  let mid = i32(round(in.matAo.x));
  var ao = clamp(in.matAo.y, 0.02, 1.0);
  let n0 = normalize(in.normal);
  var N = select(-n0, n0, dot(n0, uFrame.camPosTime.xyz - in.worldPos) >= 0.0);

  var albedo = vec3<f32>(0.55, 0.34, 0.24);
  var roughness = 0.82;
  var metallic = 0.04;
  var emissive = vec3<f32>(0.0);

  let wp = in.worldPos;
  let nMacro = fbmNoise2(wp.xy * 0.22);
  let nDetail = valueNoise2(wp.xy * 1.8 + wp.z * 0.7);

  if (mid == 0) {
    // MAT.SAND: Muted olive grassland with wind-shaped color variation
    let rippleFreq = wp.x * 0.8 + wp.y * 3.1 + nMacro * 1.6;
    let rippleFade = 1.0 - clamp(fwMax * 2.5, 0.0, 1.0);
    let rip = sin(rippleFreq) * 0.5 * rippleFade;
    albedo = mix(vec3<f32>(0.20, 0.27, 0.15), vec3<f32>(0.39, 0.40, 0.23), clamp(0.45 + nMacro * 0.5 + rip * 0.08, 0.0, 1.0));
    // Darken wet sand shoreline around West Basin water (Z = -0.10m) and Ravine trickle (Z = -24.85m)
    let wetBasin = (1.0 - smoothstep(-0.15, 0.14, wp.z)) * (1.0 - smoothstep(23.0, 27.0, distance(wp.xy, vec2<f32>(-51.0, 0.0))));
    albedo = mix(albedo, albedo * 0.46, wetBasin);
    roughness = mix(0.88, 0.35, wetBasin);
  } else if (mid == 1) {
    // MAT.SANDSTONE: Cool gray and blue-gray layered canyon rock
    let zBand = wp.z * 0.65 + nMacro * 1.35 + valueNoise2(wp.xy * 0.08) * 0.9;
    let band1 = filteredStripe(zBand, fwWorld.z * 0.65 + 0.02, 0.45);
    let band2 = filteredStripe(zBand * 0.43 + 0.2, fwWorld.z * 0.3 + 0.02, 0.38);
    let ochre  = vec3<f32>(0.32, 0.40, 0.48);
    let rust   = vec3<f32>(0.18, 0.24, 0.32);
    let salmon = vec3<f32>(0.68, 0.76, 0.84);
    albedo = mix(mix(rust, ochre, band1), salmon, band2 * 0.50) * (0.86 + 0.24 * nDetail);
    roughness = 0.84;
  } else if (mid == 2) {
    // MAT.BASALT: Dark volcanic black basalt rocks (0.3-1.0m & East Ridge sniper boulders)
    albedo = vec3<f32>(0.22, 0.78, 0.94) * (0.88 + 0.20 * nDetail); roughness = 0.14; metallic = 0.82;
    roughness = 0.66;
    metallic = 0.08;
  } else if (mid == 3) {
    // MAT.RELAY_DECK: Pale silver-gray Forerunner metal w/ 2cm deep hex grooves & 5cm pulsing cyan seams (4s period)
    // Hex scale: 1.45m cell width => edgeDist in meters = hexEdgeDist(wp.xy / 1.45) * 1.45
    let cellScale = 1.45;
    let edgeM = hexEdgeDist(wp.xy / cellScale) * cellScale;
    let filterW = max(length(fwWorld.xy), 0.008);
    // 5cm (0.025m half-width) cyan seam + beveled 2cm groove border, band-limited by filterW so zero shimmer!
    let seamMask = 1.0 - smoothstep(0.024 - filterW * 0.5, 0.028 + filterW * 1.1, edgeM);
    let grooveMask = (1.0 - smoothstep(0.025, 0.065 + filterW, edgeM)) * (1.0 - seamMask);
    // Attenuate micro-contrast gracefully at extreme grazing distances into smooth energy sheen
    let distAtten = 1.0 / (1.0 + filterW * 14.0);

    albedo = vec3<f32>(0.68, 0.73, 0.78) * (1.0 - grooveMask * 0.38 * distAtten);
    roughness = mix(0.32, 0.55, grooveMask);
    metallic = 0.78;
    let pulse = 0.35 + 0.85 * uFrame.sunDirPulse.w;
    let avgSeamEnergy = mix(0.045, seamMask, distAtten);
    emissive = vec3<f32>(0.05, 1.45, 1.95) * avgSeamEnergy * pulse;
  } else if (mid == 4) {
    // MAT.RELAY_TRIM: Brushed silver-gray barrier & skirt metal with subtle cyan trim
    albedo = vec3<f32>(0.58, 0.63, 0.69);
    roughness = 0.34;
    metallic = 0.82;
    let trimBand = 1.0 - smoothstep(0.84, 0.90 + fwUv.y, in.uv.y);
    let accent = smoothstep(0.88 - fwUv.y, 0.91, in.uv.y) * (1.0 - smoothstep(0.95, 0.98 + fwUv.y, in.uv.y));
    emissive = vec3<f32>(0.04, 1.15, 1.6) * accent * (0.5 + 0.5 * uFrame.sunDirPulse.w) * (1.0 - trimBand * 0.0);
  } else if (mid == 5) {
    // MAT.OBELISK: 9m Matte graphite tapered pylon w/ vertical cyan line down each face (uv.x == 0.5)
    albedo = vec3<f32>(0.13, 0.145, 0.17);
    roughness = 0.46;
    metallic = 0.62;
    let dCenter = abs(in.uv.x - 0.5);
    let fwU = max(fwUv.x, 0.004);
    let lineMask = (1.0 - smoothstep(0.026 - fwU * 0.5, 0.036 + fwU, dCenter)) *
                   smoothstep(0.03, 0.06, in.uv.y) * (1.0 - smoothstep(0.93, 0.97, in.uv.y));
    let flash = select(0.0, (1.0 - uFrame.prevJitterParams.w * 0.5) * 3.0, uFrame.prevJitterParams.w >= 0.0 && uFrame.prevJitterParams.w < 2.0);
    emissive = vec3<f32>(0.10, 2.2, 2.9) * lineMask * (0.75 + 0.45 * uFrame.sunDirPulse.w + flash);
  } else if (mid == 6) {
    // MAT.BRIDGE_STONE: Cracked pale stone bridge deck & arch masonry
    let crack = smoothstep(0.47, 0.52, abs(fbmNoise2(wp.xy * 0.85) - 0.5) * 2.0);
    albedo = vec3<f32>(0.64, 0.61, 0.56) * (0.76 + 0.26 * crack) * (0.88 + 0.2 * nDetail);
    roughness = 0.80;
  } else if (mid == 7) {
    // MAT.BRIDGE_METAL: Recessed dark structural bridge center strip & under-arch ribs
    albedo = vec3<f32>(0.24, 0.27, 0.31) * (0.9 + 0.15 * nDetail);
    roughness = 0.42;
    metallic = 0.84;
  } else if (mid == 8) {
    // MAT.CONCRETE: Matte gray Terran concrete bunker & courtyard jersey barriers
    let formLine = filteredStripe(wp.z * 0.5, fwWorld.z * 0.5 + 0.01, 0.04);
    albedo = vec3<f32>(0.42, 0.44, 0.46) * (0.88 + 0.18 * nMacro) * (1.0 - formLine * 0.12);
    roughness = 0.86;
  } else if (mid == 9) {
    // MAT.HAZARD_STRIPE: Band-limited yellow-black diagonal hazard stripes on bunker door frames
    let diag = (wp.x + wp.y + wp.z) * 2.2;
    let fwDiag = (fwWorld.x + fwWorld.y + fwWorld.z) * 2.2;
    let s = filteredStripe(diag, fwDiag, 0.5);
    albedo = mix(vec3<f32>(0.09, 0.09, 0.10), vec3<f32>(0.88, 0.62, 0.08), s);
    roughness = 0.56;
  } else if (mid == 10) {
    // MAT.ASPHALT: Cracked asphalt road leading north to Relay Platform
    let roadCrack = smoothstep(0.02, 0.08, abs(fbmNoise2(wp.xy * 0.6) - 0.48));
    let dustEdge = smoothstep(2.4, 3.6, abs(wp.x));
    let baseAsphalt = vec3<f32>(0.15, 0.155, 0.17) * (0.72 + 0.32 * roadCrack);
    albedo = mix(baseAsphalt, vec3<f32>(0.54, 0.28, 0.18), dustEdge * 0.65);
    roughness = 0.85;
  } else if (mid == 11) {
    // MAT.TERRAN_OLIVE: Crashed UNSC/Terran cargo hauler & garage roof
    albedo = vec3<f32>(0.25, 0.31, 0.20) * (0.86 + 0.24 * nMacro);
    roughness = 0.52;
    metallic = 0.48;
  } else if (mid == 12) {
    // MAT.SCORCHED_METAL: Scorched black belly, torn hull ribs, burnt-out road crates w/ smoldering ember glow
    albedo = vec3<f32>(0.07, 0.07, 0.075);
    roughness = 0.68;
    metallic = 0.45;
    let nearBreach = 1.0 - smoothstep(1.2, 4.8, distance(wp.xy, vec2<f32>(-50.4, 7.6)));
    let nearCrate = 1.0 - smoothstep(0.4, 1.4, min(distance(wp.xy, vec2<f32>(-4.8, -35.2)), distance(wp.xy, vec2<f32>(4.6, -29.8))));
    let heat = max(nearBreach, nearCrate) * smoothstep(0.52, 0.78, nDetail);
    emissive = vec3<f32>(2.6, 0.62, 0.08) * heat;
  } else if (mid == 13 || mid == 14 || mid == 15) {
    // Corrugated Shipping Containers (13 = Rust Red, 14 = Faded White, 15 = Olive)
    var cCol = vec3<f32>(0.54, 0.20, 0.13);
    if (mid == 14) { cCol = vec3<f32>(0.74, 0.72, 0.68); }
    if (mid == 15) { cCol = vec3<f32>(0.27, 0.33, 0.22); }
    let corr = filteredStripe(in.uv.x * 3.5, fwUv.x * 3.5, 0.5);
    albedo = cCol * (0.84 + 0.20 * corr) * (0.88 + 0.18 * nMacro);
    roughness = 0.55;
    metallic = 0.38;
  } else if (mid == 16) {
    // MAT.CONCORD_VIOLET: Purple staging pad & collapsed East Ridge spire w/ violet-cyan inlays
    albedo = vec3<f32>(0.22, 0.12, 0.34);
    roughness = 0.28;
    metallic = 0.85;
    let hexInlay = 1.0 - smoothstep(0.03, 0.07 + fwMax * 1.2, hexEdgeDist(in.uv * 0.45));
    emissive = mix(vec3<f32>(0.85, 0.18, 1.45), vec3<f32>(0.12, 1.25, 1.65), 0.35) * hexInlay * 0.85;
  } else if (mid == 17) {
    // MAT.SANDBAG: Rooftop firing position sandbags
    albedo = vec3<f32>(0.52, 0.44, 0.31) * (0.88 + 0.2 * nDetail);
    roughness = 0.92;
  } else if (mid == 18) {
    // MAT.BANNER_CLOTH: Torn olive-green & gold Terran banner
    let stripe = smoothstep(0.72, 0.75, in.uv.y) * (1.0 - smoothstep(0.84, 0.87, in.uv.y));
    albedo = mix(vec3<f32>(0.22, 0.29, 0.18), vec3<f32>(0.78, 0.56, 0.14), stripe);
    roughness = 0.88;
  } else {
    // MAT.AMMO_CRATE: Resupply crate with cyan indicator beacon
    albedo = vec3<f32>(0.22, 0.27, 0.20);
    roughness = 0.45;
    metallic = 0.55;
    let strip = smoothstep(0.42, 0.46, in.uv.y) * (1.0 - smoothstep(0.54, 0.58, in.uv.y));
    emissive = vec3<f32>(0.08, 1.5, 1.9) * strip;
  }

  let shadow = evaluateCascadedShadow(shadowArrayTex, shadowCmpSamp, uFrame, wp, N);
  let lit = shadeDaylightPBR(uFrame, wp, N, albedo, roughness, metallic, ao, emissive, shadow);

  let currUV = (in.currClip.xy / max(in.currClip.w, 1e-5)) * vec2<f32>(0.5, -0.5) + 0.5;
  let prevUV = (in.prevClip.xy / max(in.prevClip.w, 1e-5)) * vec2<f32>(0.5, -0.5) + 0.5;

  var out : GBufferOut;
  out.hdrColor = vec4<f32>(max(lit, vec3<f32>(0.0)), 1.0);
  out.velocity = currUV - prevUV;
  return out;
}

// ============================================================================
// 2. INSTANCED ENTITIES & VEHICLES (Enemies, Ghosts, Gungooses, Dropship)
// ============================================================================
struct EntityVSIn {
  @location(0) localPos  : vec3<f32>,
  @location(1) localNorm : vec3<f32>,
  @location(2) tagAo     : vec2<f32>,
  // Per-instance attributes (16 floats = 4 vec4s)
  @location(3) instPosYaw     : vec4<f32>,
  @location(4) instPrevPosYaw : vec4<f32>,
  @location(5) instTintScale  : vec4<f32>,
  @location(6) instEmissAnim  : vec4<f32>,
};

struct EntityVSOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) normal        : vec3<f32>,
  @location(2) tint          : vec3<f32>,
  @location(3) emiss         : vec3<f32>,
  @location(4) tagAo         : vec2<f32>,
  @location(5) currClip      : vec4<f32>,
  @location(6) prevClip      : vec4<f32>,
};

fn transformEntityLocal(lp : vec3<f32>, posYaw : vec4<f32>, scale : f32, bobPhase : f32) -> vec3<f32> {
  let c = cos(posYaw.w);
  let s = sin(posYaw.w);
  if (scale < 0.0) {
    // Negative scale encodes full 3D pitch + yaw instance (first-person viewmodel & pitched ordnance)
    // In local coords (+X forward, +Y left, +Z up), +pitch tilts nose (+X) upward (+Z):
    let absS = -scale;
    let sp = lp * absS;
    let cp = cos(bobPhase);
    let snp = sin(bobPhase);
    let px = sp.x * cp - sp.z * snp;
    let pz = sp.x * snp + sp.z * cp;
    return vec3<f32>(
      posYaw.x + (px * c - sp.y * s),
      posYaw.y + (px * s + sp.y * c),
      posYaw.z + pz
    );
  }
  let bob = select(0.0, sin(bobPhase) * 0.035 * clamp(lp.z, 0.0, 1.0), bobPhase != 0.0);
  let sp = lp * scale;
  return vec3<f32>(
    posYaw.x + (sp.x * c - sp.y * s),
    posYaw.y + (sp.x * s + sp.y * c),
    posYaw.z + sp.z + bob
  );
}

@vertex
fn vs_entity_main(in : EntityVSIn) -> EntityVSOut {
  let scale = in.instTintScale.w;
  let anim = in.instEmissAnim.w;
  let wp = transformEntityLocal(in.localPos, in.instPosYaw, scale, anim);
  let prevAnim = select(anim, select(0.0, anim - 0.066, anim != 0.0), scale >= 0.0);
  let prevWp = transformEntityLocal(in.localPos, in.instPrevPosYaw, scale, prevAnim);

  let c = cos(in.instPosYaw.w);
  let s = sin(in.instPosYaw.w);
  var ln = in.localNorm;
  if (scale < 0.0) {
    let cp = cos(anim);
    let snp = sin(anim);
    ln = vec3<f32>(ln.x * cp - ln.z * snp, ln.y, ln.x * snp + ln.z * cp);
  }
  let wn = vec3<f32>(
    ln.x * c - ln.y * s,
    ln.x * s + ln.y * c,
    ln.z
  );

  var out : EntityVSOut;
  out.clipPos = uFrame.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  out.normal = wn;
  out.tint = in.instTintScale.xyz;
  out.emiss = in.instEmissAnim.xyz;
  out.tagAo = in.tagAo;
  out.currClip = uFrame.unjitteredVP * vec4<f32>(wp, 1.0);
  out.prevClip = uFrame.prevUnjitteredVP * vec4<f32>(prevWp, 1.0);
  return out;
}

struct EnemyOutlineVSOut {
  @builtin(position) clipPos : vec4<f32>,
};

@vertex
fn vs_entity_outline(in : EntityVSIn) -> EnemyOutlineVSOut {
  let wp = transformEntityLocal(in.localPos, in.instPosYaw, in.instTintScale.w, in.instEmissAnim.w);
  var out : EnemyOutlineVSOut;
  out.clipPos = uFrame.viewProj * vec4<f32>(wp, 1.0);
  return out;
}

@fragment
fn fs_entity_outline() -> @location(0) f32 {
  return 1.0;
}

@fragment
fn fs_entity_main(in : EntityVSOut) -> GBufferOut {
  let fw = max(length(fwidth(in.worldPos)), 0.004);
  let tag = i32(round(in.tagAo.x));
  let ao = clamp(in.tagAo.y, 0.1, 1.0);
  let n0 = normalize(in.normal);
  let N = select(-n0, n0, dot(n0, uFrame.camPosTime.xyz - in.worldPos) >= 0.0);

  var albedo = in.tint;
  var roughness = 0.36;
  var metallic = 0.62;
  var emissive = vec3<f32>(0.0);

  // Subtle band-limited micro-hex pattern for alien carapace & undersuits (matches Ghost/Elite/Needler/Hunter refs!)
  let hexAtten = 1.0 / (1.0 + fw * 55.0);
  let microHex = 1.0 - smoothstep(0.04, 0.14, hexEdgeDist(in.worldPos.xy * 11.0 + in.worldPos.z * 7.0));

  if (tag == 1) {
    // Dark hex-weave tech undersuit / grip / off-road rubber tread
    albedo = vec3<f32>(0.085, 0.088, 0.10) * (1.0 - microHex * 0.22 * hexAtten);
    roughness = 0.70;
    metallic = 0.22;
  } else if (tag == 2) {
    // Brushed gunmetal steel / rifle barrel / Hunter heavy impervious shield slab
    let wear = valueNoise2(in.worldPos.xy * 6.0 + in.worldPos.z * 6.0);
    albedo = vec3<f32>(0.32, 0.35, 0.40) * (0.85 + 0.28 * wear);
    roughness = mix(0.26, 0.42, wear);
    metallic = 0.88;
  } else if (tag == 3) {
    // Glowing alien plasma / Needler pink crystals / Hunter lime-green claws / Energy Sword blades
    albedo = in.emiss * 0.38;
    roughness = 0.18;
    emissive = in.emiss * 2.9;
  } else if (tag == 4) {
    // Organic skin / Hunter exposed ribbed orange worm-flesh weak-point!
    // Note: Jackal uses warm reddish-tan avian skin when tint.g > 0.3; Hunter uses vibrant ribbed orange colony!
    let isAvian = in.tint.g > 0.24;
    let ribs = sin(in.worldPos.z * 26.0 + in.worldPos.x * 14.0) * 0.5 + 0.5;
    let ribFade = 1.0 / (1.0 + fw * 35.0);
    if (isAvian) {
      albedo = mix(vec3<f32>(0.48, 0.36, 0.32), vec3<f32>(0.58, 0.28, 0.24), clamp(in.worldPos.z * 0.4, 0.0, 1.0));
      roughness = 0.68;
      metallic = 0.04;
    } else {
      albedo = mix(vec3<f32>(0.40, 0.09, 0.02), vec3<f32>(0.90, 0.30, 0.05), mix(0.5, ribs, ribFade));
      roughness = 0.5;
      metallic = 0.05;
      emissive = vec3<f32>(0.22, 0.05, 0.01) * (0.4 + ribs * ribFade);
    }
  } else if (tag == 6) {
    // Alien iridescent hex-plated armor carapace (Ghost, Elite, Hunter navy plate, Jackal teal harness, Alien weapons)
    albedo = in.tint * (1.0 + microHex * 0.18 * hexAtten);
    roughness = mix(0.24, 0.36, microHex * hexAtten);
    metallic = 0.78;
  } else if (tag == 7) {
    // Secondary warm gold-ochre / orange accent (Fuel Rod Gun carapace, Plasma Pistol vents, Sniper/Rocket rings)
    albedo = vec3<f32>(0.78, 0.56, 0.12) * (1.0 + microHex * 0.12 * hexAtten);
    roughness = 0.30;
    metallic = 0.76;
  }

  // Characters, vehicles, and all weapons are unshadowed receivers.
  let shadow = 1.0;
  let lit = shadeDaylightPBR(uFrame, in.worldPos, N, albedo, roughness, metallic, ao, emissive, shadow);

  let currUV = (in.currClip.xy / max(in.currClip.w, 1e-5)) * vec2<f32>(0.5, -0.5) + 0.5;
  let prevUV = (in.prevClip.xy / max(in.prevClip.w, 1e-5)) * vec2<f32>(0.5, -0.5) + 0.5;

  var out : GBufferOut;
  out.hdrColor = vec4<f32>(max(lit, vec3<f32>(0.0)), 1.0);
  out.velocity = currUV - prevUV;
  return out;
}