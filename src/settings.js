// Settings, Rebindable Controls (KBM & Controller), Touch Layout, and IndexedDB Persistence (Doc Sections 12-17)

export const DEFAULT_KBM_BINDINGS = {
  moveForward:  ['KeyW', 'ArrowUp'],
  moveBack:     ['KeyS', 'ArrowDown'],
  strafeLeft:   ['KeyA', 'ArrowLeft'],
  strafeRight:  ['KeyD', 'ArrowRight'],
  fire:         ['Mouse0', ''],
  aim:          ['Mouse2', ''],
  jump:         ['Space', ''],
  crouch:       ['KeyC', 'ControlLeft'],
  melee:        ['KeyV', 'Mouse3'],
  reload:       ['KeyR', ''],
  interact:     ['KeyE', ''],
  grenade:      ['KeyG', 'Mouse4'],
  switchGrenade:['KeyX', ''],
  weapon1:      ['Digit1', ''],
  weapon2:      ['Digit2', ''],
  quickSwap:    ['KeyQ', ''],
  vehicleEnter: ['KeyE', 'KeyF'],
  stats:        ['Tab', ''],
  pause:        ['Escape', 'KeyP'],
  fullscreen:   ['F11', ''],
  toggleHud:    ['KeyH', '']
};

// Standard Gamepad API button indices (Doc Section 12 & 14):
// 0:A/Cross, 1:B/Circle, 2:X/Square, 3:Y/Triangle, 4:LB/L1, 5:RB/R1, 6:LT/L2, 7:RT/R2,
// 8:View/Create, 9:Menu/Options, 10:L3, 11:R3, 12:DPadUp, 13:DPadDown, 14:DPadLeft, 15:DPadRight
export const DEFAULT_PAD_BINDINGS = {
  fire:          7,  // RT / R2
  aim:           6,  // LT / L2
  jump:          0,  // A / Cross
  crouch:        1,  // B / Circle
  reloadInteract:2,  // X / Square (tap reload, hold interact/swap)
  switchWeapon:  3,  // Y / Triangle
  melee:         5,  // RB / R1
  grenade:       4,  // LB / L1
  switchGrenade: 12, // D-pad Up
  quickSwap:     14, // D-pad Left
  stats:         8,  // View / Create
  pause:         9,  // Menu / Options
  toggleHud:     13  // D-pad Down
};

// Default normalized mobile touch button positions (xPct from left, yPct from top, sizeDp) — Doc Section 15
export const DEFAULT_TOUCH_LAYOUT = {
  fire:         { x: 0.86, y: 0.76, dp: 88 },
  aim:          { x: 0.74, y: 0.78, dp: 64 },
  jump:         { x: 0.86, y: 0.57, dp: 64 },
  crouch:       { x: 0.74, y: 0.61, dp: 56 },
  reload:       { x: 0.76, y: 0.46, dp: 56 },
  melee:        { x: 0.94, y: 0.57, dp: 56 },
  grenade:      { x: 0.91, y: 0.22, dp: 56 },
  switchWeapon: { x: 0.91, y: 0.36, dp: 56 },
  interact:     { x: 0.62, y: 0.76, dp: 72 },
  pause:        { x: 0.04, y: 0.06, dp: 40 }
};

export const DEFAULT_SETTINGS = {
  // 16.1 Mouse and Keyboard
  mouseSensX: 5,          // 1-20, 0.022 deg/count => 5 = 0.11 deg/count
  mouseSensY: 5,
  mouseLinkAxes: true,
  mouseAimMult: 1.0,      // 0.3-1.5
  mouseInvertY: false,
  rawMouseInput: true,
  mouseSmoothing: 0,      // 0-100%
  mouseWheelAction: 'switch', // 'switch' | 'none'
  kbmCrouchMode: 'hold',  // 'hold' | 'toggle'
  kbmAimMode: 'hold',     // 'hold' | 'toggle'

  // 16.2 Controller
  padSensX: 8,            // 1-20, 22.5 deg/s per step => 8 = 180 deg/s
  padSensY: 6,
  padAimMult: 0.6,
  padCurve: 'standard',   // 'linear' (1.0) | 'standard' (1.5) | 'precise' (2.0)
  padAccelSec: 0.25,      // 0-1.0s
  padDeadzoneL: 0.15,     // 0.05-0.35
  padDeadzoneR: 0.12,     // 0.05-0.35
  padOuterDeadzone: 0.95, // 0.80-1.00
  padInvertY: false,
  padAimAssist: 60,       // 0-100%
  padVibration: true,
  padVibIntensity: 70,    // 0-100%
  padPreset: 'default',   // 'default' | 'southpaw' | 'bumperJumper'
  padGlyphStyle: 'auto',  // 'auto' | 'xbox' | 'ps'
  padCrouchMode: 'toggle',
  padAimMode: 'hold',
  padTriggerThresh: 15,   // 5-50%

  // 16.3 Touch
  touchSensX: 8,
  touchSensY: 6,
  touchAimMult: 0.7,
  touchAimAssist: 70,
  touchJoySize: 100,      // 80-140%
  touchJoyType: 'floating', // 'floating' | 'fixed'
  touchJoyDeadzone: 10,   // 0-30%
  touchBtnSize: 100,      // 80-140%
  touchBtnOpacity: 45,    // 20-100%
  touchHandedness: 'right', // 'right' | 'left' | 'custom'
  touchAimMode: 'hold',
  touchAutoFire: false,
  touchGyro: false,
  touchGyroSens: 6,
  touchHaptics: true,

  // 16.4 Video, Audio, Gameplay, Accessibility
  qualityPreset: 'auto',  // 'auto' | 'low' | 'medium' | 'high'
  resScale: 100,          // 50-100%
  fovDesktop: 90,         // 70-110
  fovMobile: 80,
  fpsCap: 0,              // 0=Unlimited, 30, 60
  vsync: true,
  brightness: 50,         // 0-100% (50 = 1.0x)
  showFps: false,

  volMaster: 80,
  volMusic: 50,
  volEffects: 100,
  volVoice: 100,
  muteOnHidden: true,

  hudScale: 100,          // 80-130%
  showTracker: true,
  showEnemyCount: true,
  showTimer: true,
  showDamageArc: true,
  cameraShake: 60,        // 0-100%

  colorblindMode: 'none', // 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia'
  hunterWeakOutline: false,
  highContrastHud: false,
  subtitles: false,
  reduceMotion: false,
  allHoldToToggle: false
};

const DB_NAME = 'ashen_relay_db';
const STORE_NAME = 'kv';

function openIdb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error('No IndexedDB')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class SettingsManager {
  constructor() {
    this.values = Object.assign({}, DEFAULT_SETTINGS);
    this.kbm = {};
    for (const k of Object.keys(DEFAULT_KBM_BINDINGS)) {
      this.kbm[k] = DEFAULT_KBM_BINDINGS[k].slice();
    }
    this.pad = Object.assign({}, DEFAULT_PAD_BINDINGS);
    this.touchLayout = {};
    for (const k of Object.keys(DEFAULT_TOUCH_LAYOUT)) {
      this.touchLayout[k] = Object.assign({}, DEFAULT_TOUCH_LAYOUT[k]);
    }
    this.db = null;
    this.onChange = null;
  }

  async load() {
    let saved = null;
    try {
      this.db = await openIdb();
      saved = await new Promise((resolve) => {
        const tx = this.db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get('user_config_v1');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      try {
        const raw = localStorage.getItem('ashen_relay_config_v1');
        if (raw) saved = JSON.parse(raw);
      } catch (_e) { /* fallback defaults */ }
    }

    if (saved) {
      if (saved.values) {
        for (const k of Object.keys(DEFAULT_SETTINGS)) {
          if (saved.values[k] !== undefined) this.values[k] = saved.values[k];
        }
      }
      if (saved.kbm) {
        for (const k of Object.keys(DEFAULT_KBM_BINDINGS)) {
          if (Array.isArray(saved.kbm[k])) this.kbm[k] = saved.kbm[k].slice(0, 2);
        }
      }
      if (saved.pad) {
        for (const k of Object.keys(DEFAULT_PAD_BINDINGS)) {
          if (typeof saved.pad[k] === 'number') this.pad[k] = saved.pad[k];
        }
      }
      if (saved.touchLayout) {
        for (const k of Object.keys(DEFAULT_TOUCH_LAYOUT)) {
          if (saved.touchLayout[k]) Object.assign(this.touchLayout[k], saved.touchLayout[k]);
        }
      }
    }
  }

  save() {
    const payload = {
      values: this.values,
      kbm: this.kbm,
      pad: this.pad,
      touchLayout: this.touchLayout
    };
    try {
      localStorage.setItem('ashen_relay_config_v1', JSON.stringify(payload));
    } catch (_) { /* ignore */ }

    if (this.db) {
      try {
        const tx = this.db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(payload, 'user_config_v1');
      } catch (_) { /* ignore */ }
    }
    if (this.onChange) this.onChange();
  }

  applyPadPreset(preset) {
    this.values.padPreset = preset;
    Object.assign(this.pad, DEFAULT_PAD_BINDINGS);
    if (preset === 'bumperJumper') {
      this.pad.jump = 4;    // LB / L1
      this.pad.grenade = 0; // A / Cross
    }
    this.save();
  }

  resetKbmDefaults() {
    for (const k of Object.keys(DEFAULT_KBM_BINDINGS)) {
      this.kbm[k] = DEFAULT_KBM_BINDINGS[k].slice();
    }
    this.save();
  }

  resetPadDefaults() {
    Object.assign(this.pad, DEFAULT_PAD_BINDINGS);
    this.values.padPreset = 'default';
    this.save();
  }

  resetTouchLayout() {
    for (const k of Object.keys(DEFAULT_TOUCH_LAYOUT)) {
      this.touchLayout[k] = Object.assign({}, DEFAULT_TOUCH_LAYOUT[k]);
    }
    this.values.touchHandedness = 'right';
    this.save();
  }
}

export function formatKeyToken(code) {
  if (!code) return '---';
  if (code === 'Mouse0') return 'LMB';
  if (code === 'Mouse1') return 'MMB';
  if (code === 'Mouse2') return 'RMB';
  if (code === 'Mouse3') return 'MB4';
  if (code === 'Mouse4') return 'MB5';
  if (code === 'WheelUp') return 'MWHEEL UP';
  if (code === 'WheelDown') return 'MWHEEL DN';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ControlLeft') return 'L-CTRL';
  if (code === 'ShiftLeft') return 'L-SHIFT';
  if (code === 'ArrowUp') return 'UP';
  if (code === 'ArrowDown') return 'DOWN';
  if (code === 'ArrowLeft') return 'LEFT';
  if (code === 'ArrowRight') return 'RIGHT';
  return code.toUpperCase();
}

const XBOX_BTN_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'VIEW', 'MENU', 'L3', 'R3', 'D-UP', 'D-DOWN', 'D-LEFT', 'D-RIGHT', 'GUIDE'];
const PS_BTN_NAMES   = ['CROSS', 'CIRCLE', 'SQUARE', 'TRIANGLE', 'L1', 'R1', 'L2', 'R2', 'CREATE', 'OPTIONS', 'L3', 'R3', 'D-UP', 'D-DOWN', 'D-LEFT', 'D-RIGHT', 'PS'];

export function formatPadButton(idx, style = 'xbox') {
  const arr = style === 'ps' ? PS_BTN_NAMES : XBOX_BTN_NAMES;
  return arr[idx] || ('BTN ' + idx);
}
