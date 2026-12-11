// Shared FrameUniforms, CSM PCF Shadows, Daylight PBR Lighting, and Aerial Fog
// World Space: +X = East, +Y = North, +Z = Up (meters)

struct FrameUniforms {
  viewProj         : mat4x4<f32>,
  unjitteredVP     : mat4x4<f32>,
  prevUnjitteredVP : mat4x4<f32>,
  invViewProj      : mat4x4<f32>,
  lightVP0         : mat4x4<f32>,
  lightVP1         : mat4x4<f32>,
  camPosTime       : vec4<f32>, // xyz = camPos, w = timeSec
  sunDirPulse      : vec4<f32>, // xyz = sunDir (12 deg W), w = relayPulse [0..1]
  screenJitter     : vec4<f32>, // xy = screen (w,h), zw = jitterNdc
  prevJitterParams : vec4<f32>, // xy = prevJitterNdc, z = taaFeedback, w = shockwaveAge
};

const PI : f32 = 3.14159265359;

// 16-tap Vogel disk offsets (constant Golden Angle spiral for smooth, non-shimmering soft shadow penumbra)
fn vogelDiskOffset(idx : i32, rotAngle : f32) -> vec2<f32> {
  let r = sqrt((f32(idx) + 0.5) / 16.0);
  let theta = f32(idx) * 2.39996323 + rotAngle;
  return vec2<f32>(cos(theta), sin(theta)) * r;
}

fn hash12(p : vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn hash22(p : vec2<f32>) -> vec2<f32> {
  var p3 = fract(vec3<f32>(p.xyx) * vec3<f32>(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

fn valueNoise2(p : vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash12(i);
  let b = hash12(i + vec2<f32>(1.0, 0.0));
  let c = hash12(i + vec2<f32>(0.0, 1.0));
  let d = hash12(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbmNoise2(p : vec2<f32>) -> f32 {
  var val = 0.0;
  var amp = 0.5;
  var pos = p;
  for (var i = 0; i < 4; i++) {
    val += amp * valueNoise2(pos);
    pos = pos * 2.03 + vec2<f32>(13.7, 9.2);
    amp *= 0.5;
  }
  return val;
}

// Sample single shadow cascade using textureSampleCompareLevel (valid in any control flow in Naga/Dawn!)
fn sampleCascadePCF(
  shadowTex : texture_depth_2d_array,
  shadowSamp : sampler_comparison,
  lightVP : mat4x4<f32>,
  worldPos : vec3<f32>,
  normal : vec3<f32>,
  sunDir : vec3<f32>,
  layer : i32,
  filterRadiusUV : f32,
  normalOffsetScale : f32
) -> f32 {
  let ndl = max(dot(normal, sunDir), 0.0);
  let slopeScale = clamp(1.0 - ndl, 0.15, 1.0);
  let biasedWorld = worldPos + normal * (normalOffsetScale * (0.45 + slopeScale));
  let lc = lightVP * vec4<f32>(biasedWorld, 1.0);
  let proj = lc.xyz / max(lc.w, 1e-5);
  let uv = vec2<f32>(proj.x * 0.5 + 0.5, 0.5 - proj.y * 0.5);
  let depthRef = proj.z - (0.00055 + 0.0012 * slopeScale);

  // Outside cascade bounds => unshadowed fallback
  let inBounds = all(uv > vec2<f32>(0.01)) && all(uv < vec2<f32>(0.99)) && proj.z > 0.0 && proj.z < 0.999;

  // World-anchored spatial rotation (no temporal jitter flicker!)
  let rot = hash12(floor(worldPos.xy * 17.0)) * 6.2831853;
  var sum = 0.0;
  for (var i = 0; i < 12; i++) {
    let r = sqrt((f32(i) + 0.5) / 12.0);
    let th = f32(i) * 2.39996323 + rot;
    let off = vec2<f32>(cos(th), sin(th)) * (r * filterRadiusUV);
    sum += textureSampleCompareLevel(shadowTex, shadowSamp, clamp(uv + off, vec2<f32>(0.001), vec2<f32>(0.999)), layer, clamp(depthRef, 0.0001, 0.9999));
  }
  return select(1.0, sum / 12.0, inBounds);
}

fn evaluateCascadedShadow(
  shadowTex : texture_depth_2d_array,
  shadowSamp : sampler_comparison,
  u : FrameUniforms,
  worldPos : vec3<f32>,
  normal : vec3<f32>
) -> f32 {
  let camDist = distance(worldPos, u.camPosTime.xyz);
  let s0 = sampleCascadePCF(shadowTex, shadowSamp, u.lightVP0, worldPos, normal, u.sunDirPulse.xyz, 0, 1.45 / 2048.0, 0.045);
  let s1 = sampleCascadePCF(shadowTex, shadowSamp, u.lightVP1, worldPos, normal, u.sunDirPulse.xyz, 1, 1.35 / 2048.0, 0.14);
  let blend = smoothstep(23.0, 29.0, camDist);
  return mix(s0, s1, blend);
}

// Cook-Torrance GGX PBR + Daylight Sky/Canyon Hemisphere + Point Accent Lights
fn shadeDaylightPBR(
  u : FrameUniforms,
  worldPos : vec3<f32>,
  N : vec3<f32>,
  albedo : vec3<f32>,
  roughness : f32,
  metallic : f32,
  ao : f32,
  emissive : vec3<f32>,
  shadow : f32
) -> vec3<f32> {
  let V = normalize(u.camPosTime.xyz - worldPos);
  let L = normalize(u.sunDirPulse.xyz);
  let H = normalize(V + L);

  let NdotL = max(dot(N, L), 0.0);
  let NdotV = max(dot(N, V), 1e-4);
  let NdotH = max(dot(N, H), 0.0);
  let VdotH = max(dot(V, H), 0.0);

  let r = clamp(roughness, 0.06, 0.99);
  let a = r * r;
  let a2 = a * a;

  // GGX NDF
  let denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
  let D = a2 / max(PI * denom * denom, 1e-5);

  // Smith Schlick-GGX Geometry
  let k = ((r + 1.0) * (r + 1.0)) * 0.125;
  let Gv = NdotV / (NdotV * (1.0 - k) + k);
  let Gl = NdotL / (NdotL * (1.0 - k) + k);
  let G = Gv * Gl;

  // Fresnel
  let F0 = mix(vec3<f32>(0.04), albedo, metallic);
  let F = F0 + (1.0 - F0) * pow(clamp(1.0 - VdotH, 0.0, 1.0), 5.0);

  let spec = (D * G * F) / max(4.0 * NdotV * NdotL, 1e-4);
  let kD = (vec3<f32>(1.0) - F) * (1.0 - metallic);
  let diff = kD * albedo / PI;

  // Neutral afternoon sunlight.
  let sunColor = vec3<f32>(3.65, 3.90, 4.35);
  var color = (diff + spec) * sunColor * NdotL * shadow;

  // Analytical blue-sky hemisphere and neutral ground bounce.
  let skyZenith  = vec3<f32>(0.32, 0.50, 0.88);
  let skyWest    = vec3<f32>(0.66, 0.78, 1.02);
  let groundRust = vec3<f32>(0.22, 0.23, 0.20);
  let westWeight = clamp(-N.x * 0.5 + 0.5, 0.0, 1.0);
  let hemiSky = mix(skyZenith, skyWest, pow(westWeight, 1.6) * (1.0 - max(N.z, 0.0) * 0.55));
  let irr = mix(groundRust, hemiSky, clamp(N.z * 0.5 + 0.5, 0.0, 1.0));

  // Analytical environment reflection approximation for metals / smooth surfaces
  let R = reflect(-V, N);
  let rWest = clamp(-R.x * 0.5 + 0.5, 0.0, 1.0);
  let envColor = mix(skyZenith * 1.15, vec3<f32>(0.68, 0.80, 1.05), pow(rWest, 2.4) * clamp(1.0 - abs(R.z), 0.0, 1.0));
  let envFresnel = F0 + (max(vec3<f32>(1.0 - r), F0) - F0) * pow(1.0 - NdotV, 5.0);

  color += (kD * albedo * irr * 0.85 + envColor * envFresnel * (1.0 - r * 0.72) * 0.55) * ao;

  // Dynamic Local Point Lights:
  // 1) Central Relay Obelisk & Deck Cyan Pulse (0, 0, 5.5)
  {
    let lVec = vec3<f32>(0.0, 0.0, 5.5) - worldPos;
    let d2 = dot(lVec, lVec);
    let atten = 1.0 / (1.0 + d2 * 0.0085);
    let pulse = 0.65 + 0.55 * u.sunDirPulse.w;
    color += albedo * vec3<f32>(0.05, 0.72, 0.95) * max(dot(N, normalize(lVec)), 0.0) * atten * pulse;
  }
  // 2) West Basin Purple Concord Staging Pad Glow (-58.5, -1.0, 1.4)
  {
    let lVec = vec3<f32>(-58.5, -1.0, 1.4) - worldPos;
    let d2 = dot(lVec, lVec);
    let atten = 1.0 / (1.0 + d2 * 0.03);
    color += albedo * vec3<f32>(0.68, 0.18, 1.05) * max(dot(N, normalize(lVec)), 0.0) * atten;
  }
  // 3) Crashed Hauler Burning Breach Firelight (-50.4, 7.6, 1.8)
  {
    let flicker = 0.85 + 0.15 * sin(u.camPosTime.w * 11.3) * cos(u.camPosTime.w * 7.1);
    let lVec = vec3<f32>(-50.4, 7.6, 1.8) - worldPos;
    let d2 = dot(lVec, lVec);
    let atten = 1.0 / (1.0 + d2 * 0.025);
    color += albedo * vec3<f32>(0.82, 0.49, 0.25) * max(dot(N, normalize(lVec)), 0.0) * atten * flicker;
  }

  // Round-start Obelisk Shockwave Ring cue (if shockwaveAge in [0..2.5s])
  if (u.prevJitterParams.w >= 0.0 && u.prevJitterParams.w < 2.5) {
    let swR = u.prevJitterParams.w * 28.0;
    let rHoriz = length(worldPos.xy);
    let ringBand = exp(-abs(rHoriz - swR) * 1.1) * (1.0 - u.prevJitterParams.w / 2.5);
    color += vec3<f32>(0.45, 0.95, 1.25) * ringBand * 1.4;
  }

  color += emissive;

  // Light atmospheric perspective.
  let dist = distance(worldPos, u.camPosTime.xyz);
  let viewDir = normalize(worldPos - u.camPosTime.xyz);
  let sunAlign = pow(clamp(dot(viewDir, L), 0.0, 1.0), 3.0);
  let hazeColor = mix(vec3<f32>(0.35, 0.45, 0.66), vec3<f32>(0.62, 0.75, 0.96), clamp(-viewDir.x * 0.5 + 0.5, 0.0, 1.0) * 0.45 + sunAlign * 0.20);

  // Distance aerial extinction
  let distFog = 1.0 - exp(-dist * 0.0022);
  // Thin knee-height (Z < 1.3m) desert dust layer drifting west-to-east (+X)
  let lowLayer = exp(-max(worldPos.z + 0.2, 0.0) * 1.15) * clamp(dist * 0.010, 0.0, 0.20);
  let windDrift = valueNoise2(worldPos.xy * 0.12 - vec2<f32>(u.camPosTime.w * 0.55, 0.0));
  let dustAmt = clamp(distFog + lowLayer * (0.65 + 0.5 * windDrift), 0.0, 0.82);

  return mix(color, hazeColor, dustAmt);
}
