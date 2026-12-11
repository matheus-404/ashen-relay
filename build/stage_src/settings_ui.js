// Menu & 8-Tab Settings UI Controller (Doc Sections 7, 12-17)
// Navigable via Mouse, Keyboard, Controller, and Touch; zero DOM execution during active unpaused gameplay!

import {
  DEFAULT_SETTINGS, DEFAULT_KBM_BINDINGS, DEFAULT_PAD_BINDINGS,
  formatKeyToken, formatPadButton
} from './settings.js';

const KBM_ACTION_LABELS = [
  ['moveForward',  'Move Forward'],
  ['moveBack',     'Move Back'],
  ['strafeLeft',   'Strafe Left'],
  ['strafeRight',  'Strafe Right'],
  ['fire',         'Fire Weapon'],
  ['aim',          'Aim / Zoom'],
  ['jump',         'Jump'],
  ['crouch',       'Crouch'],
  ['melee',        'Melee'],
  ['reload',       'Reload'],
  ['interact',     'Interact / Swap Weapon'],
  ['grenade',      'Throw Grenade'],
  ['switchGrenade','Switch Grenade Type'],
  ['weapon1',      'Primary Weapon'],
  ['weapon2',      'Secondary Weapon'],
  ['quickSwap',    'Quick-Swap Last Weapon'],
  ['vehicleEnter', 'Enter / Exit Vehicle'],
  ['stats',        'Show Run Stats (Hold)'],
  ['pause',        'Pause / Menu'],
  ['toggleHud',    'Photo-Safe Hide HUD']
];

const PAD_ACTION_LABELS = [
  ['fire',           'Fire Weapon'],
  ['aim',            'Aim / Zoom'],
  ['jump',           'Jump'],
  ['crouch',         'Crouch'],
  ['reloadInteract', 'Reload (Tap) / Interact (Hold)'],
  ['switchWeapon',   'Switch Weapon'],
  ['melee',          'Melee'],
  ['grenade',        'Throw Grenade'],
  ['switchGrenade',  'Switch Grenade Type'],
  ['quickSwap',      'Quick-Swap Last Weapon'],
  ['stats',          'Show Run Stats (Hold)'],
  ['pause',          'Pause / Menu'],
  ['toggleHud',      'Toggle HUD']
];

const TABS = [
  { id: 'controls', label: 'CONTROLS' },
  { id: 'kbm',      label: 'MOUSE & KEYBOARD' },
  { id: 'pad',      label: 'CONTROLLER' },
  { id: 'touch',    label: 'TOUCH' },
  { id: 'video',    label: 'VIDEO' },
  { id: 'audio',    label: 'AUDIO' },
  { id: 'gameplay', label: 'GAMEPLAY' },
  { id: 'access',   label: 'ACCESSIBILITY' }
];

export class SettingsUI {
  constructor(settings, input, onOpenTouchEditor) {
    this.settings = settings;
    this.input = input;
    this.onOpenTouchEditor = onOpenTouchEditor;
    this.activeTab = 'controls';
    this.isOpen = false;
    this.listeningKbm = null; // { action, slot }
    this.listeningPad = null; // action
    this.conflictPending = null;

    this.modal = document.getElementById('settings-modal');
    this.tabList = document.getElementById('settings-tabs');
    this.body = document.getElementById('settings-content');
    this.stickCanvas = null;

    this.buildTabs();
    document.getElementById('btn-close-settings').addEventListener('click', () => this.close());

    // Capture key/mouse rebinding when listening
    window.addEventListener('keydown', (e) => {
      if (!this.listeningKbm) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        this.listeningKbm = null;
        this.renderTab();
        return;
      }
      if (e.code === 'Backspace') {
        this.assignKbm(this.listeningKbm.action, this.listeningKbm.slot, '');
        return;
      }
      // Ignore browser-reserved combos
      if (e.ctrlKey && (e.code === 'KeyW' || e.code === 'KeyT' || e.code === 'KeyN')) return;
      this.tryAssignKbm(this.listeningKbm.action, this.listeningKbm.slot, e.code);
    }, true);

    window.addEventListener('mousedown', (e) => {
      if (!this.listeningKbm) return;
      e.preventDefault();
      e.stopPropagation();
      this.tryAssignKbm(this.listeningKbm.action, this.listeningKbm.slot, 'Mouse' + e.button);
    }, true);

    window.addEventListener('wheel', (e) => {
      if (!this.listeningKbm) return;
      e.preventDefault();
      e.stopPropagation();
      this.tryAssignKbm(this.listeningKbm.action, this.listeningKbm.slot, e.deltaY < 0 ? 'WheelUp' : 'WheelDown');
    }, { capture: true, passive: false });
  }

  open(tabId = null) {
    if (tabId) this.activeTab = tabId;
    this.isOpen = true;
    this.modal.classList.remove('hidden');
    this.buildTabs();
    this.renderTab();
  }

  close() {
    this.isOpen = false;
    this.listeningKbm = null;
    this.listeningPad = null;
    this.conflictPending = null;
    this.modal.classList.add('hidden');
  }

  buildTabs() {
    this.tabList.innerHTML = '';
    for (const t of TABS) {
      const btn = document.createElement('button');
      btn.className = 'tab-btn' + (this.activeTab === t.id ? ' active' : '');
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        this.activeTab = t.id;
        this.listeningKbm = null;
        this.listeningPad = null;
        this.buildTabs();
        this.renderTab();
      });
      this.tabList.appendChild(btn);
    }
  }

  tryAssignKbm(action, slot, token) {
    // Check conflicts across other actions (Doc Section 13: warns "Already used for [action]" -> swap or cancel)
    for (const [otherAct, label] of KBM_ACTION_LABELS) {
      if (otherAct === action) continue;
      const pair = this.settings.kbm[otherAct];
      const idx = pair.indexOf(token);
      if (idx !== -1) {
        this.conflictPending = { action, slot, token, otherAct, otherSlot: idx, otherLabel: label };
        this.listeningKbm = null;
        this.renderTab();
        return;
      }
    }
    this.assignKbm(action, slot, token);
  }

  assignKbm(action, slot, token) {
    this.settings.kbm[action][slot] = token;
    this.listeningKbm = null;
    this.conflictPending = null;
    this.settings.save();
    this.renderTab();
  }

  // Poll gamepad during Settings open for button rebinding & Live Stick Test circle panel
  tickWhileOpen() {
    if (!this.isOpen) return;
    const gp = this.input.getPrimaryGamepad();
    if (this.listeningPad && gp) {
      for (let b = 0; b < gp.buttons.length && b <= 16; b++) {
        if (gp.buttons[b] && gp.buttons[b].pressed) {
          this.settings.pad[this.listeningPad] = b;
          this.listeningPad = null;
          this.settings.save();
          this.renderTab();
          break;
        }
      }
    }

    if (this.activeTab === 'pad' && this.stickCanvas) {
      const ctx = this.stickCanvas.getContext('2d');
      const W = this.stickCanvas.width, H = this.stickCanvas.height;
      ctx.clearRect(0, 0, W, H);
      const lx = gp ? (gp.axes[0] || 0) : 0;
      const ly = gp ? (gp.axes[1] || 0) : 0;
      const rx = gp ? (gp.axes[2] || 0) : 0;
      const ry = gp ? (gp.axes[3] || 0) : 0;
      this.drawStickCircle(ctx, 68, 62, 46, lx, ly, this.settings.values.padDeadzoneL, this.settings.values.padOuterDeadzone, 'L-STICK');
      this.drawStickCircle(ctx, 192, 62, 46, rx, ry, this.settings.values.padDeadzoneR, this.settings.values.padOuterDeadzone, 'R-STICK');
    }
  }

  drawStickCircle(ctx, cx, cy, rad, ax, ay, innerDz, outerDz, label) {
    // Outer deadzone ring
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, rad * outerDz, 0, Math.PI * 2); ctx.stroke();
    // Full unit circle
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
    // Inner deadzone shaded area
    ctx.fillStyle = 'rgba(255,154,60,0.22)';
    ctx.beginPath(); ctx.arc(cx, cy, rad * innerDz, 0, Math.PI * 2); ctx.fill();
    // Live stick dot
    ctx.fillStyle = '#00e5ff';
    ctx.beginPath(); ctx.arc(cx + ax * rad, cy + ay * rad, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(220,235,245,0.75)';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + rad + 15);
  }

  addSlider(parent, label, key, min, max, step, suffix = '') {
    const v = this.settings.values;
    const defVal = DEFAULT_SETTINGS[key];
    const row = document.createElement('div');
    row.className = 'set-row';

    const lbl = document.createElement('div');
    lbl.className = 'set-lbl';
    lbl.textContent = label;

    const ctrl = document.createElement('div');
    ctrl.className = 'set-ctrl';

    const wrap = document.createElement('div');
    wrap.className = 'slider-wrap';
    const tickPct = ((defVal - min) / (max - min)) * 100;
    const tick = document.createElement('div');
    tick.className = 'def-tick';
    tick.style.left = tickPct + '%';
    tick.title = 'Default: ' + defVal + suffix;

    const range = document.createElement('input');
    range.type = 'range';
    range.min = min; range.max = max; range.step = step;
    range.value = v[key];

    const num = document.createElement('input');
    num.type = 'number';
    num.className = 'set-num';
    num.min = min; num.max = max; num.step = step;
    num.value = v[key];

    const rst = document.createElement('button');
    rst.className = 'set-rst';
    rst.textContent = '↺';
    rst.title = 'Reset to default (' + defVal + suffix + ')';

    const sync = (newVal) => {
      const clamped = Math.min(max, Math.max(min, Number(newVal)));
      v[key] = clamped;
      range.value = clamped;
      num.value = clamped;
      if (key === 'mouseSensX' && v.mouseLinkAxes) {
        v.mouseSensY = clamped;
      }
      this.settings.save();
    };

    range.addEventListener('input', () => sync(range.value));
    num.addEventListener('change', () => sync(num.value));
    rst.addEventListener('click', () => { sync(defVal); this.renderTab(); });

    wrap.appendChild(tick);
    wrap.appendChild(range);
    ctrl.appendChild(wrap);
    ctrl.appendChild(num);
    ctrl.appendChild(rst);
    row.appendChild(lbl);
    row.appendChild(ctrl);
    parent.appendChild(row);
  }

  addToggle(parent, label, key) {
    const v = this.settings.values;
    const row = document.createElement('div');
    row.className = 'set-row';
    const lbl = document.createElement('div');
    lbl.className = 'set-lbl';
    lbl.textContent = label;
    const btn = document.createElement('button');
    btn.className = 'set-toggle' + (v[key] ? ' on' : '');
    btn.textContent = v[key] ? 'ON' : 'OFF';
    btn.addEventListener('click', () => {
      v[key] = !v[key];
      this.settings.save();
      this.renderTab();
    });
    row.appendChild(lbl);
    row.appendChild(btn);
    parent.appendChild(row);
  }

  addSelect(parent, label, key, options, onSelectExtra = null) {
    const v = this.settings.values;
    const row = document.createElement('div');
    row.className = 'set-row';
    const lbl = document.createElement('div');
    lbl.className = 'set-lbl';
    lbl.textContent = label;
    const sel = document.createElement('select');
    sel.className = 'set-select';
    for (const [val, text] of options) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = text;
      if (String(v[key]) === String(val)) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => {
      const raw = sel.value;
      v[key] = (typeof DEFAULT_SETTINGS[key] === 'number') ? Number(raw) : raw;
      if (onSelectExtra) onSelectExtra(v[key]);
      this.settings.save();
      this.renderTab();
    });
    row.appendChild(lbl);
    row.appendChild(sel);
    parent.appendChild(row);
  }

  renderTab() {
    const b = this.body;
    b.innerHTML = '';
    const tab = this.activeTab;

    if (tab === 'controls') {
      const info = document.createElement('div');
      info.className = 'set-note';
      info.innerHTML = `<strong>ACTIVE DEVICE:</strong> ${this.input.activeScheme.toUpperCase()}<br><br>
        Ashen Relay switches glyphs and prompts automatically between Keyboard &amp; Mouse, Xbox, PlayStation, and Touch.<br><br>
        &bull; <strong>Move:</strong> WASD / Left Stick / Left Floating Joystick (5.5 m/s, no sprint)<br>
        &bull; <strong>Fire / Aim:</strong> LMB &amp; RMB / RT &amp; LT / Touch Fire &amp; Aim<br>
        &bull; <strong>Jump / Crouch / Melee:</strong> Space, C, V / A, B, RB / Touch Cluster<br>
        &bull; <strong>Reload / Swap Pickup:</strong> R &amp; Hold E (0.3s) / Tap or Hold X / Touch Reload &amp; Swap<br>
        &bull; <strong>Grenade / Cycle Type:</strong> G &amp; X / LB &amp; D-Up / Touch Grenade (long-press cycles)<br>
        &bull; <strong>Switch Weapon / Quick-Swap:</strong> Wheel or 1-2 &amp; Q / Y &amp; D-Left`;
      b.appendChild(info);
    } else if (tab === 'kbm') {
      this.addSlider(b, 'Horizontal Sensitivity (0.022°/cnt)', 'mouseSensX', 1, 20, 1);
      this.addToggle(b, 'Link Horizontal & Vertical Axes', 'mouseLinkAxes');
      if (!this.settings.values.mouseLinkAxes) {
        this.addSlider(b, 'Vertical Sensitivity', 'mouseSensY', 1, 20, 1);
      }
      this.addSlider(b, 'Aim (Zoom) Sensitivity Multiplier', 'mouseAimMult', 0.3, 1.5, 0.05, 'x');
      this.addToggle(b, 'Invert Y Axis', 'mouseInvertY');
      this.addToggle(b, 'Raw Mouse Input (unadjustedMovement)', 'rawMouseInput');
      this.addSlider(b, 'Mouse Smoothing', 'mouseSmoothing', 0, 100, 5, '%');
      this.addSelect(b, 'Mouse Wheel Action', 'mouseWheelAction', [['switch', 'Switch Weapon'], ['none', 'None']]);
      this.addSelect(b, 'Crouch Mode', 'kbmCrouchMode', [['hold', 'Hold'], ['toggle', 'Toggle']]);
      this.addSelect(b, 'Aim Mode', 'kbmAimMode', [['hold', 'Hold'], ['toggle', 'Toggle']]);

      if (this.conflictPending) {
        const cp = this.conflictPending;
        const warn = document.createElement('div');
        warn.className = 'conflict-box';
        warn.innerHTML = `<span>Already used for <strong>${cp.otherLabel}</strong>. Swap bindings?</span>`;
        const bSwap = document.createElement('button');
        bSwap.className = 'btn-outline';
        bSwap.textContent = 'SWAP';
        bSwap.onclick = () => {
          const prev = this.settings.kbm[cp.action][cp.slot];
          this.settings.kbm[cp.otherAct][cp.otherSlot] = prev;
          this.assignKbm(cp.action, cp.slot, cp.token);
        };
        const bCancel = document.createElement('button');
        bCancel.className = 'btn-outline';
        bCancel.textContent = 'CANCEL';
        bCancel.onclick = () => { this.conflictPending = null; this.renderTab(); };
        warn.appendChild(bSwap);
        warn.appendChild(bCancel);
        b.appendChild(warn);
      }

      const hdr = document.createElement('div');
      hdr.className = 'bind-hdr';
      hdr.innerHTML = '<span>KEY BINDINGS (ESC CANCELS, BACKSPACE CLEARS)</span>';
      const rstAll = document.createElement('button');
      rstAll.className = 'btn-outline';
      rstAll.textContent = 'RESET ALL';
      rstAll.onclick = () => {
        if (window.confirm('Restore all Keyboard & Mouse bindings to default?')) {
          this.settings.resetKbmDefaults();
          this.renderTab();
        }
      };
      hdr.appendChild(rstAll);
      b.appendChild(hdr);

      for (const [act, label] of KBM_ACTION_LABELS) {
        const row = document.createElement('div');
        row.className = 'bind-row';
        const l = document.createElement('span');
        l.textContent = label;
        row.appendChild(l);
        for (let slot = 0; slot < 2; slot++) {
          const btn = document.createElement('button');
          const isListening = this.listeningKbm && this.listeningKbm.action === act && this.listeningKbm.slot === slot;
          btn.className = 'bind-slot' + (isListening ? ' listening' : '');
          btn.textContent = isListening ? 'PRESS KEY...' : formatKeyToken(this.settings.kbm[act][slot]);
          btn.onclick = (e) => {
            e.stopPropagation();
            this.listeningKbm = { action: act, slot };
            this.renderTab();
          };
          row.appendChild(btn);
        }
        b.appendChild(row);
      }
    } else if (tab === 'pad') {
      this.addSlider(b, 'Horizontal Look Sensitivity (22.5°/s)', 'padSensX', 1, 20, 1);
      this.addSlider(b, 'Vertical Look Sensitivity', 'padSensY', 1, 20, 1);
      this.addSlider(b, 'Aim (Zoom) Sensitivity Multiplier', 'padAimMult', 0.3, 1.5, 0.05, 'x');
      this.addSelect(b, 'Look Response Curve', 'padCurve', [
        ['linear', 'Linear (1:1)'], ['standard', 'Standard (1.5)'], ['precise', 'Precise (2.0)']
      ]);
      this.addSlider(b, 'Look Acceleration Ramp', 'padAccelSec', 0, 1.0, 0.05, 's');
      this.addSlider(b, 'Left Stick Inner Deadzone', 'padDeadzoneL', 0.05, 0.35, 0.01);
      this.addSlider(b, 'Right Stick Inner Deadzone', 'padDeadzoneR', 0.05, 0.35, 0.01);
      this.addSlider(b, 'Outer Deadzone', 'padOuterDeadzone', 0.80, 1.00, 0.01);

      // Live Stick Test Dual-Circle Panel (Doc Section 16.2)
      const scWrap = document.createElement('div');
      scWrap.className = 'stick-test-wrap';
      const sc = document.createElement('canvas');
      sc.width = 260; sc.height = 132;
      this.stickCanvas = sc;
      scWrap.appendChild(sc);
      b.appendChild(scWrap);

      this.addToggle(b, 'Invert Y Axis', 'padInvertY');
      this.addSlider(b, 'Aim Assist', 'padAimAssist', 0, 100, 5, '%');
      this.addToggle(b, 'Vibration', 'padVibration');
      this.addSlider(b, 'Vibration Intensity', 'padVibIntensity', 0, 100, 5, '%');
      this.addSelect(b, 'Layout Preset', 'padPreset', [
        ['default', 'Default'], ['southpaw', 'Southpaw'], ['bumperJumper', 'Bumper Jumper']
      ], (val) => this.settings.applyPadPreset(val));
      this.addSelect(b, 'Glyph Style', 'padGlyphStyle', [
        ['auto', 'Auto-Detect'], ['xbox', 'Xbox'], ['ps', 'PlayStation']
      ]);
      this.addSelect(b, 'Crouch Mode', 'padCrouchMode', [['toggle', 'Toggle'], ['hold', 'Hold']]);
      this.addSelect(b, 'Aim Mode', 'padAimMode', [['hold', 'Hold'], ['toggle', 'Toggle']]);
      this.addSlider(b, 'Trigger Threshold', 'padTriggerThresh', 5, 50, 5, '%');

      const glyphStyle = this.input.getPadGlyphStyle();
      const hdr = document.createElement('div');
      hdr.className = 'bind-hdr';
      hdr.innerHTML = '<span>CONTROLLER BUTTONS</span>';
      const rstPad = document.createElement('button');
      rstPad.className = 'btn-outline';
      rstPad.textContent = 'RESET ALL';
      rstPad.onclick = () => { this.settings.resetPadDefaults(); this.renderTab(); };
      hdr.appendChild(rstPad);
      b.appendChild(hdr);

      for (const [act, label] of PAD_ACTION_LABELS) {
        const row = document.createElement('div');
        row.className = 'bind-row';
        const l = document.createElement('span');
        l.textContent = label;
        const btn = document.createElement('button');
        const isL = this.listeningPad === act;
        btn.className = 'bind-slot' + (isL ? ' listening' : '');
        btn.textContent = isL ? 'PRESS BTN...' : formatPadButton(this.settings.pad[act], glyphStyle);
        btn.onclick = () => { this.listeningPad = act; this.renderTab(); };
        row.appendChild(l);
        row.appendChild(btn);
        b.appendChild(row);
      }
    } else if (tab === 'touch') {
      this.addSlider(b, 'Look Sensitivity (Horizontal)', 'touchSensX', 1, 20, 1);
      this.addSlider(b, 'Look Sensitivity (Vertical)', 'touchSensY', 1, 20, 1);
      this.addSlider(b, 'Aim (Zoom) Sensitivity Multiplier', 'touchAimMult', 0.3, 1.5, 0.05, 'x');
      this.addSlider(b, 'Aim Assist', 'touchAimAssist', 0, 100, 5, '%');
      this.addSlider(b, 'Joystick Size', 'touchJoySize', 80, 140, 5, '%');
      this.addSelect(b, 'Joystick Type', 'touchJoyType', [['floating', 'Floating'], ['fixed', 'Fixed']]);
      this.addSlider(b, 'Joystick Deadzone', 'touchJoyDeadzone', 0, 30, 2, '%');
      this.addSlider(b, 'Button Size', 'touchBtnSize', 80, 140, 5, '%');
      this.addSlider(b, 'Button Opacity', 'touchBtnOpacity', 20, 100, 5, '%');
      this.addSelect(b, 'Handedness Layout', 'touchHandedness', [
        ['right', 'Right-Handed'], ['left', 'Left-Handed (Mirrored)'], ['custom', 'Custom']
      ]);
      this.addSelect(b, 'Aim Mode', 'touchAimMode', [['hold', 'Hold'], ['toggle', 'Toggle']]);
      this.addToggle(b, 'Auto-Fire on Target', 'touchAutoFire');
      this.addToggle(b, 'Gyro Aiming', 'touchGyro');
      if (this.settings.values.touchGyro) {
        this.addSlider(b, 'Gyro Sensitivity', 'touchGyroSens', 1, 20, 1);
      }
      this.addToggle(b, 'Haptics (Android)', 'touchHaptics');

      const editRow = document.createElement('div');
      editRow.className = 'set-row';
      const editBtn = document.createElement('button');
      editBtn.className = 'btn-cyan';
      editBtn.style.height = '42px';
      editBtn.textContent = 'EDIT TOUCH LAYOUT';
      editBtn.onclick = () => {
        this.close();
        if (this.onOpenTouchEditor) this.onOpenTouchEditor();
      };
      editRow.appendChild(editBtn);
      b.appendChild(editRow);
    } else if (tab === 'video') {
      this.addSelect(b, 'Quality Preset', 'qualityPreset', [
        ['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']
      ]);
      this.addSlider(b, 'Resolution Scale', 'resScale', 50, 100, 5, '%');
      this.addSlider(b, 'Field of View (Desktop)', 'fovDesktop', 70, 110, 1, '°');
      this.addSlider(b, 'Field of View (Mobile)', 'fovMobile', 70, 110, 1, '°');
      this.addSelect(b, 'FPS Cap', 'fpsCap', [[0, 'Unlimited'], [60, '60 FPS'], [30, '30 FPS']]);
      this.addToggle(b, 'VSync', 'vsync');
      this.addSlider(b, 'Brightness', 'brightness', 0, 100, 5, '%');
      this.addToggle(b, 'Show FPS Counter', 'showFps');
    } else if (tab === 'audio') {
      this.addSlider(b, 'Master Volume', 'volMaster', 0, 100, 5, '%');
      this.addSlider(b, 'Music Volume', 'volMusic', 0, 100, 5, '%');
      this.addSlider(b, 'Effects Volume', 'volEffects', 0, 100, 5, '%');
      this.addSlider(b, 'Voice Volume', 'volVoice', 0, 100, 5, '%');
      this.addToggle(b, 'Mute When Tab Hidden', 'muteOnHidden');
    } else if (tab === 'gameplay') {
      this.addSlider(b, 'HUD Scale', 'hudScale', 80, 130, 5, '%');
      this.addToggle(b, 'Show Motion Tracker', 'showTracker');
      this.addToggle(b, 'Show Enemy Count', 'showEnemyCount');
      this.addToggle(b, 'Show Round Timer', 'showTimer');
      this.addToggle(b, 'Damage Direction Indicators', 'showDamageArc');
      this.addSlider(b, 'Camera Shake', 'cameraShake', 0, 100, 5, '%');
    } else if (tab === 'access') {
      this.addSelect(b, 'Colorblind Mode', 'colorblindMode', [
        ['none', 'Off'],
        ['protanopia', 'Protanopia'],
        ['deuteranopia', 'Deuteranopia'],
        ['tritanopia', 'Tritanopia']
      ]);
      this.addToggle(b, 'Goliath (Hunter) Weak-Point Outline', 'hunterWeakOutline');
      this.addToggle(b, 'High-Contrast HUD', 'highContrastHud');
      this.addToggle(b, 'Subtitles & Combat Cues', 'subtitles');
      this.addToggle(b, 'Reduce Motion', 'reduceMotion');
      this.addToggle(b, 'Convert All Hold Actions to Toggles', 'allHoldToToggle');
    }
  }
}
