// Unified Zero-Allocation Multi-Device Input System (Doc Sections 12-17)
// Supports Keyboard+Mouse (raw Pointer Lock), Xbox & PlayStation Gamepads, and 5-point Mobile Touch + Gyro.

import { DEG2RAD, clampVal } from './constants_ext.js';
import { formatKeyToken, formatPadButton } from './settings.js';

const TOUCH_BTN_KEYS = ['fire', 'aim', 'jump', 'crouch', 'reload', 'melee', 'grenade', 'switchWeapon', 'interact', 'pause'];
const TOUCH_BTN_SHORT = {
  fire: 'FIRE', aim: 'AIM', jump: 'JUMP', crouch: 'CRCH',
  reload: 'RLD', melee: 'MLE', grenade: 'GRN', switchWeapon: 'SWAP',
  interact: 'USE', pause: 'II'
};

export class InputManager {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.settings = settings;

    // 'kbm' | 'xbox' | 'ps' | 'touch'
    this.activeScheme = ('ontouchstart' in window && navigator.maxTouchPoints > 0 && window.innerWidth < 1024)
      ? 'touch'
      : 'kbm';
    this.detectedPadBrand = 'xbox';
    this.padConnected = false;
    this.onPauseRequested = null; // callback(reason)
    this.gameplayActive = false;
    this.nearInteractable = false;

    // Preallocated Action Output State read by Player & Weapons every frame (zero allocations!)
    this.moveX = 0;        // -1..+1 strafe right
    this.moveY = 0;        // -1..+1 forward
    this.lookDeltaYaw = 0; // radians this frame (positive = turn left in +X East, +Y North right-handed)
    this.lookDeltaPitch = 0;

    this.fireHeld = false;
    this.firePressed = false;
    this.aimHeld = false;
    this.jumpPressed = false;
    this.crouchActive = false;
    this.meleePressed = false;
    this.reloadPressed = false;
    this.interactTap = false;
    this.interactHoldTriggered = false;
    this.interactHoldProgress = 0; // 0..1 over 0.3s
    this.grenadePressed = false;
    this.switchGrenadePressed = false;
    this.weaponSelectSlot = -1; // 0 or 1
    this.switchWeaponPressed = false;
    this.quickSwapPressed = false;
    this.statsHeld = false;
    this.pausePressed = false;
    this.toggleHudPressed = false;

    // Internal raw accumulators
    this.downTokens = new Set();
    this.justTokens = new Set();
    this.nonCtrlKeysHeld = 0;
    this.rawMouseDX = 0;
    this.rawMouseDY = 0;
    this.smoothMouseDX = 0;
    this.smoothMouseDY = 0;
    this.wheelDir = 0;

    // Toggle & hold timers
    this.crouchToggled = false;
    this.aimToggled = false;
    this.prevCrouchBtn = false;
    this.prevAimBtn = false;
    this.kbmInteractHeldSec = 0;
    this.kbmInteractFired = false;

    // Gamepad edge & acceleration tracking
    this.prevPadBtns = new Uint8Array(20);
    this.padXHeldSec = 0;
    this.padXFired = false;
    this.padEdgeAccelT = 0;

    // 5-Point Preallocated Touch Pool (role: 0=none, 1=joy, 2=look, 3..12=button index+3)
    this.tId = new Int32Array(5).fill(-1);
    this.tRole = new Uint8Array(5);
    this.tStartX = new Float32Array(5);
    this.tStartY = new Float32Array(5);
    this.tCurrX = new Float32Array(5);
    this.tCurrY = new Float32Array(5);
    this.tPrevX = new Float32Array(5);
    this.tPrevY = new Float32Array(5);
    this.tHoldSec = new Float32Array(5);
    this.tLongFired = new Uint8Array(5);

    this.touchBtnDown = new Uint8Array(10);
    this.touchBtnJust = new Uint8Array(10);
    this.touchBtnPx = new Float32Array(10 * 3); // cx, cy, radiusPx computed per frame
    this.joyActive = false;
    this.joyOriginX = 0;
    this.joyOriginY = 0;
    this.joyKnobX = 0;
    this.joyKnobY = 0;
    this.touchSmoothDX = 0;
    this.touchSmoothDY = 0;
    this.gyroDX = 0;
    this.gyroDY = 0;

    this.bindEvents();
  }

  getPadGlyphStyle() {
    const pref = this.settings.values.padGlyphStyle;
    if (pref === 'xbox' || pref === 'ps') return pref;
    return this.detectedPadBrand;
  }

  getInteractPromptGlyph() {
    if (this.activeScheme === 'touch') return '[TAP USE]';
    if (this.activeScheme === 'ps') return '[' + formatPadButton(this.settings.pad.reloadInteract, 'ps') + ']';
    if (this.activeScheme === 'xbox') return '(' + formatPadButton(this.settings.pad.reloadInteract, 'xbox') + ')';
    return '[' + formatKeyToken(this.settings.kbm.interact[0] || 'KeyE') + ']';
  }

  requestPointerLock() {
    if (this.activeScheme === 'touch' || !this.canvas.requestPointerLock) return;
    const safeFallback = () => {
      try {
        const p2 = this.canvas.requestPointerLock();
        if (p2 && p2.catch) p2.catch(() => {});
      } catch (_) { /* ignore in embedded/sandboxed frames */ }
    };
    try {
      if (this.settings.values.rawMouseInput) {
        const p = this.canvas.requestPointerLock({ unadjustedMovement: true });
        if (p && p.catch) p.catch(safeFallback);
      } else {
        safeFallback();
      }
    } catch (_) {
      safeFallback();
    }
  }

  releasePointerLock() {
    if (document.pointerLockElement === this.canvas && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  triggerHaptic(weakMag, strongMag, durationMs) {
    if (this.activeScheme === 'xbox' || this.activeScheme === 'ps') {
      if (!this.settings.values.padVibration) return;
      const scale = this.settings.values.padVibIntensity * 0.01;
      const gp = this.getPrimaryGamepad();
      if (gp && gp.vibrationActuator && gp.vibrationActuator.playEffect) {
        try {
          gp.vibrationActuator.playEffect('dual-rumble', {
            startDelay: 0,
            duration: durationMs,
            weakMagnitude: clampVal(weakMag * scale, 0, 1),
            strongMagnitude: clampVal(strongMag * scale, 0, 1)
          });
        } catch (_) { /* ignore */ }
      }
    } else if (this.activeScheme === 'touch' && this.settings.values.touchHaptics && navigator.vibrate) {
      try { navigator.vibrate(Math.min(60, durationMs)); } catch (_) { /* ignore */ }
    }
  }

  getPrimaryGamepad() {
    if (!navigator.getGamepads) return null;
    const list = navigator.getGamepads();
    if (!list) return null;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].connected) return list[i];
    }
    return null;
  }

  detectGamepadVendor(gp) {
    const id = (gp.id || '').toLowerCase();
    if (id.includes('054c') || id.includes('sony') || id.includes('dualsense') || id.includes('dualshock') || id.includes('playstation')) {
      this.detectedPadBrand = 'ps';
    } else {
      this.detectedPadBrand = 'xbox';
    }
  }

  bindEvents() {
    const discBanner = document.getElementById('disconnect-banner');

    window.addEventListener('gamepadconnected', (e) => {
      this.padConnected = true;
      this.detectGamepadVendor(e.gamepad);
      discBanner.classList.add('hidden');
    });

    window.addEventListener('gamepaddisconnected', () => {
      this.padConnected = false;
      if (this.gameplayActive) {
        discBanner.classList.remove('hidden');
        if (this.onPauseRequested) this.onPauseRequested('controller-disconnected');
      }
    });

    document.addEventListener('pointerlockchange', () => {
      if (this.gameplayActive && this.activeScheme === 'kbm' && document.pointerLockElement !== this.canvas) {
        if (this.onPauseRequested) this.onPauseRequested('pointer-unlocked');
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.gameplayActive) {
        if (this.onPauseRequested) this.onPauseRequested('tab-hidden');
      }
    });

    // Keyboard
    window.addEventListener('keydown', (e) => {
      if (!this.gameplayActive && e.code !== 'Escape') return;
      discBanner.classList.add('hidden');
      this.activeScheme = 'kbm';
      if (!this.downTokens.has(e.code)) {
        this.justTokens.add(e.code);
        if (e.code !== 'ControlLeft' && e.code !== 'ControlRight') this.nonCtrlKeysHeld++;
      }
      this.downTokens.add(e.code);
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) {
        if (this.gameplayActive) e.preventDefault();
      }
      if (e.code === 'F11' || this.isTokenBound('fullscreen', e.code)) {
        e.preventDefault();
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
        else document.exitFullscreen?.();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (this.downTokens.delete(e.code)) {
        if (e.code !== 'ControlLeft' && e.code !== 'ControlRight') {
          this.nonCtrlKeysHeld = Math.max(0, this.nonCtrlKeysHeld - 1);
        }
      }
    });

    window.addEventListener('blur', () => {
      this.downTokens.clear();
      this.nonCtrlKeysHeld = 0;
    });

    // Mouse
    window.addEventListener('mousedown', (e) => {
      if (!this.gameplayActive) return;
      this.activeScheme = 'kbm';
      const tok = 'Mouse' + e.button;
      if (!this.downTokens.has(tok)) this.justTokens.add(tok);
      this.downTokens.add(tok);
    });

    window.addEventListener('mouseup', (e) => {
      this.downTokens.delete('Mouse' + e.button);
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.gameplayActive) e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.gameplayActive || document.pointerLockElement !== this.canvas) return;
      this.activeScheme = 'kbm';
      this.rawMouseDX += e.movementX || 0;
      this.rawMouseDY += e.movementY || 0;
    });

    window.addEventListener('wheel', (e) => {
      if (!this.gameplayActive) return;
      this.activeScheme = 'kbm';
      const tok = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';
      this.justTokens.add(tok);
      if (this.settings.values.mouseWheelAction === 'switch') {
        this.wheelDir = e.deltaY < 0 ? -1 : 1;
      }
    }, { passive: true });

    // Multi-Touch (up to 5 simultaneous touch points)
    const onTouchStart = (e) => {
      if (!this.gameplayActive) return;
      e.preventDefault();
      discBanner.classList.add('hidden');
      this.activeScheme = 'touch';
      this.computeTouchButtonRects();

      const W = window.innerWidth, H = window.innerHeight;
      const leftHanded = this.settings.values.touchHandedness === 'left';

      for (let i = 0; i < e.changedTouches.length; i++) {
        const ct = e.changedTouches[i];
        let slot = -1;
        for (let s = 0; s < 5; s++) {
          if (this.tId[s] === -1) { slot = s; break; }
        }
        if (slot === -1) continue;

        const tx = ct.clientX, ty = ct.clientY;
        this.tId[slot] = ct.identifier;
        this.tStartX[slot] = tx; this.tStartY[slot] = ty;
        this.tCurrX[slot] = tx;  this.tCurrY[slot] = ty;
        this.tPrevX[slot] = tx;  this.tPrevY[slot] = ty;
        this.tHoldSec[slot] = 0;
        this.tLongFired[slot] = 0;

        // 1. Hit-test touch action buttons first
        let hitBtn = -1;
        for (let b = 0; b < 10; b++) {
          if (b === 8 && !this.nearInteractable) continue; // contextual Interact button!
          const bx = this.touchBtnPx[b * 3];
          const by = this.touchBtnPx[b * 3 + 1];
          const br = this.touchBtnPx[b * 3 + 2] * 1.18;
          if (Math.hypot(tx - bx, ty - by) <= br) {
            hitBtn = b;
            break;
          }
        }

        if (hitBtn !== -1) {
          this.tRole[slot] = hitBtn + 3;
          this.touchBtnDown[hitBtn] = 1;
          this.touchBtnJust[hitBtn] = 1;
          continue;
        }

        // 2. Movement joystick zone (left 40% of screen, or right 40% if left-handed)
        const inJoyZone = leftHanded ? (tx > W * 0.60) : (tx < W * 0.40);
        if (inJoyZone && !this.joyActive) {
          this.tRole[slot] = 1;
          this.joyActive = true;
          if (this.settings.values.touchJoyType === 'fixed') {
            this.joyOriginX = leftHanded ? W * 0.82 : W * 0.18;
            this.joyOriginY = H * 0.72;
          } else {
            this.joyOriginX = tx;
            this.joyOriginY = ty;
          }
          this.joyKnobX = tx;
          this.joyKnobY = ty;
        } else {
          // 3. Look drag area
          this.tRole[slot] = 2;
        }
      }
    };

    const onTouchMove = (e) => {
      if (!this.gameplayActive) return;
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const ct = e.changedTouches[i];
        for (let s = 0; s < 5; s++) {
          if (this.tId[s] === ct.identifier) {
            this.tCurrX[s] = ct.clientX;
            this.tCurrY[s] = ct.clientY;
            if (this.tRole[s] === 1) {
              this.joyKnobX = ct.clientX;
              this.joyKnobY = ct.clientY;
            }
            break;
          }
        }
      }
    };

    const onTouchEnd = (e) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const ct = e.changedTouches[i];
        for (let s = 0; s < 5; s++) {
          if (this.tId[s] === ct.identifier) {
            const role = this.tRole[s];
            if (role === 1) {
              this.joyActive = false;
            } else if (role >= 3) {
              const bIdx = role - 3;
              // Grenade tap throws on release if long-press didn't cycle type
              if (bIdx === 6 && !this.tLongFired[s]) {
                this.grenadePressed = true;
              }
              this.touchBtnDown[bIdx] = 0;
            }
            this.tId[s] = -1;
            this.tRole[s] = 0;
            break;
          }
        }
      }
    };

    this.canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    this.canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    this.canvas.addEventListener('touchend', onTouchEnd, { passive: false });
    this.canvas.addEventListener('touchcancel', onTouchEnd, { passive: false });

    // Optional Gyro Aiming
    window.addEventListener('deviceorientation', (e) => {
      if (!this.gameplayActive || this.activeScheme !== 'touch' || !this.settings.values.touchGyro) return;
      if (e.gamma !== null && e.beta !== null) {
        // Fine delta tracked carefully on supported mobile sensors
        const gSens = this.settings.values.touchGyroSens * 0.00035;
        this.gyroDX = (e.beta || 0) * gSens * 0.02;
        this.gyroDY = (e.gamma || 0) * gSens * 0.02;
      }
    });
  }

  computeTouchButtonRects() {
    const W = window.innerWidth || 1920;
    const H = window.innerHeight || 1080;
    const scale = (Math.min(W, H) / 420.0) * (this.settings.values.touchBtnSize * 0.01);
    const mirror = this.settings.values.touchHandedness === 'left';

    for (let i = 0; i < 10; i++) {
      const key = TOUCH_BTN_KEYS[i];
      const lay = this.settings.touchLayout[key];
      const nx = mirror ? (1.0 - lay.x) : lay.x;
      this.touchBtnPx[i * 3]     = clampVal(nx * W, 26, W - 26);
      this.touchBtnPx[i * 3 + 1] = clampVal(lay.y * H, 26, H - 26);
      this.touchBtnPx[i * 3 + 2] = (lay.dp * 0.5) * clampVal(scale, 0.65, 1.5);
    }
  }

  isTokenBound(action, token) {
    const pair = this.settings.kbm[action];
    return pair && (pair[0] === token || pair[1] === token);
  }

  isKbmDown(action) {
    const pair = this.settings.kbm[action];
    if (!pair) return false;
    for (let s = 0; s < 2; s++) {
      const tok = pair[s];
      if (!tok) continue;
      // Doc Section 13: Left Ctrl crouch alternate is disabled when Ctrl is held with another key
      if (action === 'crouch' && tok === 'ControlLeft' && this.nonCtrlKeysHeld > 0) continue;
      if (this.downTokens.has(tok)) return true;
    }
    return false;
  }

  isKbmJust(action) {
    const pair = this.settings.kbm[action];
    if (!pair) return false;
    return (pair[0] && this.justTokens.has(pair[0])) || (pair[1] && this.justTokens.has(pair[1]));
  }

  applyStickDeadzone(rawX, rawY, innerDz, outerDz, curveExp) {
    const mag = Math.hypot(rawX, rawY);
    if (mag <= innerDz) {
      this._stickX = 0; this._stickY = 0; this._stickMag = 0;
      return;
    }
    const norm = clampVal((mag - innerDz) / Math.max(outerDz - innerDz, 0.05), 0.0, 1.0);
    const curved = Math.pow(norm, curveExp);
    const inv = 1.0 / mag;
    this._stickX = rawX * inv * curved;
    this._stickY = rawY * inv * curved;
    this._stickMag = norm;
  }

  // Called once per frame during active gameplay (zero heap allocations!)
  poll(dt, currentZoomFactor = 1.0, aimAssistFriction = 1.0, strafeAssistYaw = 0.0) {
    const v = this.settings.values;

    // Reset per-frame edges
    this.moveX = 0;
    this.moveY = 0;
    this.lookDeltaYaw = 0;
    this.lookDeltaPitch = 0;
    this.firePressed = false;
    this.jumpPressed = false;
    this.meleePressed = false;
    this.reloadPressed = false;
    this.interactTap = false;
    this.interactHoldTriggered = false;
    this.interactHoldProgress = 0;
    this.switchGrenadePressed = false;
    this.weaponSelectSlot = -1;
    this.switchWeaponPressed = false;
    this.quickSwapPressed = false;
    this.pausePressed = false;
    this.toggleHudPressed = false;
    const prevGrenadeTap = this.grenadePressed;
    this.grenadePressed = false;
    if (prevGrenadeTap && this.activeScheme === 'touch') {
      this.grenadePressed = true;
    }

    // =========================================================================
    // 1. POLL GAMEPAD (Auto-switch on stick or button input)
    // =========================================================================
    const gp = this.getPrimaryGamepad();
    let padLookYaw = 0, padLookPitch = 0;
    let padFire = false, padAim = false, padCrouchBtn = false;

    if (gp) {
      this.detectGamepadVendor(gp);
      const southpaw = v.padPreset === 'southpaw';
      const moveAxX = gp.axes[southpaw ? 2 : 0] || 0;
      const moveAxY = gp.axes[southpaw ? 3 : 1] || 0;
      const lookAxX = gp.axes[southpaw ? 0 : 2] || 0;
      const lookAxY = gp.axes[southpaw ? 1 : 3] || 0;

      const curveExp = v.padCurve === 'linear' ? 1.0 : (v.padCurve === 'precise' ? 2.0 : 1.5);
      this.applyStickDeadzone(moveAxX, moveAxY, v.padDeadzoneL, v.padOuterDeadzone, 1.0);
      const pMoveX = this._stickX, pMoveY = -this._stickY, pMoveMag = this._stickMag;

      this.applyStickDeadzone(lookAxX, lookAxY, v.padDeadzoneR, v.padOuterDeadzone, curveExp);
      const pLookX = this._stickX, pLookY = this._stickY, pLookMag = this._stickMag;

      const trigThresh = v.padTriggerThresh * 0.01;
      const isPadBtn = (idx) => {
        const b = gp.buttons[idx];
        if (!b) return false;
        if (idx === 6 || idx === 7) return b.value >= trigThresh;
        return b.pressed;
      };

      let anyPadActivity = (pMoveMag > 0.05 || pLookMag > 0.05);
      for (let b = 0; b <= 16; b++) {
        const down = isPadBtn(b) ? 1 : 0;
        if (down) anyPadActivity = true;
      }

      if (anyPadActivity) {
        this.activeScheme = this.getPadGlyphStyle();
        document.getElementById('disconnect-banner').classList.add('hidden');
      }

      if (this.activeScheme === 'xbox' || this.activeScheme === 'ps') {
        this.moveX = pMoveX;
        this.moveY = pMoveY;

        // Outer-edge look acceleration ramp (Doc Section 16.2)
        if (pLookMag > 0.92 && v.padAccelSec > 0.001) {
          this.padEdgeAccelT = Math.min(1.0, this.padEdgeAccelT + dt / v.padAccelSec);
        } else {
          this.padEdgeAccelT = Math.max(0.0, this.padEdgeAccelT - dt * 6.0);
        }
        const accelMult = v.padAccelSec > 0.001 ? (0.72 + 0.28 * this.padEdgeAccelT) : 1.0;

        // Doc Section 16.2: each step is 22.5 deg/s at full deflection (8 = 180 deg/s)
        const zoomScale = this.aimHeld ? (v.padAimMult / currentZoomFactor) : 1.0;
        const rateX = v.padSensX * 22.5 * DEG2RAD * accelMult * zoomScale * aimAssistFriction;
        const rateY = v.padSensY * 22.5 * DEG2RAD * accelMult * zoomScale * aimAssistFriction;
        const invY = v.padInvertY ? 1.0 : -1.0;

        padLookYaw = -pLookX * rateX * dt + strafeAssistYaw;
        padLookPitch = pLookY * invY * rateY * dt;

        const pb = this.settings.pad;
        padFire = isPadBtn(pb.fire);
        if (padFire && !this.prevPadBtns[pb.fire]) this.firePressed = true;
        padAim = isPadBtn(pb.aim);
        padCrouchBtn = isPadBtn(pb.crouch);

        if (isPadBtn(pb.jump) && !this.prevPadBtns[pb.jump]) this.jumpPressed = true;
        if (isPadBtn(pb.melee) && !this.prevPadBtns[pb.melee]) this.meleePressed = true;
        if (isPadBtn(pb.grenade) && !this.prevPadBtns[pb.grenade]) this.grenadePressed = true;
        if (isPadBtn(pb.switchGrenade) && !this.prevPadBtns[pb.switchGrenade]) this.switchGrenadePressed = true;
        if (isPadBtn(pb.switchWeapon) && !this.prevPadBtns[pb.switchWeapon]) this.switchWeaponPressed = true;
        if (isPadBtn(pb.quickSwap) && !this.prevPadBtns[pb.quickSwap]) this.quickSwapPressed = true;
        if (isPadBtn(pb.pause) && !this.prevPadBtns[pb.pause]) this.pausePressed = true;
        if (isPadBtn(pb.toggleHud) && !this.prevPadBtns[pb.toggleHud]) this.toggleHudPressed = true;
        this.statsHeld = isPadBtn(pb.stats);

        // X / Square: tap Reload, hold 0.3s Interact / Swap weapon!
        const xDown = isPadBtn(pb.reloadInteract);
        if (xDown) {
          this.padXHeldSec += dt;
          this.interactHoldProgress = clampVal(this.padXHeldSec / 0.30, 0, 1);
          if (this.padXHeldSec >= 0.30 && !this.padXFired) {
            this.padXFired = true;
            this.interactHoldTriggered = true;
          }
        } else {
          if (this.prevPadBtns[pb.reloadInteract] && !this.padXFired) {
            this.reloadPressed = true;
            this.interactTap = true;
          }
          this.padXHeldSec = 0;
          this.padXFired = false;
        }
      }

      for (let b = 0; b <= 16; b++) {
        this.prevPadBtns[b] = isPadBtn(b) ? 1 : 0;
      }
    }

    // =========================================================================
    // 2. KEYBOARD & MOUSE
    // =========================================================================
    if (this.activeScheme === 'kbm') {
      const mf = this.isKbmDown('moveForward') ? 1 : 0;
      const mb = this.isKbmDown('moveBack') ? 1 : 0;
      const mr = this.isKbmDown('strafeRight') ? 1 : 0;
      const ml = this.isKbmDown('strafeLeft') ? 1 : 0;
      let mx = mr - ml;
      let my = mf - mb;
      const mlen = Math.hypot(mx, my);
      if (mlen > 1.0) { mx /= mlen; my /= mlen; }
      this.moveX = mx;
      this.moveY = my;

      // Mouse smoothing (0-100%, default 0%)
      const sm = v.mouseSmoothing * 0.0085;
      this.smoothMouseDX = this.smoothMouseDX * sm + this.rawMouseDX * (1.0 - sm);
      this.smoothMouseDY = this.smoothMouseDY * sm + this.rawMouseDY * (1.0 - sm);

      // Exact Doc Section 16.1 sensitivity: 0.022 deg per mouse count * step (5 => 0.11 deg/count)
      const sensX = v.mouseSensX;
      const sensY = v.mouseLinkAxes ? v.mouseSensX : v.mouseSensY;
      const zoomScale = this.aimHeld ? (v.mouseAimMult / currentZoomFactor) : 1.0;
      const radPerCntX = sensX * 0.022 * DEG2RAD * zoomScale;
      const radPerCntY = sensY * 0.022 * DEG2RAD * zoomScale;
      const invY = v.mouseInvertY ? 1.0 : -1.0;

      this.lookDeltaYaw = -this.smoothMouseDX * radPerCntX;
      this.lookDeltaPitch = this.smoothMouseDY * invY * radPerCntY;

      this.fireHeld = this.isKbmDown('fire');
      if (this.isKbmJust('fire')) this.firePressed = true;
      if (this.isKbmJust('jump')) this.jumpPressed = true;
      if (this.isKbmJust('melee')) this.meleePressed = true;
      if (this.isKbmJust('reload')) this.reloadPressed = true;
      if (this.isKbmJust('grenade')) this.grenadePressed = true;
      if (this.isKbmJust('switchGrenade')) this.switchGrenadePressed = true;
      if (this.isKbmJust('weapon1')) this.weaponSelectSlot = 0;
      if (this.isKbmJust('weapon2')) this.weaponSelectSlot = 1;
      if (this.isKbmJust('quickSwap') || this.wheelDir !== 0) this.switchWeaponPressed = true;
      if (this.isKbmJust('pause')) this.pausePressed = true;
      if (this.isKbmJust('toggleHud')) this.toggleHudPressed = true;
      this.statsHeld = this.isKbmDown('stats');

      // E: tap interact / hold 0.3s swap weapon (Doc Section 13)
      if (this.isKbmDown('interact')) {
        if (this.isKbmJust('interact')) this.interactTap = true;
        this.kbmInteractHeldSec += dt;
        this.interactHoldProgress = clampVal(this.kbmInteractHeldSec / 0.30, 0, 1);
        if (this.kbmInteractHeldSec >= 0.30 && !this.kbmInteractFired) {
          this.kbmInteractFired = true;
          this.interactHoldTriggered = true;
        }
      } else {
        this.kbmInteractHeldSec = 0;
        this.kbmInteractFired = false;
      }

      // Crouch & Aim (Hold vs Toggle + Accessibility allHoldToToggle)
      const kbmCrouchRaw = this.isKbmDown('crouch');
      const kbmAimRaw = this.isKbmDown('aim');
      this.updateHoldOrToggle(kbmCrouchRaw, kbmAimRaw, v.allHoldToToggle ? 'toggle' : v.kbmCrouchMode, v.allHoldToToggle ? 'toggle' : v.kbmAimMode);
    } else if (this.activeScheme === 'xbox' || this.activeScheme === 'ps') {
      this.lookDeltaYaw = padLookYaw;
      this.lookDeltaPitch = padLookPitch;
      this.fireHeld = padFire;
      this.updateHoldOrToggle(padCrouchBtn, padAim, v.allHoldToToggle ? 'toggle' : v.padCrouchMode, v.allHoldToToggle ? 'toggle' : v.padAimMode);
    } else if (this.activeScheme === 'touch') {
      // =======================================================================
      // 3. MOBILE TOUCH (5 simultaneous touches, 40ms look smoothing, 2px dead dist)
      // =======================================================================
      this.computeTouchButtonRects();
      if (this.joyActive) {
        const joyRad = 60.0 * (v.touchJoySize * 0.01);
        const dx = this.joyKnobX - this.joyOriginX;
        const dy = this.joyKnobY - this.joyOriginY;
        const dist = Math.hypot(dx, dy);
        const dz = joyRad * (v.touchJoyDeadzone * 0.01);
        if (dist > dz) {
          const clamped = Math.min(dist, joyRad);
          const mag = (clamped - dz) / Math.max(joyRad - dz, 1.0);
          this.moveX = (dx / dist) * mag;
          this.moveY = (-dy / dist) * mag;
        }
      }

      let rawTouchDX = 0, rawTouchDY = 0;
      for (let s = 0; s < 5; s++) {
        if (this.tId[s] === -1) continue;
        this.tHoldSec[s] += dt;
        const role = this.tRole[s];
        if (role === 2) {
          const ddx = this.tCurrX[s] - this.tPrevX[s];
          const ddy = this.tCurrY[s] - this.tPrevY[s];
          if (Math.hypot(this.tCurrX[s] - this.tStartX[s], this.tCurrY[s] - this.tStartY[s]) > 2.0) {
            rawTouchDX += ddx;
            rawTouchDY += ddy;
          }
          this.tPrevX[s] = this.tCurrX[s];
          this.tPrevY[s] = this.tCurrY[s];
        } else if (role === 3 + 6 && this.tHoldSec[s] >= 0.42 && !this.tLongFired[s]) {
          // Grenade long-press cycles grenade type!
          this.tLongFired[s] = 1;
          this.switchGrenadePressed = true;
        }
      }

      // 40ms exponential smoothing
      const alpha = 1.0 - Math.exp(-dt / 0.040);
      this.touchSmoothDX += (rawTouchDX - this.touchSmoothDX) * alpha;
      this.touchSmoothDY += (rawTouchDY - this.touchSmoothDY) * alpha;

      const zoomScale = this.aimHeld ? (v.touchAimMult / currentZoomFactor) : 1.0;
      const tScaleX = v.touchSensX * 0.038 * DEG2RAD * zoomScale * aimAssistFriction;
      const tScaleY = v.touchSensY * 0.038 * DEG2RAD * zoomScale * aimAssistFriction;

      this.lookDeltaYaw = -this.touchSmoothDX * tScaleX + strafeAssistYaw + this.gyroDX;
      this.lookDeltaPitch = -this.touchSmoothDY * tScaleY + this.gyroDY;

      this.fireHeld = this.touchBtnDown[0] === 1;
      if (this.touchBtnJust[0]) this.firePressed = true;
      if (this.touchBtnJust[2]) this.jumpPressed = true;
      if (this.touchBtnJust[4]) this.reloadPressed = true;
      if (this.touchBtnJust[5]) this.meleePressed = true;
      if (this.touchBtnJust[7]) this.switchWeaponPressed = true;
      if (this.touchBtnJust[8]) { this.interactTap = true; this.interactHoldTriggered = true; }
      if (this.touchBtnJust[9]) this.pausePressed = true;

      this.updateHoldOrToggle(this.touchBtnDown[3] === 1, this.touchBtnDown[1] === 1, 'toggle', v.allHoldToToggle ? 'toggle' : v.touchAimMode);
      this.touchBtnJust.fill(0);
    }

    this.rawMouseDX = 0;
    this.rawMouseDY = 0;
    this.wheelDir = 0;
    this.justTokens.clear();
  }

  updateHoldOrToggle(crouchBtn, aimBtn, crouchMode, aimMode) {
    if (crouchMode === 'toggle') {
      if (crouchBtn && !this.prevCrouchBtn) this.crouchToggled = !this.crouchToggled;
      this.crouchActive = this.crouchToggled;
    } else {
      this.crouchActive = crouchBtn;
      this.crouchToggled = crouchBtn;
    }

    if (aimMode === 'toggle') {
      if (aimBtn && !this.prevAimBtn) this.aimToggled = !this.aimToggled;
      this.aimHeld = this.aimToggled;
    } else {
      this.aimHeld = aimBtn;
      this.aimToggled = aimBtn;
    }

    this.prevCrouchBtn = crouchBtn;
    this.prevAimBtn = aimBtn;
  }

  // Draw Touch Joystick & Touch Buttons via WebGPU HudBatcher (zero DOM allocations!)
  drawTouchControls(hud) {
    if (this.activeScheme !== 'touch') return;
    const baseOp = this.settings.values.touchBtnOpacity * 0.01;
    const sx = hud.screenW / Math.max(1, window.innerWidth);
    const sy = hud.screenH / Math.max(1, window.innerHeight);

    // Floating / Fixed Movement Joystick
    if (this.joyActive) {
      const jRad = 60.0 * (this.settings.values.touchJoySize * 0.01) * sx;
      const ox = this.joyOriginX * sx, oy = this.joyOriginY * sy;
      const kx = clampVal(this.joyKnobX * sx, ox - jRad, ox + jRad);
      const ky = clampVal(this.joyKnobY * sy, oy - jRad, oy + jRad);
      drawOctagonRing(hud, ox, oy, jRad, 2.0, 1, 1, 1, baseOp * 0.9);
      hud.drawRect(kx - 18 * sx, ky - 18 * sy, 36 * sx, 36 * sy, 0, 0.9, 1, Math.min(0.9, baseOp * 1.6));
    }

    for (let b = 0; b < 10; b++) {
      if (b === 8 && !this.nearInteractable) continue;
      const cx = this.touchBtnPx[b * 3] * sx;
      const cy = this.touchBtnPx[b * 3 + 1] * sy;
      const rad = this.touchBtnPx[b * 3 + 2] * sx;
      const pressed = this.touchBtnDown[b] === 1;
      const op = pressed ? 0.90 : baseOp;
      const cr = (b === 8 || pressed) ? 0.0 : 1.0;
      const cg = (b === 8 || pressed) ? 0.90 : 1.0;
      hud.drawRect(cx - rad, cy - rad, rad * 2, rad * 2, 0.05, 0.08, 0.14, op * 0.65);
      drawOctagonRing(hud, cx, cy, rad, 2.0, cr, cg, 1.0, op);
      const lbl = TOUCH_BTN_SHORT[TOUCH_BTN_KEYS[b]];
      hud.drawText(lbl, cx - lbl.length * 4.2, cy - 6, 12, cr, cg, 1.0, op);
    }
  }

  // Interactive Drag-and-Drop Touch Layout Editor (Doc Section 15 & 16.3)
  openTouchEditor(onDone) {
    const editor = document.getElementById('touch-editor');
    const stage = document.getElementById('touch-editor-stage');
    editor.classList.remove('hidden');
    stage.innerHTML = '';

    let selectedKey = 'fire';
    const nodes = {};

    const refreshNodes = () => {
      const W = window.innerWidth, H = window.innerHeight;
      for (const key of TOUCH_BTN_KEYS) {
        const lay = this.settings.touchLayout[key];
        const el = nodes[key];
        el.style.left = (lay.x * W) + 'px';
        el.style.top  = (lay.y * H) + 'px';
        el.style.width = lay.dp + 'px';
        el.style.height = lay.dp + 'px';
        el.className = 'touch-edit-node' + (selectedKey === key ? ' selected' : '');
      }
    };

    for (const key of TOUCH_BTN_KEYS) {
      const el = document.createElement('div');
      el.textContent = TOUCH_BTN_SHORT[key];
      nodes[key] = el;
      let dragging = false;

      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        selectedKey = key;
        dragging = true;
        el.setPointerCapture(e.pointerId);
        refreshNodes();
      });
      el.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        this.settings.touchLayout[key].x = clampVal(e.clientX / window.innerWidth, 0.04, 0.96);
        this.settings.touchLayout[key].y = clampVal(e.clientY / window.innerHeight, 0.05, 0.95);
        this.settings.values.touchHandedness = 'custom';
        refreshNodes();
      });
      el.addEventListener('pointerup', () => { dragging = false; this.settings.save(); });
      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        selectedKey = key;
        const d = e.deltaY < 0 ? 4 : -4;
        this.settings.touchLayout[key].dp = clampVal(this.settings.touchLayout[key].dp + d, 36, 130);
        this.settings.save();
        refreshNodes();
      }, { passive: false });

      stage.appendChild(el);
    }
    refreshNodes();

    document.getElementById('btn-touch-size-up').onclick = () => {
      this.settings.touchLayout[selectedKey].dp = clampVal(this.settings.touchLayout[selectedKey].dp + 6, 36, 130);
      this.settings.save(); refreshNodes();
    };
    document.getElementById('btn-touch-size-dn').onclick = () => {
      this.settings.touchLayout[selectedKey].dp = clampVal(this.settings.touchLayout[selectedKey].dp - 6, 36, 130);
      this.settings.save(); refreshNodes();
    };
    document.getElementById('btn-touch-reset').onclick = () => {
      this.settings.resetTouchLayout();
      refreshNodes();
    };
    document.getElementById('btn-touch-done').onclick = () => {
      editor.classList.add('hidden');
      this.settings.save();
      if (onDone) onDone();
    };
  }
}

function drawOctagonRing(hud, cx, cy, r, thick, cr, cg, cb, ca) {
  hud.drawRect(cx - r, cy - r, r * 2, thick, cr, cg, cb, ca);
  hud.drawRect(cx - r, cy + r - thick, r * 2, thick, cr, cg, cb, ca);
  hud.drawRect(cx - r, cy - r, thick, r * 2, cr, cg, cb, ca);
  hud.drawRect(cx + r - thick, cy - r, thick, r * 2, cr, cg, cb, ca);
}
