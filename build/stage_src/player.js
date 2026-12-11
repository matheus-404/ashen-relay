// Halo 3-Calibrated Player Controller (Doc Sections 1, 2E, 7, 12-17)
// Fixed 5.5 m/s walk/strafe (no sprint), crouch, responsive combat jump, shields/health, aim assist, wading ripples.

import { DEG2RAD, clampVal, lerpVal } from './constants_ext.js';

const WALK_SPEED = 5.5;      // Doc Section 12: fixed ~5.5 m/s walking and strafing, no sprint
const CROUCH_SPEED = 3.1;
const GRAVITY = 15.2;        // Floaty-yet-crisp Halo combat gravity
const JUMP_VEL = 6.9;        // Clears 1.1m Relay barriers & 1.0m jersey barriers cleanly
const STAND_HEIGHT = 1.88;
const CROUCH_HEIGHT = 1.24;
const STAND_EYE = 1.70;
const CROUCH_EYE = 1.10;
const PLAYER_RADIUS = 0.42;

export class PlayerController {
  constructor(collision, godMode = false) {
    this.collision = collision;
    this.godMode = godMode;

    // Courtyard start position (0, -55) facing North (+Y, yaw = 90 deg) toward Relay Platform
    this.x = 0.0;
    this.y = 0.0;
    const startFloor = this.collision.queryFloorAndCeiling(this.x, this.y, 100)[0];
    // The center of Lockout is a raised, walkable platform; avoid the absent legacy courtyard.
    this.z = startFloor > -100 ? startFloor + 0.08 : 12.58;
    this.vx = 0.0;
    this.vy = 0.0;
    this.vz = 0.0;

    this.yaw = 90.0 * DEG2RAD;
    this.pitch = 2.0 * DEG2RAD;

    this.grounded = true;
    this.crouching = false;
    this.eyeOffset = STAND_EYE;
    this.bobPhase = 0.0;
    this.bobAmount = 0.0;
    this.inWater = false;

    // Shields & Health (Doc Section 7)
    this.maxShield = 100.0;
    this.shield = 100.0;
    this.maxHealth = 45.0;
    this.health = 45.0;
    this.timeSinceDamage = 10.0;
    this.shieldBreakPulse = 0.0;
    this.lastDamageAngleWorld = 0.0;
    this.damageArcTimer = 0.0;

    // Camera recoil & screen shake
    this.recoilPitch = 0.0;
    this.recoilYaw = 0.0;
    this.shakeAmp = 0.0;

    // Aim-assist scratchpad
    this.aimOverEnemy = false;
    this.aimFriction = 1.0;
    this.strafeAssistYaw = 0.0;
  }

  resetToCourtyard() {
    this.x = 0.0;
    this.y = 0.0;
    const startFloor = this.collision.queryFloorAndCeiling(this.x, this.y, 100)[0];
    this.z = startFloor > -100 ? startFloor + 0.08 : 12.58;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.yaw = 90.0 * DEG2RAD;
    this.pitch = 2.0 * DEG2RAD;
    this.shield = this.maxShield;
    this.health = this.maxHealth;
    this.timeSinceDamage = 10.0;
  }

  // Evaluate controller/touch Aim Assist (target friction + modest strafe magnetism; never snaps, never auto-fires)
  computeAimAssist(dt, input, settings, entityWorld) {
    this.aimFriction = 1.0;
    this.strafeAssistYaw = 0.0;

    const scheme = input.activeScheme;
    if (scheme === 'kbm' || !entityWorld || entityWorld.enemyCount === 0) return;

    const strength = (scheme === 'touch' ? settings.values.touchAimAssist : settings.values.padAimAssist) * 0.01;
    if (strength <= 0.001) return;

    const eyeX = this.x, eyeY = this.y, eyeZ = this.z + this.eyeOffset;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fx = Math.cos(this.yaw) * cp;
    const fy = Math.sin(this.yaw) * cp;
    const fz = sp;

    let bestCone = 0.965; // ~15 deg outer cone
    let bestCrossZ = 0;
    let bestDist = 999;

    const ec = entityWorld.enemyCount;
    for (let i = 0; i < ec; i++) {
      if (entityWorld.eAlive && !entityWorld.eAlive[i]) continue;
      const hgt = entityWorld.eType[i] === 3 ? 1.9 : (entityWorld.eType[i] === 2 ? 1.45 : 0.9);
      const dx = entityWorld.eX[i] - eyeX;
      const dy = entityWorld.eY[i] - eyeY;
      const dz = (entityWorld.eZ[i] + hgt) - eyeZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1.0 || dist > 52.0) continue;

      const dot = (dx * fx + dy * fy + dz * fz) / dist;
      if (dot > bestCone) {
        bestCone = dot;
        bestDist = dist;
        // Horizontal angle error for gentle strafe tracking
        const hLen = Math.hypot(dx, dy) || 1.0;
        const hFx = Math.cos(this.yaw), hFy = Math.sin(this.yaw);
        bestCrossZ = hFx * (dy / hLen) - hFy * (dx / hLen);
      }
    }

    if (bestDist < 52.0) {
      const proximity = clampVal((bestCone - 0.965) / 0.035, 0, 1);
      // Slow look turn rate up to 48% at 100% strength when directly over enemy
      this.aimFriction = 1.0 - strength * 0.48 * proximity;
      // Modest strafe rotational stickiness only while player is actively moving
      const moveMag = Math.hypot(input.moveX, input.moveY);
      if (moveMag > 0.15) {
        this.strafeAssistYaw = bestCrossZ * strength * 0.75 * proximity * moveMag * dt;
      }
    }
  }

  takeDamage(amount, attackerX, attackerY, input) {
    if (this.godMode || amount <= 0) return;
    this.timeSinceDamage = 0.0;
    this.lastDamageAngleWorld = Math.atan2(attackerY - this.y, attackerX - this.x);
    this.damageArcTimer = 0.95;

    if (this.shield > 0) {
      const prevShield = this.shield;
      this.shield -= amount;
      if (this.shield <= 0) {
        const overflow = -this.shield;
        this.shield = 0;
        this.shieldBreakPulse = 1.0; // Triggers single shield-break bar pulse + strong haptic!
        this.health = Math.max(0, this.health - overflow * 0.5);
        if (input) input.triggerHaptic(0.8, 1.0, 300);
      } else if (prevShield > 0 && input) {
        input.triggerHaptic(0.35, 0.45, 110);
      }
    } else {
      this.health = Math.max(0, this.health - amount);
      if (input) input.triggerHaptic(0.6, 0.85, 160);
    }
    this.shakeAmp = Math.min(0.06, this.shakeAmp + 0.022);
  }

  update(dt, input, settings) {
    // 1. Look rotation (+X = East, +Y = North, +Z = Up)
    this.yaw += input.lookDeltaYaw;
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;

    const pitchLimit = 87.5 * DEG2RAD;
    this.pitch = clampVal(this.pitch + input.lookDeltaPitch, -pitchLimit, pitchLimit);

    // Smooth recoil recovery & camera shake decay
    const recDecay = Math.exp(-dt * 14.0);
    this.recoilPitch *= recDecay;
    this.recoilYaw *= recDecay;
    this.shakeAmp *= Math.exp(-dt * 11.0);

    // 2. Crouch transition (check ceiling headroom before uncrouching!)
    if (input.crouchActive) {
      this.crouching = true;
    } else if (this.crouching) {
      const fc = this.collision.queryFloorAndCeiling(this.x, this.y, this.z);
      if (this.z + STAND_HEIGHT + 0.05 < fc[1]) {
        this.crouching = false;
      }
    }
    const targetEye = this.crouching ? CROUCH_EYE : STAND_EYE;
    this.eyeOffset = lerpVal(this.eyeOffset, targetEye, 1.0 - Math.exp(-dt * 18.0));

    // 3. Horizontal Movement (5.5 m/s walk/strafe, 3.1 m/s crouch)
    const maxSpd = this.crouching ? CROUCH_SPEED : WALK_SPEED;
    const fwdX = Math.cos(this.yaw), fwdY = Math.sin(this.yaw);
    const rightX = fwdY, rightY = -fwdX;

    const wishVX = (fwdX * input.moveY + rightX * input.moveX) * maxSpd;
    const wishVY = (fwdY * input.moveY + rightY * input.moveX) * maxSpd;

    const accel = this.grounded ? 18.0 : 5.5;
    const blend = 1.0 - Math.exp(-accel * dt);
    this.vx = lerpVal(this.vx, wishVX, blend);
    this.vy = lerpVal(this.vy, wishVY, blend);

    // 4. Jump & Gravity
    if (this.grounded && input.jumpPressed) {
      this.vz = JUMP_VEL;
      this.grounded = false;
    }
    this.vz -= GRAVITY * dt;

    // 5. Integrate & Resolve World / Architecture / OBB Collision
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    const capH = this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT;
    const floorZ = this.collision.resolveCapsule(this, PLAYER_RADIUS, capH, 0.52);

    if (this.z <= floorZ + 0.02 && this.vz <= 0.05) {
      this.z = floorZ;
      this.vz = 0.0;
      this.grounded = true;
    } else if (this.z > floorZ + 0.08) {
      this.grounded = false;
    }

    // Ravine chasm safety recovery: if player drops deep into the -25m North Ravine, deal shield hit & return to south bridge approach
    // Grav Lift Check
    if (this.x > -4 && this.x < 4 && this.y > 20 && this.y < 28 && this.z < 6) {
      this.vz += 45.0 * dt;
      this.grounded = false;
    }

    if (this.z < -15.0) {
      this.takeDamage(999, this.x, this.y + 5, input);
      this.x = 0.0; this.y = 0.0;
      const safeFloor = this.collision.queryFloorAndCeiling(this.x, this.y, 5)[0];
      this.z = safeFloor > -100 ? safeFloor + 0.08 : 0.08;
      this.vx = 0; this.vy = 0; this.vz = 0;
    }

    // Check ankle-deep West Basin water wading
    this.inWater = (this.z < -0.05 && Math.hypot(this.x + 51.0, this.y) < 23.0);

    // Viewmodel walk bob
    const hSpeed = Math.hypot(this.vx, this.vy);
    if (this.grounded && hSpeed > 0.35) {
      this.bobPhase += dt * (7.5 + hSpeed * 0.8);
      this.bobAmount = lerpVal(this.bobAmount, Math.min(1.0, hSpeed / WALK_SPEED), 1.0 - Math.exp(-dt * 12.0));
    } else {
      this.bobAmount = lerpVal(this.bobAmount, 0.0, 1.0 - Math.exp(-dt * 10.0));
    }

    // 6. Shield Regeneration (4.5s delay -> 50/s recharge)
    this.timeSinceDamage += dt;
    if (this.timeSinceDamage >= 4.5 && this.shield < this.maxShield && this.health > 0) {
      this.shield = Math.min(this.maxShield, this.shield + 50.0 * dt);
      if (this.health < this.maxHealth) {
        this.health = Math.min(this.maxHealth, this.health + 12.0 * dt);
      }
    }
    if (this.shieldBreakPulse > 0) {
      this.shieldBreakPulse = Math.max(0, this.shieldBreakPulse - dt * 2.2);
    }
    if (this.damageArcTimer > 0) {
      this.damageArcTimer = Math.max(0, this.damageArcTimer - dt);
    }
  }
}
