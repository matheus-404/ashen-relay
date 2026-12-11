// Clean Minimal WebGPU HUD Renderer (Doc Section 7 & Section 17)
// All widgets default to 85% opacity, auto-fade to 35% after 3.0s of no change, and scale cleanly across desktop & mobile!

import { WEAPON_DEFS } from './weapons.js';
import { clampVal, lerpVal } from './constants_ext.js';

export class HudSystem {
  constructor() {
    this.hidden = false; // Photo-safe HUD toggle (H / D-Pad Down)

    // Per-widget inactivity change timestamps for 3.0s -> 35% auto-fade (Doc Section 7)
    this.shieldChangeT = 0;
    this.ammoChangeT = 0;
    this.trackerChangeT = 0;
    this.roundChangeT = 0;

    this.prevShield = -1;
    this.prevHealth = -1;
    this.prevWpnId = -1;
    this.prevMag = -1;
    this.prevRes = -1;
    this.prevG0 = -1;
    this.prevG1 = -1;
    this.prevGType = -1;
    this.prevSec = -1;
    this.prevEnemyCnt = -1;

    // Smoothed FPS counter
    this.fpsSmooth = 60.0;

    // Round center banner ("ROUND 01" / "ROUND COMPLETE" in 64px white for 2s)
    this.bannerText = '';
    this.bannerTimer = 0.0;
  }

  showCenterBanner(text, dur = 2.4) {
    this.bannerText = text;
    this.bannerTimer = dur;
  }

  widgetOpacity(timeSec, changedAt, highContrast) {
    const activeA = highContrast ? 1.0 : 0.85;
    const idleA   = highContrast ? 0.55 : 0.35;
    const elapsed = timeSec - changedAt;
    if (elapsed <= 3.0) return activeA;
    if (elapsed >= 3.6) return idleA;
    return lerpVal(activeA, idleA, (elapsed - 3.0) / 0.6);
  }

  getHostileColor(cbMode) {
    // Protanopia / Deuteranopia / Tritanopia accessible hostile colors (Doc Section 16.4)
    if (cbMode === 'protanopia' || cbMode === 'deuteranopia') return [1.0, 0.72, 0.12];
    if (cbMode === 'tritanopia') return [1.0, 0.24, 0.72];
    return [1.0, 0.22, 0.22];
  }

  render(dt, timeSec, hud, player, weaponSys, entityWorld, input, settings, roundNum = 1, roundRemainingSec = 300) {
    if (dt > 0.0001) {
      this.fpsSmooth = lerpVal(this.fpsSmooth, 1.0 / dt, 0.08);
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    }

    const W = hud.screenW;
    const H = hud.screenH;
    hud.begin(W, H);

    if (this.hidden) return;

    const sv = settings.values;
    const isTouch = (input.activeScheme === 'touch');
    // Doc Section 17: sizes in Section 7 are for 1920x1080; scale with shorter screen edge * hudScale * (1.15 on mobile)
    const ui = (Math.min(W, H) / 1080.0) * (sv.hudScale * 0.0125) * (isTouch ? 1.15 : 1.0);
    const pad = Math.max(22 * ui, 18); // >= 16px inside safe area
    const highC = sv.highContrastHud;
    const hostileRGB = this.getHostileColor(sv.colorblindMode);
    const hr = hostileRGB[0], hg = hostileRGB[1], hb = hostileRGB[2];

    // =========================================================================
    // 1. SHIELD AND HEALTH BAR (Top Center: 360px wide x 8px tall, cyan, no numbers)
    // =========================================================================
    const shInt = (player.shield * 10) | 0;
    const hpInt = (player.health * 10) | 0;
    if (shInt !== this.prevShield || hpInt !== this.prevHealth) {
      this.prevShield = shInt;
      this.prevHealth = hpInt;
      this.shieldChangeT = timeSec;
    }
    const shAlpha = this.widgetOpacity(timeSec, this.shieldChangeT, highC);
    const pulseBoost = player.shieldBreakPulse * (sv.reduceMotion ? 0.0 : 1.0);
    const barW = (360 + pulseBoost * 18) * ui;
    const barH = (8 + pulseBoost * 3) * ui;
    const barX = (W - barW) * 0.5;
    const barY = pad + 8 * ui;

    // Backing track & crisp end brackets
    hud.drawRect(barX, barY, barW, barH, 1.0, 1.0, 1.0, shAlpha * 0.18);
    hud.drawRect(barX - 3 * ui, barY - 2 * ui, 2 * ui, barH + 4 * ui, 1.0, 1.0, 1.0, shAlpha * 0.65);
    hud.drawRect(barX + barW + 1 * ui, barY - 2 * ui, 2 * ui, barH + 4 * ui, 1.0, 1.0, 1.0, shAlpha * 0.65);

    const shFrac = clampVal(player.shield / player.maxShield, 0, 1);
    if (shFrac > 0.002) {
      hud.drawRect(barX, barY, barW * shFrac, barH, 0.0, 0.90, 1.0, shAlpha);
    } else {
      // Shields broken: pulse bar outline & show thin red health segment beneath!
      if (pulseBoost > 0.02) {
        hud.drawRect(barX, barY, barW, barH, hr, hg, hb, pulseBoost * 0.75);
      }
      const hpFrac = clampVal(player.health / player.maxHealth, 0, 1);
      const hpY = barY + barH + 4 * ui;
      const hpH = 4.5 * ui;
      hud.drawRect(barX, hpY, barW, hpH, 1.0, 1.0, 1.0, shAlpha * 0.16);
      hud.drawRect(barX, hpY, barW * hpFrac, hpH, hr, hg, hb, Math.max(shAlpha, 0.85));
    }

    // =========================================================================
    // 2. MOTION TRACKER (150px circle, 30% dark center, 2px white ring, 1Hz sweep)
    // =========================================================================
    if (sv.showTracker) {
      const trDiam = 150 * ui;
      const trRad = trDiam * 0.5;
      // Mobile moves up & right of movement joystick area (~20% from left, 55% from bottom per Section 17)
      const trCX = isTouch ? (W * 0.20) : (pad + trRad + 6 * ui);
      const trCY = isTouch ? (H * 0.45) : (H - pad - trRad - 6 * ui);

      // Count nearby radar blips to trigger active opacity
      let nearEnemies = 0;
      const rangeM = 28.0;
      const ec = entityWorld.enemyCount;
      for (let i = 0; i < ec; i++) {
        if (!entityWorld.eAlive[i]) continue;
        if (Math.hypot(entityWorld.eX[i] - player.x, entityWorld.eY[i] - player.y) <= rangeM) nearEnemies++;
      }
      if (nearEnemies > 0) this.trackerChangeT = timeSec;
      const trAlpha = this.widgetOpacity(timeSec, this.trackerChangeT, highC);

      // 30% dark center + 1-second sweep ring + 2px white outer ring
      hud.drawSprite('circleFill', trCX, trCY, trRad, trRad, 0.03, 0.05, 0.09, 0.30);
      const sweepT = timeSec % 1.0;
      const sweepR = Math.max(4 * ui, trRad * sweepT);
      hud.drawSprite('circleRing', trCX, trCY, sweepR, sweepR, 0.4, 0.92, 1.0, (1.0 - sweepT) * trAlpha * 0.45);
      hud.drawSprite('circleRing', trCX, trCY, trRad, trRad, 1.0, 1.0, 1.0, trAlpha);
      // Player center self-dot
      hud.drawSprite('circleFill', trCX, trCY, 2.5 * ui, 2.5 * ui, 1.0, 1.0, 1.0, trAlpha);

      // Rotate world offset (dx, dy) into player-heading-UP radar coordinates:
      // Forward = (cosYaw, sinYaw) -> screen -Y; Right = (sinYaw, -cosYaw) -> screen +X
      const cyw = Math.cos(player.yaw), syw = Math.sin(player.yaw);
      const scalePx = (trRad - 7 * ui) / rangeM;

      // Vehicles as white triangles (Doc Section 7)
      for (let v = 0; v < 5; v++) {
        const dx = entityWorld.vX[v] - player.x;
        const dy = entityWorld.vY[v] - player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > rangeM) continue;
        const rx = (dx * syw - dy * cyw) * scalePx;
        const ry = -(dx * cyw + dy * syw) * scalePx;
        hud.drawSprite('triangle', trCX + rx, trCY + ry, 4.8 * ui, 4.8 * ui, 1.0, 1.0, 1.0, trAlpha * 0.95);
      }

      // Enemies as small red (or colorblind-adjusted) dots
      for (let i = 0; i < ec; i++) {
        if (!entityWorld.eAlive[i]) continue;
        const dx = entityWorld.eX[i] - player.x;
        const dy = entityWorld.eY[i] - player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > rangeM) continue;
        const rx = (dx * syw - dy * cyw) * scalePx;
        const ry = -(dx * cyw + dy * syw) * scalePx;
        const dotR = (entityWorld.eType[i] === 3 ? 4.4 : 3.2) * ui;
        hud.drawSprite('circleFill', trCX + rx, trCY + ry, dotR, dotR, hr, hg, hb, Math.max(trAlpha, 0.85));
      }
    }

    // =========================================================================
    // 3. AMMO & GRENADES (Bottom Right: 14px name, 48px mag / line / 24px reserve, Grenade icons left)
    // =========================================================================
    {
      const slot = weaponSys.currentWeapon();
      const def = WEAPON_DEFS[slot.id];
      const g0 = weaponSys.grenades[0], g1 = weaponSys.grenades[1], gt = weaponSys.activeGrenadeType;

      if (
        slot.id !== this.prevWpnId || slot.mag !== this.prevMag || slot.reserve !== this.prevRes ||
        g0 !== this.prevG0 || g1 !== this.prevG1 || gt !== this.prevGType
      ) {
        this.prevWpnId = slot.id; this.prevMag = slot.mag; this.prevRes = slot.reserve;
        this.prevG0 = g0; this.prevG1 = g1; this.prevGType = gt;
        this.ammoChangeT = timeSec;
      }
      const amAlpha = this.widgetOpacity(timeSec, this.ammoChangeT, highC);

      // On mobile, shift ammo block left of the Fire/Aim touch cluster (Doc Section 17)
      const rightEdge = isTouch ? (W * 0.66) : (W - pad - 10 * ui);
      const blockW = 152 * ui;
      const blockX = rightEdge - blockW;
      const baseY = H - pad - 108 * ui;

      // Weapon name in 14px ALL CAPS above numbers
      hud.drawText(def.name, blockX, baseY, 14 * ui, 1.0, 1.0, 1.0, amAlpha, 1.6 * ui);

      // Large current-magazine number (48px)
      const lowMag = slot.mag <= Math.ceil(def.mag * 0.25);
      const mr = lowMag ? 1.0 : 1.0;
      const mg = lowMag ? 0.60 : 1.0;
      const mb = lowMag ? 0.24 : 1.0;
      hud.drawUint(slot.mag, def.alien ? 3 : 2, blockX, baseY + 20 * ui, 48 * ui, mr, mg, mb, amAlpha);
      if (weaponSys.reloading) {
        hud.drawText('RLD', blockX + 86 * ui, baseY + 38 * ui, 14 * ui, 0.0, 0.90, 1.0, amAlpha);
      }

      // Thin horizontal separator line + reserve number (24px) beneath
      hud.drawRect(blockX, baseY + 74 * ui, 118 * ui, Math.max(1, 1.4 * ui), 1.0, 1.0, 1.0, amAlpha * 0.55);
      if (def.alien) {
        hud.drawText('CORE %', blockX, baseY + 82 * ui, 16 * ui, 0.4, 0.92, 1.0, amAlpha * 0.85);
      } else {
        hud.drawUint(slot.reserve, 3, blockX, baseY + 80 * ui, 24 * ui, 1.0, 1.0, 1.0, amAlpha * 0.85);
      }

      // Grenades left of the ammo block: Frag & Plasma icons + counts (selected = full white, other = dimmed)
      const gxBase = blockX - 108 * ui;
      const gyBase = baseY + 36 * ui;
      const fragA = (gt === 0) ? amAlpha : (amAlpha * 0.36);
      const plasA = (gt === 1) ? amAlpha : (amAlpha * 0.36);

      hud.drawSprite('fragIcon', gxBase + 12 * ui, gyBase + 12 * ui, 11 * ui, 11 * ui, 1.0, 1.0, 1.0, fragA);
      hud.drawUint(g0, 1, gxBase + 26 * ui, gyBase + 2 * ui, 20 * ui, 1.0, 1.0, 1.0, fragA);

      hud.drawSprite('plasmaIcon', gxBase + 58 * ui, gyBase + 12 * ui, 11 * ui, 11 * ui, 0.35, 0.95, 1.0, plasA);
      hud.drawUint(g1, 1, gxBase + 73 * ui, gyBase + 2 * ui, 20 * ui, 0.55, 0.96, 1.0, plasA);
    }

    // =========================================================================
    // 4. ROUND INFO (Top Right: "ROUND 01" 20px, Timer "05:00" 28px, "ENEMIES: NN" tiny line)
    // =========================================================================
    {
      const secInt = Math.max(0, Math.ceil(roundRemainingSec));
      const aliveCnt = entityWorld.aliveEnemyCount();
      if (secInt !== this.prevSec || aliveCnt !== this.prevEnemyCnt) {
        this.prevSec = secInt;
        this.prevEnemyCnt = aliveCnt;
        this.roundChangeT = timeSec;
      }
      const rdAlpha = this.widgetOpacity(timeSec, this.roundChangeT, highC);
      const rx = W - pad - 154 * ui;
      const ry = pad + 4 * ui;

      hud.drawText('ROUND', rx, ry, 20 * ui, 1.0, 1.0, 1.0, rdAlpha);
      hud.drawUint(roundNum, 2, rx + 88 * ui, ry, 20 * ui, 1.0, 1.0, 1.0, rdAlpha);

      if (sv.showTimer) {
        const mins = (secInt / 60) | 0;
        const secs = secInt % 60;
        // Under 30s left: turns warm orange (#FF9A3C) and pulses!
        const urgent = secInt <= 30;
        const pulse = urgent && !sv.reduceMotion ? (0.72 + 0.28 * Math.sin(timeSec * 8.0)) : 1.0;
        const tr = urgent ? 1.0 : 1.0;
        const tg = urgent ? 0.604 : 1.0;
        const tb = urgent ? 0.235 : 1.0;
        const ty = ry + 26 * ui;
        hud.drawUint(mins, 2, rx, ty, 28 * ui, tr, tg, tb, rdAlpha * pulse);
        hud.drawText(':', rx + 40 * ui, ty - 1 * ui, 28 * ui, tr, tg, tb, rdAlpha * pulse);
        hud.drawUint(secs, 2, rx + 53 * ui, ty, 28 * ui, tr, tg, tb, rdAlpha * pulse);
      }

      if (sv.showEnemyCount) {
        const ey = ry + 62 * ui;
        hud.drawText('ENEMIES:', rx, ey, 13 * ui, 1.0, 1.0, 1.0, rdAlpha * 0.85);
        hud.drawUint(aliveCnt, 2, rx + 84 * ui, ey, 13 * ui, 1.0, 1.0, 1.0, rdAlpha * 0.85);
      }

      if (sv.showFps) {
        const fy = ry + 82 * ui;
        hud.drawText('FPS:', rx, fy, 12 * ui, 0.0, 0.9, 1.0, 0.75);
        hud.drawUint(Math.round(this.fpsSmooth), 3, rx + 44 * ui, fy, 12 * ui, 0.0, 0.9, 1.0, 0.75);
      }
    }

    // =========================================================================
    // 5. CROSSHAIR (4px center dot + four 6px ticks spread by weapon bloom; red over enemy)
    // =========================================================================
    {
      const cx = W * 0.5, cy = H * 0.5;
      const over = player.aimOverEnemy;
      const cr = over ? hr : 1.0;
      const cg = over ? hg : 1.0;
      const cb = over ? hb : 1.0;
      const ca = highC ? 1.0 : 0.85;

      // 4px center dot (radius = 2px)
      hud.drawSprite('circleFill', cx, cy, 2.0 * ui, 2.0 * ui, cr, cg, cb, ca);

      // Four 6px-long tick marks spread dynamically by weapon bloom
      const gap = (6.0 + weaponSys.bloomDeg * 4.8) * ui;
      const tickLen = 6.0 * ui;
      const tickTh = Math.max(1.5, 1.6 * ui);
      hud.drawRect(cx - tickTh * 0.5, cy - gap - tickLen, tickTh, tickLen, cr, cg, cb, ca); // Top
      hud.drawRect(cx - tickTh * 0.5, cy + gap,           tickTh, tickLen, cr, cg, cb, ca); // Bottom
      hud.drawRect(cx - gap - tickLen, cy - tickTh * 0.5, tickLen, tickTh, cr, cg, cb, ca); // Left
      hud.drawRect(cx + gap,           cy - tickTh * 0.5, tickLen, tickTh, cr, cg, cb, ca); // Right

      // Clean geometric ADS scope framing when zoomed >= 1.8x
      const zf = weaponSys.currentZoomFactor();
      if (zf > 1.55) {
        const sr = Math.min(W, H) * (zf > 3.5 ? 0.34 : 0.22);
        hud.drawSprite('circleRing', cx, cy, sr, sr, 0.0, 0.9, 1.0, weaponSys.zoomBlend * 0.42);
      }

      // Hit feedback: small white "X" on hit; larger red "X" on kill (no floating numbers, no kill feed!)
      const wu = hud.atlas.whiteUV[0], wv = hud.atlas.whiteUV[1];
      if (weaponSys.killMarkerTimer > 0) {
        const ka = clampVal(weaponSys.killMarkerTimer / 0.24, 0, 1);
        const len = 13.0 * ui;
        hud.pushRotatedQuad(cx, cy, len, 1.5 * ui,  Math.PI * 0.25, wu, wv, wu, wv, hr, hg, hb, ka);
        hud.pushRotatedQuad(cx, cy, len, 1.5 * ui, -Math.PI * 0.25, wu, wv, wu, wv, hr, hg, hb, ka);
      } else if (weaponSys.hitMarkerTimer > 0) {
        const ha = clampVal(weaponSys.hitMarkerTimer / 0.13, 0, 1);
        const len = 8.0 * ui;
        hud.pushRotatedQuad(cx, cy, len, 1.2 * ui,  Math.PI * 0.25, wu, wv, wu, wv, 1.0, 1.0, 1.0, ha);
        hud.pushRotatedQuad(cx, cy, len, 1.2 * ui, -Math.PI * 0.25, wu, wv, wu, wv, 1.0, 1.0, 1.0, ha);
      }

      // Damage Direction Arc: thin red arc (6px thick) pointing toward attacker
      if (sv.showDamageArc && player.damageArcTimer > 0) {
        const da = clampVal(player.damageArcTimer / 0.95, 0, 1) * 0.88;
        // Relative angle from player's forward (+Y up on screen = 0)
        const rel = player.yaw - player.lastDamageAngleWorld;
        const arcR = Math.min(W, H) * 0.30;
        for (let seg = -2; seg <= 2; seg++) {
          const a = rel + seg * 0.13;
          const ax = cx + Math.sin(a) * arcR;
          const ay = cy - Math.cos(a) * arcR;
          hud.pushRotatedQuad(ax, ay, 14 * ui, 3.0 * ui, a, wu, wv, wu, wv, hr, hg, hb, da * (1.0 - Math.abs(seg) * 0.18));
        }
      }
    }

    // =========================================================================
    // 6. DYNAMIC INPUT-AWARE PICKUP / AMMO CRATE PROMPT
    // =========================================================================
    if (weaponSys.nearbyKind !== 0) {
      const glyph = input.getInteractPromptGlyph();
      let msg = '';
      if (weaponSys.nearbyKind === 2) {
        msg = glyph + ' REFILL AMMO';
      } else {
        const wName = WEAPON_DEFS[weaponSys.pWpnId[weaponSys.nearbyIndex]].name;
        msg = (isTouch ? glyph : ('HOLD ' + glyph)) + ' SWAP ' + wName;
      }
      const tw = hud.measureText(msg, 16 * ui);
      const px = (W - tw) * 0.5;
      const py = H * 0.67;
      hud.drawText(msg, px, py, 16 * ui, 1.0, 1.0, 1.0, 0.90);
      if (input.interactHoldProgress > 0.02) {
        hud.drawRect(px, py + 24 * ui, tw, 3 * ui, 1, 1, 1, 0.25);
        hud.drawRect(px, py + 24 * ui, tw * input.interactHoldProgress, 3 * ui, 0, 0.9, 1, 0.95);
      }
    }

    // =========================================================================
    // 7. ROUND START / END CENTER BANNER (64px white, 2s fade)
    // =========================================================================
    if (this.bannerTimer > 0 && this.bannerText) {
      const ba = clampVal(Math.min(this.bannerTimer, 2.4 - this.bannerTimer + 0.4) * 1.6, 0, 0.92);
      const tw = hud.measureText(this.bannerText, 64 * ui);
      hud.drawText(this.bannerText, (W - tw) * 0.5, H * 0.34, 64 * ui, 1.0, 1.0, 1.0, ba);
    }

    // =========================================================================
    // 8. MOBILE TOUCH CONTROLS OVERLAY (when activeScheme === 'touch')
    // =========================================================================
    input.drawTouchControls(hud);
  }
}
