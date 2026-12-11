// Zero-Allocation 5-Pass WebGPU Renderer for Ashen Relay
// Passes:
//   1. 2-Cascade Texel-Snapped Directional CSM Shadows (2048x2048x2 depth32float)
//   2. Main HDR Opaque PBR World + Instanced Entities/Vehicles + Motion Vectors (rgba16float + rg16float + depth32float)
//   3. Blue Daylight Sky (Early-Z) + Murky Teal Water + Energy Shields + Soft Particles
//   4. 4-Mip Karis Anti-Firefly HDR Bloom (rgba16float mip chain)
//   5. Halton(2,3) YCoCg Variance-Clipped TAA + CAS + ACES Tonemap + Blue-Noise Dither + Startup-Atlas HUD

import commonWgsl from './shaders/common.wgsl';
import worldEntitiesWgsl from './shaders/world_entities.wgsl';
import skyWaterFxWgsl from './shaders/sky_water_fx.wgsl';
import postHudWgsl from './shaders/post_hud.wgsl';

import { SUN_DIR, DEG2RAD } from './constants.js';
import {
  HALTON_JITTER_X, HALTON_JITTER_Y,
  mat4Identity, mat4Copy, mat4Multiply, mat4LookAt, mat4PerspectiveZO, mat4Invert,
  computeStabilizedCascadeMatrix
} from './math.js';
import { MAX_INSTANCES, INSTANCE_FLOATS, MAX_PARTICLES, PARTICLE_FLOATS } from './entities_gen.js';
import { createGlyphAtlas, HudBatcher, MAX_HUD_QUADS } from './glyph_atlas.js';

const SHADOW_RES = 2048;
const NUM_TIMESTAMPS = 28;
const QUERY_RESOLVE_BYTES = 256; // 28 * 8 = 224, padded to 256 alignment

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.device = null;
    this.context = null;
    this.swapFormat = 'bgra8unorm';
    this.hasTimestampQuery = false;
    this.adapterDescription = 'WebGPU Adapter';

    this.width = 0;
    this.height = 0;
    this.fixedWidth = 0;
    this.fixedHeight = 0;
    this.frameCount = 0;
    this.taaPing = 0;
    this.resetHistory = true;

    // Preallocated Matrix & Uniform Scratchpads (zero per-frame allocations)
    this.matView = new Float32Array(16);
    this.matProjJittered = new Float32Array(16);
    this.matProjUnjittered = new Float32Array(16);
    this.matVPJittered = new Float32Array(16);
    this.matVPUnjittered = new Float32Array(16);
    this.matPrevVPUnjittered = new Float32Array(16);
    this.matInvVP = new Float32Array(16);
    this.matLightVP0 = new Float32Array(16);
    this.matLightVP1 = new Float32Array(16);

    this.shockwaveAge = -1.0;
    this.frameUniformData = new Float32Array(112); // 448 bytes
    this.shadowUniformData = new Float32Array(128); // 512 bytes (Cascade 0 at 0, Cascade 1 at 64 floats = 256 bytes)
    this.taaUniformData = new Float32Array(8);     // 32 bytes

    // Latest resolved GPU pass timings (ms)
    this.gpuPassMs = new Float64Array(5);
    this.gpuTotalMs = 0;
    this.gpuNonZeroSamples = 0;
    this.onGpuSample = null; // Optional zero-alloc callback(totalMs, pass5Array) for benchmark harness
    this.enableGpuTiming = false;
  }

  async init(worldGeo, entityMeshes, onProgress) {
    if (!navigator.gpu) {
      throw new Error('navigator.gpu is unavailable in this browser.');
    }
    if (onProgress) onProgress(10, 'REQUESTING WEBGPU ADAPTER...');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      throw new Error('No compatible WebGPU hardware adapter found.');
    }

    if (adapter.info) {
      const inf = adapter.info;
      this.adapterDescription = [inf.vendor, inf.architecture, inf.device, inf.description].filter(Boolean).join(' ') || 'WebGPU Adapter';
    }

    const reqFeatures = [];
    if (adapter.features.has('timestamp-query')) {
      reqFeatures.push('timestamp-query');
      this.hasTimestampQuery = true;
    }

    this.device = await adapter.requestDevice({ requiredFeatures: reqFeatures });
    this.context = this.canvas.getContext('webgpu');
    this.swapFormat = navigator.gpu.getPreferredCanvasFormat();

    if (onProgress) onProgress(30, 'UPLOADING PROCEDURAL GEOMETRY & GLYPH ATLAS...');
    this.createStaticBuffers(worldGeo, entityMeshes);

    this.glyphAtlas = createGlyphAtlas(this.device);
    this.hud = new HudBatcher(this.glyphAtlas);

    if (onProgress) onProgress(55, 'COMPILING WGSL SHADERS & PIPELINES...');
    this.createSamplersAndLayouts();
    await this.createPipelines();

    if (this.hasTimestampQuery) {
      this.initTimestampResources();
    }

    this.resizeIfNeeded(true);

    if (onProgress) onProgress(85, 'PRE-WARMING ALL GPU PIPELINES...');
    await this.prewarm();
    if (onProgress) onProgress(100, 'READY');
  }

  createStaticBuffers(worldGeo, entityMeshes) {
    const dev = this.device;
    const mkBuf = (size, usage, src) => {
      const b = dev.createBuffer({ size, usage, mappedAtCreation: !!src });
      if (src) {
        new src.constructor(b.getMappedRange()).set(src);
        b.unmap();
      }
      return b;
    };
    const V = GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST;
    const I = GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST;
    const U = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;

    // 1. Static World Mesh
    this.worldIndexCount = worldGeo.indexCount;
    this.worldVB = mkBuf(worldGeo.vertices.byteLength, V, worldGeo.vertices);
    this.worldIB = mkBuf(worldGeo.indices.byteLength, I, worldGeo.indices);

    // 2. Shared Entity, Vehicle & 13-Weapon Unit Meshes + Dynamic Instance Buffer
    const r = entityMeshes.ranges;
    this.entityRanges = r;
    this.archetypeRanges = [r.grunt, r.jackal, r.elite, r.hunter, r.ghost, r.gungoose, r.phantom];
    for (let i = 0; i < 13; i++) this.archetypeRanges.push(r['wpn_' + i]);
    this.archetypeRanges.push(r.ordnance, r.jackalShield);

    this.entityVB = mkBuf(entityMeshes.vertices.byteLength, V, entityMeshes.vertices);
    this.entityIB = mkBuf(entityMeshes.indices.byteLength, I, entityMeshes.indices);
    this.instanceVB = mkBuf(MAX_INSTANCES * INSTANCE_FLOATS * 4, V);
    this.particleVB = mkBuf(MAX_PARTICLES * PARTICLE_FLOATS * 4, V);

    // 3. Water Planes (West Basin Z=-0.10m, North Ravine Stream Z=-24.85m)
    const waterVerts = new Float32Array([
      -76.0, -25.0, -0.10,  -28.0, -25.0, -0.10,  -28.0,  25.0, -0.10,
      -76.0, -25.0, -0.10,  -28.0,  25.0, -0.10,  -76.0,  25.0, -0.10,
      -82.0,  48.0, -24.85,  82.0,  48.0, -24.85,  82.0,  62.0, -24.85,
      -82.0,  48.0, -24.85,  82.0,  62.0, -24.85, -82.0,  62.0, -24.85
    ]);
    // These water quads belonged to the previous basin map; keep them below Lockout.
    for (let i = 2; i < waterVerts.length; i += 3) waterVerts[i] -= 100.0;
    this.waterVB = mkBuf(waterVerts.byteLength, V, waterVerts);

    // 4. HUD Dynamic Quad Vertex Buffer & Uniform Buffers
    this.hudVB = mkBuf(MAX_HUD_QUADS * 6 * 8 * 4, V);
    this.frameUB = mkBuf(448, U);
    this.shadowUB = mkBuf(512, U);
    this.taaUB = mkBuf(32, U);

    this.bloomUBs = [];
    for (let i = 0; i < 7; i++) this.bloomUBs.push(mkBuf(16, U));

    // 6. Permanent 2048x2048x2 Shadow Map Depth Array
    this.shadowTex = dev.createTexture({
      size: [SHADOW_RES, SHADOW_RES, 2],
      format: 'depth32float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
    });
    this.shadowArrayView = this.shadowTex.createView({ dimension: '2d-array', baseArrayLayer: 0, arrayLayerCount: 2 });
    this.shadowLayerViews = [
      this.shadowTex.createView({ dimension: '2d', baseArrayLayer: 0, arrayLayerCount: 1 }),
      this.shadowTex.createView({ dimension: '2d', baseArrayLayer: 1, arrayLayerCount: 1 })
    ];
  }

  createSamplersAndLayouts() {
    const dev = this.device;
    const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, F = GPUShaderStage.FRAGMENT, V = GPUShaderStage.VERTEX;
    const mkBGL = (entries) => dev.createBindGroupLayout({ entries });
    const mkBG = (layout, resList) => dev.createBindGroup({
      layout,
      entries: resList.map((resource, binding) => ({ binding, resource: resource instanceof GPUBuffer ? { buffer: resource } : resource }))
    });

    this.linearClampSamp = dev.createSampler({
      magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
    });
    this.shadowCmpSamp = dev.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });

    this.bglFrameOnly = mkBGL([{ binding: 0, visibility: VF, buffer: { type: 'uniform' } }]);
    this.bglShadowDynamic = mkBGL([{ binding: 0, visibility: V, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 64 } }]);
    this.bglMainScene = mkBGL([
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 1, visibility: F, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
      { binding: 2, visibility: F, sampler: { type: 'comparison' } }
    ]);
    this.bglFxScene = mkBGL([
      { binding: 0, visibility: VF, buffer: { type: 'uniform' } },
      { binding: 1, visibility: F, texture: { sampleType: 'depth', viewDimension: '2d' } }
    ]);
    this.bglBloom = mkBGL([
      { binding: 0, visibility: F, buffer: { type: 'uniform' } },
      { binding: 1, visibility: F, texture: { sampleType: 'float' } },
      { binding: 2, visibility: F, sampler: { type: 'filtering' } }
    ]);
    this.bglTaa = mkBGL([
      { binding: 0, visibility: F, buffer: { type: 'uniform' } },
      { binding: 1, visibility: F, texture: { sampleType: 'float' } },
      { binding: 2, visibility: F, texture: { sampleType: 'float' } },
      { binding: 3, visibility: F, texture: { sampleType: 'unfilterable-float' } },
      { binding: 4, visibility: F, texture: { sampleType: 'float' } },
      { binding: 5, visibility: F, sampler: { type: 'filtering' } },
      { binding: 6, visibility: F, texture: { sampleType: 'float' } }
    ]);
    this.bglHud = mkBGL([
      { binding: 0, visibility: F, texture: { sampleType: 'float' } },
      { binding: 1, visibility: F, sampler: { type: 'filtering' } }
    ]);

    this.bgFrameOnly = mkBG(this.bglFrameOnly, [this.frameUB]);
    this.bgShadowDynamic = dev.createBindGroup({
      layout: this.bglShadowDynamic,
      entries: [{ binding: 0, resource: { buffer: this.shadowUB, offset: 0, size: 64 } }]
    });
    this.bgMainScene = mkBG(this.bglMainScene, [this.frameUB, this.shadowArrayView, this.shadowCmpSamp]);
    this.bgHud = mkBG(this.bglHud, [this.glyphAtlas.texture.createView(), this.linearClampSamp]);
  }

  async createPipelines() {
    const dev = this.device;

    const worldEntitiesMod = dev.createShaderModule({ code: commonWgsl + '\n' + worldEntitiesWgsl });
    const skyWaterFxMod    = dev.createShaderModule({ code: commonWgsl + '\n' + skyWaterFxWgsl });
    const postHudMod       = dev.createShaderModule({ code: postHudWgsl });

    const worldVertexLayout = {
      arrayStride: 40,
      attributes: [
        { shaderLocation: 0, offset: 0,  format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
        { shaderLocation: 3, offset: 32, format: 'float32'   },
        { shaderLocation: 4, offset: 36, format: 'float32'   }
      ]
    };

    const entityVertexLayouts = [
      {
        arrayStride: 32,
        stepMode: 'vertex',
        attributes: [
          { shaderLocation: 0, offset: 0,  format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x2' }
        ]
      },
      {
        arrayStride: 64,
        stepMode: 'instance',
        attributes: [
          { shaderLocation: 3, offset: 0,  format: 'float32x4' },
          { shaderLocation: 4, offset: 16, format: 'float32x4' },
          { shaderLocation: 5, offset: 32, format: 'float32x4' },
          { shaderLocation: 6, offset: 48, format: 'float32x4' }
        ]
      }
    ];

    const plShadow = dev.createPipelineLayout({ bindGroupLayouts: [this.bglFrameOnly, this.bglShadowDynamic] });
    const plMain   = dev.createPipelineLayout({ bindGroupLayouts: [this.bglMainScene] });
    const plSky    = dev.createPipelineLayout({ bindGroupLayouts: [this.bglFrameOnly] });
    const plFx     = dev.createPipelineLayout({ bindGroupLayouts: [this.bglFxScene] });
    const plBloom  = dev.createPipelineLayout({ bindGroupLayouts: [this.bglBloom] });
    const plTaa    = dev.createPipelineLayout({ bindGroupLayouts: [this.bglTaa] });
    const plHud    = dev.createPipelineLayout({ bindGroupLayouts: [this.bglHud] });

    // Compile all pipelines in parallel via createRenderPipelineAsync
    const [
      worldShadowPipe,
      worldMainPipe,
      entityMainPipe,
      enemyOutlinePipe,
      skyPipe,
      waterPipe,
      shieldPipe,
      particlePipe,
      bloomDownPipe,
      bloomUpPipe,
      taaPipe,
      hudPipe
    ] = await Promise.all([
      dev.createRenderPipelineAsync({
        layout: plShadow,
        vertex: { module: worldEntitiesMod, entryPoint: 'vs_world_shadow', buffers: [worldVertexLayout] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less-equal', depthBias: 2, depthBiasSlopeScale: 2.0 }
      }),
      dev.createRenderPipelineAsync({
        layout: plMain,
        vertex: { module: worldEntitiesMod, entryPoint: 'vs_world_main', buffers: [worldVertexLayout] },
        fragment: {
          module: worldEntitiesMod, entryPoint: 'fs_world_main',
          targets: [{ format: 'rgba16float' }, { format: 'rg16float' }]
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less-equal' }
      }),
      dev.createRenderPipelineAsync({
        layout: plMain,
        vertex: { module: worldEntitiesMod, entryPoint: 'vs_entity_main', buffers: entityVertexLayouts },
        fragment: {
          module: worldEntitiesMod, entryPoint: 'fs_entity_main',
          targets: [{ format: 'rgba16float' }, { format: 'rg16float' }]
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less-equal' }
      }),
      dev.createRenderPipelineAsync({
        layout: plSky,
        vertex: { module: worldEntitiesMod, entryPoint: 'vs_entity_outline', buffers: entityVertexLayouts },
        fragment: { module: worldEntitiesMod, entryPoint: 'fs_entity_outline', targets: [{ format: 'r8unorm' }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' }
      }),
      dev.createRenderPipelineAsync({
        layout: plSky,
        vertex: { module: skyWaterFxMod, entryPoint: 'vs_sky' },
        fragment: {
          module: skyWaterFxMod, entryPoint: 'fs_sky',
          targets: [{ format: 'rgba16float' }, { format: 'rg16float' }]
        },
        primitive: { topology: 'triangle-list' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less-equal' }
      }),
      dev.createRenderPipelineAsync({
        layout: plFx,
        vertex: {
          module: skyWaterFxMod, entryPoint: 'vs_water',
          buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }]
        },
        fragment: {
          module: skyWaterFxMod, entryPoint: 'fs_water',
          targets: [{
            format: 'rgba16float',
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
            }
          }]
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' }
      }),
      dev.createRenderPipelineAsync({
        layout: plFx,
        vertex: { module: skyWaterFxMod, entryPoint: 'vs_shield', buffers: entityVertexLayouts },
        fragment: {
          module: skyWaterFxMod, entryPoint: 'fs_shield',
          targets: [{
            format: 'rgba16float',
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
            }
          }]
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' }
      }),
      dev.createRenderPipelineAsync({
        layout: plFx,
        vertex: {
          module: skyWaterFxMod, entryPoint: 'vs_particle',
          buffers: [{
            arrayStride: 32, stepMode: 'instance',
            attributes: [
              { shaderLocation: 0, offset: 0,  format: 'float32x4' },
              { shaderLocation: 1, offset: 16, format: 'float32x4' }
            ]
          }]
        },
        fragment: {
          module: skyWaterFxMod, entryPoint: 'fs_particle',
          targets: [{
            format: 'rgba16float',
            // Premultiplied alpha + additive dual-mode blend:
            // Dust returns (rgb*a, a) -> rgb*a + dst*(1-a); Embers return (rgb*glow, 0) -> rgb*glow + dst*1!
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
            }
          }]
        },
        primitive: { topology: 'triangle-list', cullMode: 'none' }
      }),
      dev.createRenderPipelineAsync({
        layout: plBloom,
        vertex: { module: postHudMod, entryPoint: 'vs_post' },
        fragment: { module: postHudMod, entryPoint: 'fs_bloom_down', targets: [{ format: 'rgba16float' }] },
        primitive: { topology: 'triangle-list' }
      }),
      dev.createRenderPipelineAsync({
        layout: plBloom,
        vertex: { module: postHudMod, entryPoint: 'vs_post' },
        fragment: {
          module: postHudMod, entryPoint: 'fs_bloom_up',
          targets: [{
            format: 'rgba16float',
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
            }
          }]
        },
        primitive: { topology: 'triangle-list' }
      }),
      dev.createRenderPipelineAsync({
        layout: plTaa,
        vertex: { module: postHudMod, entryPoint: 'vs_post' },
        fragment: {
          module: postHudMod, entryPoint: 'fs_taa_tonemap',
          targets: [{ format: this.swapFormat }, { format: 'rgba16float' }]
        },
        primitive: { topology: 'triangle-list' }
      }),
      dev.createRenderPipelineAsync({
        layout: plHud,
        vertex: {
          module: postHudMod, entryPoint: 'vs_hud',
          buffers: [{
            arrayStride: 32,
            attributes: [
              { shaderLocation: 0, offset: 0,  format: 'float32x2' },
              { shaderLocation: 1, offset: 8,  format: 'float32x2' },
              { shaderLocation: 2, offset: 16, format: 'float32x4' }
            ]
          }]
        },
        fragment: {
          module: postHudMod, entryPoint: 'fs_hud',
          targets: [{
            format: this.swapFormat,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
            }
          }]
        },
        primitive: { topology: 'triangle-list' }
      })
    ]);

    this.worldShadowPipe = worldShadowPipe;
    this.worldMainPipe = worldMainPipe;
    this.entityMainPipe = entityMainPipe;
    this.enemyOutlinePipe = enemyOutlinePipe;
    this.skyPipe = skyPipe;
    this.waterPipe = waterPipe;
    this.shieldPipe = shieldPipe;
    this.particlePipe = particlePipe;
    this.bloomDownPipe = bloomDownPipe;
    this.bloomUpPipe = bloomUpPipe;
    this.taaPipe = taaPipe;
    this.hudPipe = hudPipe;
  }

  initTimestampResources() {
    const dev = this.device;
    this.querySet = dev.createQuerySet({ type: 'timestamp', count: NUM_TIMESTAMPS });
    this.queryResolveBuf = dev.createBuffer({
      size: QUERY_RESOLVE_BYTES,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC
    });

    // 4-slot MAP_READ ring buffer with pre-bound zero-alloc handlers
    this.tsRing = [];
    for (let i = 0; i < 4; i++) {
      const buf = dev.createBuffer({
        size: QUERY_RESOLVE_BYTES,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
      });
      const slot = { buf, state: 0, onMapped: null }; // state: 0=free, 1=submitted/mapping
      slot.onMapped = () => {
        const range = new BigInt64Array(slot.buf.getMappedRange());
        const t = (idx) => Number(range[idx * 2 + 1] - range[idx * 2]) * 1e-6;
        const p0 = t(0) + t(1);
        const p1 = t(2);
        const p2 = t(3) + t(4);
        const p3 = t(5) + t(6) + t(7) + t(8) + t(9) + t(10) + t(11);
        const p4 = t(12) + Math.max(0, t(13));
        const fullSpan = Number(range[25] - range[0]) * 1e-6;
        slot.buf.unmap();
        slot.state = 0;

        // Only record hardware timestamp samples when browser has NOT zeroed query values for privacy
        const total = (p0 + p1 + p2 + p3 + p4) > 0 ? (p0 + p1 + p2 + p3 + p4) : fullSpan;
        if (total > 0.0001 && total < 500.0 && p0 >= 0 && p1 >= 0 && p2 >= 0 && p3 >= 0 && p4 >= 0) {
          this.gpuNonZeroSamples++;
          this.gpuPassMs[0] = p0;
          this.gpuPassMs[1] = p1;
          this.gpuPassMs[2] = p2;
          this.gpuPassMs[3] = p3;
          this.gpuPassMs[4] = p4;
          this.gpuTotalMs = total;
          if (this.onGpuSample) {
            this.onGpuSample(this.gpuTotalMs, this.gpuPassMs);
          }
        }
      };
      this.tsRing.push(slot);
    }
    this.tsCursor = 0;
  }

  resizeIfNeeded(force = false, resScale = 1.0) {
    let targetW, targetH;
    if (this.fixedWidth > 0 && this.fixedHeight > 0) {
      targetW = this.fixedWidth;
      targetH = this.fixedHeight;
    } else {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      targetW = Math.max(64, Math.floor(this.canvas.clientWidth * dpr * resScale));
      targetH = Math.max(64, Math.floor(this.canvas.clientHeight * dpr * resScale));
    }
    if (!force && targetW === this.width && targetH === this.height) return;

    this.width = targetW;
    this.height = targetH;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    this.resetHistory = true;

    this.context.configure({
      device: this.device,
      format: this.swapFormat,
      alphaMode: 'opaque'
    });

    // Destroy old screen-sized textures cleanly
    if (this.hdrTex) {
      this.hdrTex.destroy();
      this.velTex.destroy();
      this.depthTex.destroy();
      this.taaHistTex[0].destroy();
      this.taaHistTex[1].destroy();
      for (let i = 0; i < 4; i++) this.bloomTex[i].destroy();
      this.enemyOutlineTex.destroy();
    }

    const dev = this.device;
    const W = this.width, H = this.height;
    const RT = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const mkTex = (w, h, format) => dev.createTexture({ size: [w, h, 1], format, usage: RT });
    const mkBG = (layout, resList) => dev.createBindGroup({
      layout,
      entries: resList.map((resource, binding) => ({ binding, resource: resource instanceof GPUBuffer ? { buffer: resource } : resource }))
    });

    this.hdrTex = mkTex(W, H, 'rgba16float');
    this.hdrView = this.hdrTex.createView();
    this.velTex = mkTex(W, H, 'rg16float');
    this.velView = this.velTex.createView();
    this.depthTex = mkTex(W, H, 'depth32float');
    this.depthView = this.depthTex.createView();
    this.enemyOutlineTex = mkTex(W, H, 'r8unorm');
    this.enemyOutlineView = this.enemyOutlineTex.createView();

    this.taaHistTex = [mkTex(W, H, 'rgba16float'), mkTex(W, H, 'rgba16float')];
    this.taaHistViews = [this.taaHistTex[0].createView(), this.taaHistTex[1].createView()];

    // 4-Mip HDR Bloom chain (1/2, 1/4, 1/8, 1/16)
    this.bloomTex = [];
    this.bloomViews = [];
    this.bloomSizes = [];
    let bw = W, bh = H;
    for (let i = 0; i < 4; i++) {
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
      this.bloomSizes.push([bw, bh]);
      const bt = mkTex(bw, bh, 'rgba16float');
      this.bloomTex.push(bt);
      this.bloomViews.push(bt.createView());
    }

    const tmpBloom = new Float32Array(4);
    this.bgBloomDown = [];
    for (let i = 0; i < 4; i++) {
      const srcW = i === 0 ? W : this.bloomSizes[i - 1][0];
      const srcH = i === 0 ? H : this.bloomSizes[i - 1][1];
      tmpBloom[0] = 1.0 / srcW; tmpBloom[1] = 1.0 / srcH; tmpBloom[2] = 1.15; tmpBloom[3] = i;
      dev.queue.writeBuffer(this.bloomUBs[i], 0, tmpBloom);
      this.bgBloomDown.push(mkBG(this.bglBloom, [this.bloomUBs[i], i === 0 ? this.hdrView : this.bloomViews[i - 1], this.linearClampSamp]));
    }

    this.bgBloomUp = [];
    for (let i = 0; i < 3; i++) {
      const srcMip = 3 - i;
      tmpBloom[0] = 1.0 / this.bloomSizes[srcMip][0]; tmpBloom[1] = 1.0 / this.bloomSizes[srcMip][1]; tmpBloom[2] = 0.0; tmpBloom[3] = srcMip;
      dev.queue.writeBuffer(this.bloomUBs[4 + i], 0, tmpBloom);
      this.bgBloomUp.push(mkBG(this.bglBloom, [this.bloomUBs[4 + i], this.bloomViews[srcMip], this.linearClampSamp]));
    }

    this.bgFxScene = mkBG(this.bglFxScene, [this.frameUB, this.depthView]);
    this.bgTaaPing = [
      mkBG(this.bglTaa, [this.taaUB, this.hdrView, this.taaHistViews[1], this.velView, this.bloomViews[0], this.linearClampSamp, this.enemyOutlineView]),
      mkBG(this.bglTaa, [this.taaUB, this.hdrView, this.taaHistViews[0], this.velView, this.bloomViews[0], this.linearClampSamp, this.enemyOutlineView])
    ];

    this.buildPreallocatedPassDescriptors();
  }

  // Preallocate ALL GPURenderPassDescriptor objects once per resize so renderFrame() allocates 0 JS objects!
  buildPreallocatedPassDescriptors() {
    const tsPair = (pairIdx) => this.hasTimestampQuery
      ? { querySet: this.querySet, beginningOfPassWriteIndex: pairIdx * 2, endOfPassWriteIndex: pairIdx * 2 + 1 }
      : undefined;

    this.passDescShadow = [0, 1].map((layer) => ({
      colorAttachments: [],
      depthStencilAttachment: {
        view: this.shadowLayerViews[layer],
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store'
      },
      timestampWrites: tsPair(layer)
    }));

    this.passDescMain = {
      colorAttachments: [
        { view: this.hdrView, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' },
        { view: this.velView, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }
      ],
      depthStencilAttachment: {
        view: this.depthView,
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store'
      },
      timestampWrites: tsPair(2)
    };

    this.passDescSky = {
      colorAttachments: [
        { view: this.hdrView, loadOp: 'load', storeOp: 'store' },
        { view: this.velView, loadOp: 'load', storeOp: 'store' }
      ],
      depthStencilAttachment: {
        view: this.depthView,
        depthLoadOp: 'load',
        depthStoreOp: 'store'
      },
      timestampWrites: tsPair(3)
    };

    this.passDescFx = {
      colorAttachments: [
        { view: this.hdrView, loadOp: 'load', storeOp: 'store' }
      ],
      timestampWrites: tsPair(4)
    };

    this.passDescEnemyOutline = {
      colorAttachments: [{
        view: this.enemyOutlineView,
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: 'clear', storeOp: 'store'
      }]
    };

    this.passDescBloomDown = [0, 1, 2, 3].map((i) => ({
      colorAttachments: [
        { view: this.bloomViews[i], clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }
      ],
      timestampWrites: tsPair(5 + i)
    }));

    this.passDescBloomUp = [0, 1, 2].map((i) => ({
      colorAttachments: [
        { view: this.bloomViews[2 - i], loadOp: 'load', storeOp: 'store' }
      ],
      timestampWrites: tsPair(9 + i)
    }));

    this.taaColorAttach0 = { view: null, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' };
    this.taaColorAttach1 = { view: null, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' };
    this.passDescTaa = {
      colorAttachments: [this.taaColorAttach0, this.taaColorAttach1],
      timestampWrites: tsPair(12)
    };

    // Dedicated 1-attachment HUD overlay pass onto swapchain (avoids 2-target pipeline mismatch with TAA history!)
    this.hudColorAttach0 = { view: null, loadOp: 'load', storeOp: 'store' };
    this.passDescHud = {
      colorAttachments: [this.hudColorAttach0],
      timestampWrites: tsPair(13)
    };
  }

  async prewarm() {
    // Draw a warm-up frame exercising every single pipeline (world, entities, shields, particles, HUD, bloom, TAA)
    const dummyWorld = {
      totalInstances: 1,
      instanceData: new Float32Array(MAX_INSTANCES * INSTANCE_FLOATS),
      batchStart: new Uint32Array(22),
      batchCount: new Uint32Array(22).fill(1),
      activeParticles: 1,
      particleData: new Float32Array(MAX_PARTICLES * PARTICLE_FLOATS)
    };
    dummyWorld.instanceData[11] = 0.001; // tiny scale offscreen/invisible
    this.hud.begin(this.width, this.height);
    this.hud.drawRect(0, 0, 1, 1, 0, 0, 0, 0);

    const prevTiming = this.enableGpuTiming;
    this.enableGpuTiming = false;
    this.renderFrame(0, -45, 5, 1.57, 0.0, 78, 0.0, dummyWorld, true);
    await this.device.queue.onSubmittedWorkDone();
    this.enableGpuTiming = prevTiming;
    this.resetHistory = true;
    this.frameCount = 0;
  }

  // Zero-Allocation Steady-State Render Frame
  renderFrame(camX, camY, camZ, yawRad, pitchRad, fovDeg, timeSec, entityWorld, drawHud = false, taaFeedbackOverride = -1, brightnessMult = 1.0) {
    const dev = this.device;
    const W = this.width, H = this.height;
    const aspect = W / H;
    const aliveEnemyCount = entityWorld.aliveEnemyCount ? entityWorld.aliveEnemyCount() : 0;
    const drawEnemyOutline = aliveEnemyCount > 0 && aliveEnemyCount <= 10;

    // Camera forward vector (+X=East, +Y=North, +Z=Up)
    const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
    const fwdX = Math.cos(yawRad) * cp;
    const fwdY = Math.sin(yawRad) * cp;
    const fwdZ = sp;

    mat4LookAt(this.matView, camX, camY, camZ, camX + fwdX, camY + fwdY, camZ + fwdZ, 0, 0, 1);

    // Halton(2,3) Subpixel Jitter for Temporal Anti-Aliasing (zero shimmer!)
    const jIdx = this.frameCount & 15;
    const jxNdc = (HALTON_JITTER_X[jIdx] * 2.0) / W;
    const jyNdc = (HALTON_JITTER_Y[jIdx] * 2.0) / H;

    const fovRad = fovDeg * DEG2RAD;
    mat4PerspectiveZO(this.matProjUnjittered, fovRad, aspect, 0.08, 420.0, 0.0, 0.0);
    mat4PerspectiveZO(this.matProjJittered, fovRad, aspect, 0.08, 420.0, jxNdc, jyNdc);

    mat4Multiply(this.matVPUnjittered, this.matProjUnjittered, this.matView);
    mat4Multiply(this.matVPJittered, this.matProjJittered, this.matView);
    mat4Invert(this.matInvVP, this.matVPUnjittered);

    if (this.resetHistory) {
      mat4Copy(this.matPrevVPUnjittered, this.matVPUnjittered);
    }

    // Compute 2 Texel-Snapped Directional Shadow Cascade Matrices
    computeStabilizedCascadeMatrix(
      this.matLightVP0, camX, camY, camZ, fwdX, fwdY, fwdZ,
      SUN_DIR[0], SUN_DIR[1], SUN_DIR[2], 14.0, 28.0, SHADOW_RES
    );
    computeStabilizedCascadeMatrix(
      this.matLightVP1, camX, camY, camZ, fwdX, fwdY, fwdZ,
      SUN_DIR[0], SUN_DIR[1], SUN_DIR[2], 32.0, 118.0, SHADOW_RES
    );

    // Pack FrameUniforms (112 floats = 448 bytes)
    const fu = this.frameUniformData;
    fu.set(this.matVPJittered, 0);
    fu.set(this.matVPUnjittered, 16);
    fu.set(this.matPrevVPUnjittered, 32);
    fu.set(this.matInvVP, 48);
    fu.set(this.matLightVP0, 64);
    fu.set(this.matLightVP1, 80);
    fu[96]  = camX; fu[97] = camY; fu[98] = camZ; fu[99] = timeSec;
    // 4-second cyan Relay Platform seam pulse (Doc Section 2A: pulses slowly every 4 seconds)
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * (Math.PI * 2.0 / 4.0));
    fu[100] = SUN_DIR[0]; fu[101] = SUN_DIR[1]; fu[102] = SUN_DIR[2]; fu[103] = pulse;
    fu[104] = W; fu[105] = H; fu[106] = jxNdc; fu[107] = jyNdc;

    const feedback = this.resetHistory ? 0.0 : (taaFeedbackOverride >= 0 ? taaFeedbackOverride : 0.88);
    fu[108] = 0.0; fu[109] = 0.0; fu[110] = feedback; fu[111] = this.shockwaveAge;
    dev.queue.writeBuffer(this.frameUB, 0, fu.buffer, 0, 448);

    // Pack dynamic ShadowUniforms (Cascade 0 at float 0, Cascade 1 at float 64 = byte 256)
    this.shadowUniformData.set(this.matLightVP0, 0);
    this.shadowUniformData.set(this.matLightVP1, 64);
    dev.queue.writeBuffer(this.shadowUB, 0, this.shadowUniformData.buffer, 0, 512);

    // Pack TAA + Tonemap Uniforms
    const tu = this.taaUniformData;
    tu[0] = W; tu[1] = H; tu[2] = 1.0 / W; tu[3] = 1.0 / H;
    tu[4] = feedback;
    tu[5] = 0.28; // Bloom composite intensity
    tu[6] = brightnessMult;
    tu[7] = (this.frameCount & 63) + (drawEnemyOutline ? 64 : 0);
    dev.queue.writeBuffer(this.taaUB, 0, tu.buffer, 0, 32);

    // Upload Entity Instances & Particles (contiguous preallocated Float32Array slices)
    const totalInst = entityWorld.totalInstances;
    if (totalInst > 0) {
      dev.queue.writeBuffer(this.instanceVB, 0, entityWorld.instanceData.buffer, 0, totalInst * INSTANCE_FLOATS * 4);
    }
    const activeParts = entityWorld.activeParticles;
    if (activeParts > 0) {
      dev.queue.writeBuffer(this.particleVB, 0, entityWorld.particleData.buffer, 0, activeParts * PARTICLE_FLOATS * 4);
    }
    if (drawHud && this.hud.quadCount > 0) {
      dev.queue.writeBuffer(this.hudVB, 0, this.hud.verts.buffer, 0, this.hud.quadCount * 48 * 4);
    }

    const enc = dev.createCommandEncoder();

    // =========================================================================
    // PASS 1: 2-Cascade Directional Shadow Maps (2048x2048x2)
    // =========================================================================
    for (let c = 0; c < 2; c++) {
      const sp = enc.beginRenderPass(this.passDescShadow[c]);
      sp.setPipeline(this.worldShadowPipe);
      sp.setBindGroup(0, this.bgFrameOnly);
      sp.setBindGroup(1, this.bgShadowDynamic, [c * 256]);
      sp.setVertexBuffer(0, this.worldVB);
      sp.setIndexBuffer(this.worldIB, 'uint32');
      sp.drawIndexed(this.worldIndexCount);

      // Characters, vehicles, and all weapons are excluded from shadow casting.
      sp.end();
    }

    // =========================================================================
    // PASS 2: Main HDR Opaque PBR World + Instanced Entities & Vehicles
    // =========================================================================
    {
      const mp = enc.beginRenderPass(this.passDescMain);
      mp.setPipeline(this.worldMainPipe);
      mp.setBindGroup(0, this.bgMainScene);
      mp.setVertexBuffer(0, this.worldVB);
      mp.setIndexBuffer(this.worldIB, 'uint32');
      mp.drawIndexed(this.worldIndexCount);

      if (totalInst > 0) {
        mp.setPipeline(this.entityMainPipe);
        mp.setVertexBuffer(0, this.entityVB);
        mp.setVertexBuffer(1, this.instanceVB);
        mp.setIndexBuffer(this.entityIB, 'uint32');
        for (let arch = 0; arch < 21; arch++) {
          const cnt = entityWorld.batchCount[arch];
          if (cnt > 0) {
            const rng = this.archetypeRanges[arch];
            mp.drawIndexed(rng.indexCount, cnt, rng.firstIndex, 0, entityWorld.batchStart[arch]);
          }
        }
      }
      mp.end();
    }

    // Render an unoccluded enemy-only mask so the post pass can draw a true
    // silhouette outline through walls when ten or fewer enemies remain.
    {
      const outlinePass = enc.beginRenderPass(this.passDescEnemyOutline);
      if (drawEnemyOutline) {
        outlinePass.setPipeline(this.enemyOutlinePipe);
        outlinePass.setBindGroup(0, this.bgFrameOnly);
        outlinePass.setVertexBuffer(0, this.entityVB);
        outlinePass.setVertexBuffer(1, this.instanceVB);
        outlinePass.setIndexBuffer(this.entityIB, 'uint32');
        for (let arch = 0; arch < 4; arch++) {
          const count = entityWorld.batchCount[arch];
          if (count > 0) {
            const range = this.archetypeRanges[arch];
            outlinePass.drawIndexed(range.indexCount, count, range.firstIndex, 0, entityWorld.batchStart[arch]);
          }
        }
      }
      outlinePass.end();
    }

    // =========================================================================
    // PASS 3A: Blue Daylight Sky (Early-Z hardware depth reject at Z = 1.0)
    // PASS 3B: Murky Teal Water + Jackal Energy Shields + Atmospheric Particles
    // =========================================================================
    {
      const skp = enc.beginRenderPass(this.passDescSky);
      skp.setPipeline(this.skyPipe);
      skp.setBindGroup(0, this.bgFrameOnly);
      skp.draw(3);
      skp.end();

      const fxp = enc.beginRenderPass(this.passDescFx);
      fxp.setBindGroup(0, this.bgFxScene);

      // Murky Teal Water (West Basin & North Ravine Trickle)
      fxp.setPipeline(this.waterPipe);
      fxp.setVertexBuffer(0, this.waterVB);
      fxp.draw(12);

      // Jackal Translucent Cyan Arm Shields
      const shieldCnt = entityWorld.batchCount[21];
      if (shieldCnt > 0) {
        const rng = this.archetypeRanges[21];
        fxp.setPipeline(this.shieldPipe);
        fxp.setVertexBuffer(0, this.entityVB);
        fxp.setVertexBuffer(1, this.instanceVB);
        fxp.setIndexBuffer(this.entityIB, 'uint32');
        fxp.drawIndexed(rng.indexCount, shieldCnt, rng.firstIndex, 0, entityWorld.batchStart[21]);
      }

      // Rising Embers, Knee-Height Dust Wisps, and Plasma Bolts
      if (activeParts > 0) {
        fxp.setPipeline(this.particlePipe);
        fxp.setVertexBuffer(0, this.particleVB);
        fxp.draw(6, activeParts);
      }
      fxp.end();
    }

    // =========================================================================
    // PASS 4: 4-Mip Karis Anti-Firefly HDR Bloom
    // =========================================================================
    for (let i = 0; i < 4; i++) {
      const bp = enc.beginRenderPass(this.passDescBloomDown[i]);
      bp.setPipeline(this.bloomDownPipe);
      bp.setBindGroup(0, this.bgBloomDown[i]);
      bp.draw(3);
      bp.end();
    }
    for (let i = 0; i < 3; i++) {
      const bp = enc.beginRenderPass(this.passDescBloomUp[i]);
      bp.setPipeline(this.bloomUpPipe);
      bp.setBindGroup(0, this.bgBloomUp[i]);
      bp.draw(3);
      bp.end();
    }

    // =========================================================================
    // PASS 5: TAA Resolve + CAS + ACES Tonemap + Blue-Noise Dither + HUD
    // =========================================================================
    const swapView = this.context.getCurrentTexture().createView();
    const ping = this.taaPing;
    this.taaColorAttach0.view = swapView;
    this.taaColorAttach1.view = this.taaHistViews[ping];

    {
      const tp = enc.beginRenderPass(this.passDescTaa);
      tp.setPipeline(this.taaPipe);
      tp.setBindGroup(0, this.bgTaaPing[ping]);
      tp.draw(3);
      tp.end();
    }

    if (drawHud && this.hud.quadCount > 0) {
      this.hudColorAttach0.view = swapView;
      const hp = enc.beginRenderPass(this.passDescHud);
      hp.setPipeline(this.hudPipe);
      hp.setBindGroup(0, this.bgHud);
      hp.setVertexBuffer(0, this.hudVB);
      hp.draw(this.hud.quadCount * 6);
      hp.end();
    }

    // Async GPU Timestamp Query Resolve (only mapped when telemetry/bench is active)
    let mapSlot = null;
    if (this.hasTimestampQuery && this.enableGpuTiming) {
      enc.resolveQuerySet(this.querySet, 0, NUM_TIMESTAMPS, this.queryResolveBuf, 0);
      const slot = this.tsRing[this.tsCursor];
      if (slot.state === 0) {
        enc.copyBufferToBuffer(this.queryResolveBuf, 0, slot.buf, 0, QUERY_RESOLVE_BYTES);
        slot.state = 1;
        mapSlot = slot;
        this.tsCursor = (this.tsCursor + 1) & 3;
      }
    }

    dev.queue.submit([enc.finish()]);

    if (mapSlot !== null) {
      mapSlot.buf.mapAsync(GPUMapMode.READ).then(mapSlot.onMapped);
    }

    mat4Copy(this.matPrevVPUnjittered, this.matVPUnjittered);
    this.taaPing = 1 - ping;
    this.resetHistory = false;
    this.frameCount++;
  }
}
