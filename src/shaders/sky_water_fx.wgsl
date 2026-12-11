// Blue Afternoon Sky, Murky Teal Water, Jackal Energy Shields & Atmospheric Particles
// Note: common.wgsl is prepended at pipeline build time.

@group(0) @binding(0) var<uniform> uFrame : FrameUniforms;
@group(0) @binding(1) var sceneDepthTex   : texture_depth_2d;

struct SkyOut {
  @location(0) hdrColor : vec4<f32>,
  @location(1) velocity : vec2<f32>,
};

struct FullscreenVSOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) ndc           : vec2<f32>,
};

@vertex
fn vs_sky(@builtin(vertex_index) vid : u32) -> FullscreenVSOut {
  let x = f32((vid << 1u) & 2u) * 2.0 - 1.0;
  let y = f32(vid & 2u) * 2.0 - 1.0;
  var out : FullscreenVSOut;
  // Rendered at depth = 1.0 with depthCompare 'less-equal' so only unoccluded sky pixels run!
  out.clipPos = vec4<f32>(x, y, 1.0, 1.0);
  out.ndc = vec2<f32>(x, y);
  return out;
}

// Clear blue afternoon sky, soft high clouds, and a bright neutral sun.
fn evaluateSkyAndRing(rayDir : vec3<f32>, sunDir : vec3<f32>, timeSec : f32) -> vec3<f32> {
  let d = normalize(rayDir);
  let up = clamp(d.z, -0.25, 1.0);

  // Bright blue afternoon sky with a pale, cloud-softened horizon.
  let indigoZenith = vec3<f32>(0.26, 0.34, 0.44);
  let midSky       = vec3<f32>(0.44, 0.54, 0.66);
  let eastHorizon  = vec3<f32>(0.66, 0.75, 0.84);
  let westHorizon  = vec3<f32>(0.68, 0.77, 0.86);

  let westFactor = pow(clamp(-d.x * 0.5 + 0.5, 0.0, 1.0), 1.85);
  let horizonBand = pow(1.0 - clamp(up, 0.0, 1.0), 3.1);
  let midBand = pow(1.0 - clamp(up, 0.0, 1.0), 1.35);

  var sky = mix(indigoZenith, midSky, midBand * 0.72);
  let horizCol = mix(eastHorizon, westHorizon, westFactor);
  sky = mix(sky, horizCol, horizonBand);

  // Subtle daylight scattering around the high sun.
  let sunCos = dot(d, sunDir);
  let mieWide = pow(clamp(sunCos * 0.5 + 0.5, 0.0, 1.0), 7.0);
  let mieTight = pow(clamp(sunCos, 0.0, 1.0), 64.0);
  sky += vec3<f32>(0.30, 0.48, 0.82) * mieWide * 0.10;
  sky += vec3<f32>(2.5, 2.7, 3.0) * mieTight * 0.15;

  // Bright neutral sun disc.
  let sunAngle = acos(clamp(sunCos, -1.0, 1.0));
  let sunDisc = 1.0 - smoothstep(0.029, 0.035, sunAngle);
  sky += vec3<f32>(10.0, 10.5, 11.0) * sunDisc;

  // Soft high clouds, carried slowly across the midday sky.
  let cloudCoord = d.xy / max(d.z, 0.16);
  let cloudNoise = valueNoise2(cloudCoord * 0.72 + vec2<f32>(timeSec * 0.003, 2.7)) * 0.68 +
                   valueNoise2(cloudCoord * 1.55 + vec2<f32>(timeSec * 0.005, 8.1)) * 0.32;
  let cloudMask = smoothstep(0.53, 0.77, cloudNoise) * smoothstep(-0.02, 0.24, d.z);
  sky = mix(sky, vec3<f32>(0.94, 0.97, 1.08), cloudMask * 0.56);

  // Two faint stars visible near the top of the frame (non-shimmering smooth analytical Gaussian discs)
  if (false && d.z > 0.28) {
    let star1Dir = normalize(vec3<f32>( 0.14,  0.76, 0.634));
    let star2Dir = normalize(vec3<f32>(-0.19,  0.80, 0.569));
    let star3Dir = normalize(vec3<f32>( 0.22, -0.74, 0.635));
    let star4Dir = normalize(vec3<f32>(-0.12, -0.79, 0.601));
    let a1 = acos(clamp(dot(d, star1Dir), -1.0, 1.0));
    let a2 = acos(clamp(dot(d, star2Dir), -1.0, 1.0));
    let a3 = acos(clamp(dot(d, star3Dir), -1.0, 1.0));
    let a4 = acos(clamp(dot(d, star4Dir), -1.0, 1.0));
    let sGlow = exp(-(a1 * a1) / (0.0022 * 0.0022)) * 0.95 +
                exp(-(a2 * a2) / (0.0019 * 0.0019)) * 0.72 +
                exp(-(a3 * a3) / (0.0022 * 0.0022)) * 0.90 +
                exp(-(a4 * a4) / (0.0019 * 0.0019)) * 0.70;
    sky += vec3<f32>(0.86, 0.91, 1.0) * sGlow;
  }

  // =========================================================================
  return max(sky, vec3<f32>(0.0));
}

@fragment
fn fs_sky(in : FullscreenVSOut) -> SkyOut {
  let farWorldH = uFrame.invViewProj * vec4<f32>(in.ndc.x, in.ndc.y, 1.0, 1.0);
  let farWorld = farWorldH.xyz / max(farWorldH.w, 1e-6);
  let rayDir = normalize(farWorld - uFrame.camPosTime.xyz);

  let col = evaluateSkyAndRing(rayDir, normalize(uFrame.sunDirPulse.xyz), uFrame.camPosTime.w);

  // Exact camera-rotation sky velocity for crisp cloud TAA reprojection
  let skyPt = uFrame.camPosTime.xyz + rayDir * 500.0;
  let currClip = uFrame.unjitteredVP * vec4<f32>(skyPt, 1.0);
  let prevClip = uFrame.prevUnjitteredVP * vec4<f32>(skyPt, 1.0);
  let currUV = (currClip.xy / max(currClip.w, 1e-5)) * vec2<f32>(0.5, -0.5) + 0.5;
  let prevUV = (prevClip.xy / max(prevClip.w, 1e-5)) * vec2<f32>(0.5, -0.5) + 0.5;

  var out : SkyOut;
  out.hdrColor = vec4<f32>(col, 1.0);
  out.velocity = currUV - prevUV;
  return out;
}

// ============================================================================
// 2. MURKY TEAL WATER (West Basin Z = -0.10m, 0.4m deep; North Ravine Trickle Z = -24.85m)
// ============================================================================
struct WaterVSIn {
  @location(0) pos : vec3<f32>,
};

struct WaterVSOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
};

@vertex
fn vs_water(in : WaterVSIn) -> WaterVSOut {
  var out : WaterVSOut;
  out.clipPos = uFrame.viewProj * vec4<f32>(in.pos, 1.0);
  out.worldPos = in.pos;
  return out;
}

@fragment
fn fs_water(in : WaterVSOut) -> @location(0) vec4<f32> {
  // Compute derivative in uniform control flow before conditional discard (Naga/Firefox requirement)
  let fw = max(length(fwidth(in.worldPos.xy)), 0.01);
  let pix = vec2<i32>(in.clipPos.xy);
  let sceneDepth = textureLoad(sceneDepthTex, pix, 0);
  if (in.clipPos.z >= sceneDepth) {
    discard;
  }

  // Reconstruct world position of submerged sand/hauler floor beneath this water pixel
  let uv = in.clipPos.xy / uFrame.screenJitter.xy;
  let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let floorH = uFrame.invViewProj * vec4<f32>(ndc, sceneDepth, 1.0);
  let floorWorld = floorH.xyz / max(floorH.w, 1e-6);
  let waterDepth = max(in.worldPos.z - floorWorld.z, 0.0);

  let wp = in.worldPos;
  let t = uFrame.camPosTime.w;
  let waveAtten = 1.0 / (1.0 + fw * 8.0); // band-limit ripples at grazing angles so zero water shimmer!

  // Organic multi-directional wind ripples + concentric rings around hauler & basin rocks (no corduroy striping!)
  let nWarp = fbmNoise2(wp.xy * 0.35 - vec2<f32>(t * 0.22, t * 0.08));
  let nRip1 = valueNoise2(wp.xy * 1.65 - vec2<f32>(t * 0.85, 0.3 * t) + nWarp * 1.4);
  let nRip2 = valueNoise2(wp.xy * 3.10 + vec2<f32>(-t * 0.55, t * 0.72));
  let rHauler = length(wp.xy - vec2<f32>(-47.0, 5.5));
  let ringRipple = sin(rHauler * 4.5 - t * 2.8) * exp(-rHauler * 0.14);

  let nx = ((nRip1 - 0.5) * 0.11 + (nRip2 - 0.5) * 0.06 + ringRipple * 0.025) * waveAtten;
  let ny = ((nRip2 - 0.5) * 0.11 - (nRip1 - 0.5) * 0.06) * waveAtten;
  let N = normalize(vec3<f32>(nx, ny, 1.0));

  let V = normalize(uFrame.camPosTime.xyz - wp);
  let R = reflect(-V, N);
  let reflSky = evaluateSkyAndRing(vec3<f32>(R.x, R.y, abs(R.z) + 0.03), normalize(uFrame.sunDirPulse.xyz), t);

  // Murky teal body color (#14444B -> #0B262B) with Beers-law depth opacity
  let murkyShallow = vec3<f32>(0.055, 0.22, 0.24);
  let murkyDeep    = vec3<f32>(0.022, 0.095, 0.115);
  let bodyCol = mix(murkyShallow, murkyDeep, clamp(waterDepth / 0.42, 0.0, 1.0));

  let NdotV = max(dot(N, V), 0.02);
  let fresnel = 0.03 + 0.97 * pow(1.0 - NdotV, 5.0);

  // Subtle shoreline contact foam where waterDepth < 4cm
  let shoreEdge = (1.0 - smoothstep(0.005, 0.055, waterDepth)) * 0.16;
  let waterCol = mix(bodyCol, reflSky * 0.88, clamp(fresnel, 0.04, 0.85)) + vec3<f32>(0.35, 0.45, 0.46) * shoreEdge;

  let alpha = clamp(smoothstep(0.0, 0.04, waterDepth) * mix(0.68, 0.95, clamp(waterDepth / 0.35 + fresnel, 0.0, 1.0)), 0.0, 0.96);
  return vec4<f32>(waterCol, alpha);
}

// ============================================================================
// 3. JACKAL TRANSLUCENT CYAN ENERGY SHIELDS
// ============================================================================
struct ShieldVSIn {
  @location(0) localPos  : vec3<f32>,
  @location(1) localNorm : vec3<f32>,
  @location(2) tagAo     : vec2<f32>,
  @location(3) instPosYaw     : vec4<f32>,
  @location(4) instPrevPosYaw : vec4<f32>,
  @location(5) instTintScale  : vec4<f32>,
  @location(6) instEmissAnim  : vec4<f32>,
};

struct ShieldVSOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) worldPos      : vec3<f32>,
  @location(1) normal        : vec3<f32>,
};

@vertex
fn vs_shield(in : ShieldVSIn) -> ShieldVSOut {
  let c = cos(in.instPosYaw.w);
  let s = sin(in.instPosYaw.w);
  let wp = vec3<f32>(
    in.instPosYaw.x + (in.localPos.x * c - in.localPos.y * s),
    in.instPosYaw.y + (in.localPos.x * s + in.localPos.y * c),
    in.instPosYaw.z + in.localPos.z
  );
  let wn = vec3<f32>(
    in.localNorm.x * c - in.localNorm.y * s,
    in.localNorm.x * s + in.localNorm.y * c,
    in.localNorm.z
  );
  var out : ShieldVSOut;
  out.clipPos = uFrame.viewProj * vec4<f32>(wp, 1.0);
  out.worldPos = wp;
  out.normal = wn;
  return out;
}

@fragment
fn fs_shield(in : ShieldVSOut) -> @location(0) vec4<f32> {
  let fw = max(length(fwidth(in.worldPos)), 0.005);
  let pix = vec2<i32>(in.clipPos.xy);
  let sceneDepth = textureLoad(sceneDepthTex, pix, 0);
  if (in.clipPos.z >= sceneDepth) { discard; }

  let V = normalize(uFrame.camPosTime.xyz - in.worldPos);
  let rim = 1.0 - abs(dot(normalize(in.normal), V));
  let energySwirl = valueNoise2(in.worldPos.yz * 7.5 - vec2<f32>(uFrame.camPosTime.w * 1.4, 0.0)) * (1.0 / (1.0 + fw * 20.0));
  let glow = 0.32 + 1.55 * pow(clamp(rim, 0.0, 1.0), 1.8) + energySwirl * 0.35;
  return vec4<f32>(vec3<f32>(0.12, 1.35, 2.35) * glow, 0.55);
}

// ============================================================================
// 4. INSTANCED ATMOSPHERIC PARTICLES (Rising Embers, Knee-Height Dust Wisps, Plasma Bolts)
// ============================================================================
struct ParticleVSIn {
  @builtin(vertex_index) vid : u32,
  @location(0) posSize       : vec4<f32>, // xyz = center, w = radius
  @location(1) colAlpha      : vec4<f32>, // rgb = color, w = alpha (<0 means additive ember/plasma)
};

struct ParticleVSOut {
  @builtin(position) clipPos : vec4<f32>,
  @location(0) quadUV        : vec2<f32>,
  @location(1) colAlpha      : vec4<f32>,
  @location(2) worldPos      : vec3<f32>,
};

@vertex
fn vs_particle(in : ParticleVSIn) -> ParticleVSOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0, -1.0), vec2<f32>( 1.0,  1.0),
    vec2<f32>(-1.0, -1.0), vec2<f32>( 1.0,  1.0), vec2<f32>(-1.0,  1.0)
  );
  let q = corners[in.vid];

  let toCam = normalize(uFrame.camPosTime.xyz - in.posSize.xyz);
  let right = normalize(cross(vec3<f32>(0.0, 0.0, 1.0), toCam));
  let up    = cross(toCam, right);

  let size = in.posSize.w;
  // Stretch dust wisps horizontally along +X desert wind
  let isDust = select(0.0, 1.0, in.colAlpha.w > 0.0);
  let stretchRight = mix(right, vec3<f32>(1.0, 0.0, 0.0), isDust * 0.45) * (1.0 + isDust * 1.1);
  let wp = in.posSize.xyz + stretchRight * (q.x * size) + up * (q.y * size * (1.0 - isDust * 0.45));

  var out : ParticleVSOut;
  out.clipPos = uFrame.viewProj * vec4<f32>(wp, 1.0);
  out.quadUV = q;
  out.colAlpha = in.colAlpha;
  out.worldPos = wp;
  return out;
}

@fragment
fn fs_particle(in : ParticleVSOut) -> @location(0) vec4<f32> {
  let pix = vec2<i32>(in.clipPos.xy);
  let sceneDepth = textureLoad(sceneDepthTex, pix, 0);
  if (in.clipPos.z >= sceneDepth) { discard; }

  let r2 = dot(in.quadUV, in.quadUV);
  if (r2 > 1.0) { discard; }

  let radial = pow(1.0 - r2, 1.85);
  let rawA = in.colAlpha.w;

  if (rawA < 0.0) {
    // Premultiplied additive glowing ember / plasma tracer
    let intensity = (-rawA) * radial;
    return vec4<f32>(in.colAlpha.rgb * intensity, 0.0);
  } else {
    // Soft depth-faded dust wisp (premultiplied alpha blend)
    let uv = in.clipPos.xy / uFrame.screenJitter.xy;
    let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
    let bgH = uFrame.invViewProj * vec4<f32>(ndc, sceneDepth, 1.0);
    let bgWorld = bgH.xyz / max(bgH.w, 1e-6);
    let softDepth = clamp(distance(bgWorld, uFrame.camPosTime.xyz) - distance(in.worldPos, uFrame.camPosTime.xyz), 0.0, 1.2);
    let a = rawA * radial * softDepth;
    return vec4<f32>(vec3<f32>(0.96, 0.99, 1.0) * a, a);
  }
}