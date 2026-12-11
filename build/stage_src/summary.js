// Section 8 Checkpoint Screen & Section 9 5-Card "Wrapped" Run Summary + 1080x1920 PNG Share Image Exporter

import { NAMES } from './constants.js';
import { WEAPON_DEFS } from './weapons.js';

function pad2(n) { return n < 10 ? '0' + n : '' + n; }

export function formatDurationMMSS(totalSec) {
  const s = Math.max(0, Math.round(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return pad2(m) + ':' + pad2(rem);
}

export function computeEarnedTitle(weaponSys, vehicleKills = 0, vehicleTimeSec = 0) {
  const hunters = weaponSys.killsByEnemyType[3];
  if (hunters >= 4) return "THE GOLIATH'S BANE";
  if (vehicleTimeSec > 90 || vehicleKills >= 10) return 'DUST RUNNER';
  if (weaponSys.meleeKills >= 8 || weaponSys.killsByWeapon[11] >= 5) return 'PHASE DANCER';
  if (weaponSys.longestHeadshotM >= 35.0) return 'SNIPER OF EAST RIDGE';
  if (weaponSys.totalKills >= 40) return 'ASHEN VANGUARD';
  return 'RELAY SENTINEL';
}

export function computeMostUsedWeaponName(weaponSys) {
  let bestIdx = 0, bestVal = -1;
  for (let i = 0; i < 13; i++) {
    const score = weaponSys.killsByWeapon[i] * 5 + weaponSys.shotsByWeapon[i];
    if (score > bestVal) { bestVal = score; bestIdx = i; }
  }
  return WEAPON_DEFS[bestIdx].name;
}

// Render Vertical 1080 x 1920 Combined Share Poster onto an Off-Screen Canvas & return PNG Blob! (Doc Section 9 & 17)
export function renderCombinedShareImageBlob(stats) {
  return new Promise((resolve) => {
    const W = 1080, H = 1920;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');

    // 1. Background: dark gradient from deep indigo (#1B1F3B) to burnt orange (#D9622B)
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0.0, '#1B1F3B');
    grad.addColorStop(0.58, '#261C38');
    grad.addColorStop(1.0, '#D9622B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 2. Faint Ring-Arc Megastructure graphic in the upper third
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.20)';
    ctx.lineWidth = 42;
    ctx.beginPath();
    ctx.arc(W * 1.05, -80, 760, Math.PI * 0.48, Math.PI * 0.96);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(W * 1.05, -80, 738, Math.PI * 0.48, Math.PI * 0.96);
    ctx.stroke();
    ctx.restore();

    // Subtle framing border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, W - 96, H - 96);

    const fontFam = '"Segoe UI", "Inter", -apple-system, Roboto, Helvetica, Arial, sans-serif';

    // 3. Top Header: Earned Playstyle Title + Optional Display Name
    ctx.fillStyle = '#00E5FF';
    ctx.font = `600 24px ${fontFam}`;
    ctx.textAlign = 'center';
    ctx.fillText('INSTALLATION 04-ASHEN // COMBAT RECORD', W * 0.5, 165);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `200 68px ${fontFam}`;
    ctx.fillText(stats.earnedTitle, W * 0.5, 268);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.font = `300 30px ${fontFam}`;
    const subLine = stats.playerName
      ? `${stats.playerName.toUpperCase()}  •  ${stats.totalTimeStr} SURVIVED  •  ${stats.inputDevice.toUpperCase()}`
      : `SURVIVED ${stats.totalTimeStr}  •  INPUT: ${stats.inputDevice.toUpperCase()}`;
    ctx.fillText(subLine, W * 0.5, 336);

    // 4. Middle 2 x 2 Key Stats Grid (Rounds, Kills, Accuracy, Best Weapon)
    const cards = [
      { label: 'ROUNDS SURVIVED', value: String(stats.rounds) },
      { label: 'TOTAL KILLS',     value: String(stats.totalKills) },
      { label: 'ACCURACY',        value: stats.accuracyPct + '%' },
      { label: 'SIGNATURE WEAPON',value: stats.bestWeapon }
    ];

    const gx0 = 94, gy0 = 430, cw = 426, ch = 310, gap = 40;
    for (let i = 0; i < 4; i++) {
      const col = i & 1, row = i >> 1;
      const x = gx0 + col * (cw + gap);
      const y = gy0 + row * (ch + gap);

      ctx.fillStyle = 'rgba(9, 12, 22, 0.62)';
      ctx.fillRect(x, y, cw, ch);
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, cw, ch);

      ctx.fillStyle = 'rgba(220, 235, 245, 0.75)';
      ctx.font = `400 22px ${fontFam}`;
      ctx.textAlign = 'left';
      ctx.fillText(cards[i].label, x + 32, y + 58);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = i === 3 ? `300 42px ${fontFam}` : `200 92px ${fontFam}`;
      ctx.fillText(cards[i].value, x + 32, i === 3 ? y + 185 : y + 210);
    }

    // 5. Faction Kill Breakdown Horizontal Bars beneath the 2x2 grid
    const byY = 1165;
    ctx.fillStyle = 'rgba(9, 12, 22, 0.56)';
    ctx.fillRect(94, byY, W - 188, 360);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.strokeRect(94, byY, W - 188, 360);

    const eNames = [NAMES.enemies.grunt, NAMES.enemies.jackal, NAMES.enemies.elite, NAMES.enemies.hunter];
    const eCols  = ['#FF8A3D', '#35E0FF', '#4D88FF', '#4CFF68'];
    const maxK = Math.max(1, ...stats.killsByType);

    for (let k = 0; k < 4; k++) {
      const ry = byY + 52 + k * 76;
      ctx.fillStyle = 'rgba(240, 245, 250, 0.9)';
      ctx.font = `400 24px ${fontFam}`;
      ctx.textAlign = 'left';
      ctx.fillText(eNames[k] + 'S', 132, ry + 24);

      const barX = 320, barMaxW = 500;
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(barX, ry + 4, barMaxW, 24);
      ctx.fillStyle = eCols[k];
      ctx.fillRect(barX, ry + 4, Math.max(6, (stats.killsByType[k] / maxK) * barMaxW), 24);

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'right';
      ctx.fillText(String(stats.killsByType[k]), 936, ry + 25);
    }

    // 6. Bottom Game Logo + Procedural Matrix QR / Short-Link Badge in bottom-right corner
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `200 58px ${fontFam}`;
    ctx.fillText('ASHEN RELAY', 94, 1735);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.80)';
    ctx.font = `400 22px ${fontFam}`;
    ctx.fillText('WAVE SURVIVAL // ARCHON RING', 98, 1782);

    // Crisp deterministic QR-style matrix badge + short link in bottom-right (Doc Section 9)
    const qx = W - 214, qy = 1666, qSize = 112;
    ctx.fillStyle = 'rgba(10, 13, 22, 0.85)';
    ctx.fillRect(qx - 8, qy - 8, qSize + 16, qSize + 16);
    ctx.fillStyle = '#FFFFFF';
    const cells = 7, cs = qSize / cells;
    for (let r = 0; r < cells; r++) {
      for (let col = 0; col < cells; col++) {
        const corner = (r < 2 && col < 2) || (r < 2 && col > 4) || (r > 4 && col < 2);
        const bit = ((r * 17 + col * 31 + stats.rounds + stats.totalKills) & 1) === 1;
        if (corner || bit) ctx.fillRect(qx + col * cs + 1, qy + r * cs + 1, cs - 2, cs - 2);
      }
    }
    ctx.textAlign = 'right';
    ctx.font = `400 18px ${fontFam}`;
    ctx.fillText('ashenrelay.gg', W - 94, 1815);

    c.toBlob((blob) => resolve({ blob, width: W, height: H, canvas: c }), 'image/png');
  });
}

export class PostRoundUI {
  constructor(input) {
    this.input = input;
    this.checkpointEl = document.getElementById('checkpoint-screen');
    this.cpTitle = document.getElementById('cp-title');
    this.cpTime = document.getElementById('cp-time');
    this.cpKills = document.getElementById('cp-kills');
    this.cpAcc = document.getElementById('cp-acc');
    this.cpNextNote = document.getElementById('cp-next-note');
    this.btnContinue = document.getElementById('btn-cp-continue');
    this.btnFinish = document.getElementById('btn-cp-finish');
    this.confirmRow = document.getElementById('cp-confirm-row');
    this.cpFocus = 0; // 0 = CONTINUE (default focus w/ 2px cyan outline), 1 = FINISH

    this.summaryEl = document.getElementById('summary-screen');
    this.cardBody = document.getElementById('wrapped-card-body');
    this.cardDots = document.getElementById('wrapped-dots');
    this.nameInput = document.getElementById('wrapped-name-input');
    this.cardIndex = 0;
    this.currentStats = null;
    this.lastShareBlob = null;

    this.onContinue = null;
    this.onFinishConfirmed = null;
    this.onRestartTitle = null;

    this.bindEvents();
  }

  bindEvents() {
    this.btnContinue.addEventListener('click', () => {
      this.checkpointEl.classList.add('hidden');
      if (this.onContinue) this.onContinue();
    });

    this.btnFinish.addEventListener('click', () => {
      // Doc Section 17: FINISH always asks "Finish this run?" with Yes / No to prevent accidental taps
      this.confirmRow.classList.remove('hidden');
    });

    document.getElementById('btn-cp-yes').addEventListener('click', () => {
      this.confirmRow.classList.add('hidden');
      this.checkpointEl.classList.add('hidden');
      if (this.onFinishConfirmed) this.onFinishConfirmed();
    });

    document.getElementById('btn-cp-no').addEventListener('click', () => {
      this.confirmRow.classList.add('hidden');
    });

    document.getElementById('btn-card-prev').addEventListener('click', () => this.stepCard(-1));
    document.getElementById('btn-card-next').addEventListener('click', () => this.stepCard(1));

    document.getElementById('btn-share-dl').addEventListener('click', async () => {
      const res = await this.generateSharePng();
      if (!res || !res.blob) return;
      // On mobile where Web Share API level 2 with files is supported, open native share sheet
      if (this.input.activeScheme === 'touch' && navigator.canShare && navigator.share) {
        try {
          const file = new File([res.blob], 'ashen-relay-run.png', { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: 'Ashen Relay Run' });
            return;
          }
        } catch (_) { /* fall back to download */ }
      }
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ashen-relay-wrapped.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    });

    const btnCopy = document.getElementById('btn-share-copy');
    if (!(navigator.clipboard && window.ClipboardItem)) {
      btnCopy.classList.add('hidden');
    } else {
      btnCopy.addEventListener('click', async () => {
        const res = await this.generateSharePng();
        if (!res || !res.blob) return;
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': res.blob })]);
          btnCopy.textContent = 'COPIED!';
          setTimeout(() => { btnCopy.textContent = 'COPY IMAGE'; }, 1800);
        } catch (_) { /* ignore */ }
      });
    }

    document.getElementById('btn-summary-done').addEventListener('click', () => {
      this.summaryEl.classList.add('hidden');
      if (this.onRestartTitle) this.onRestartTitle();
    });

    // Keyboard navigation for Checkpoint & 5-Card Run Summary (Doc Section 17)
    window.addEventListener('keydown', (e) => {
      if (!this.checkpointEl.classList.contains('hidden')) {
        if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
          this.cpFocus = 1 - this.cpFocus;
          this.updateCheckpointFocus();
        } else if (e.code === 'Enter') {
          if (this.cpFocus === 0) this.btnContinue.click();
          else this.btnFinish.click();
        }
      } else if (!this.summaryEl.classList.contains('hidden') && document.activeElement !== this.nameInput) {
        if (e.code === 'ArrowRight' || e.code === 'Enter') this.stepCard(1);
        else if (e.code === 'ArrowLeft' || e.code === 'Backspace') this.stepCard(-1);
      }
    });
  }

  updateCheckpointFocus() {
    this.btnContinue.classList.toggle('focused', this.cpFocus === 0);
    this.btnFinish.classList.toggle('focused', this.cpFocus === 1);
  }

  openCheckpoint(roundCompleted, totalTimeSec, weaponSys) {
    this.cpFocus = 0;
    this.confirmRow.classList.add('hidden');
    this.cpTitle.textContent = `ROUND ${pad2(roundCompleted)} COMPLETE`;
    this.cpTime.textContent = formatDurationMMSS(totalTimeSec);
    this.cpKills.textContent = String(weaponSys.blockKills);
    const acc = weaponSys.blockShotsFired > 0
      ? Math.round((weaponSys.blockShotsHit / weaponSys.blockShotsFired) * 100)
      : 0;
    this.cpAcc.textContent = acc + '%';
    this.cpNextNote.textContent = `Next: Round ${pad2(roundCompleted + 1)}. Difficulty increases.`;
    this.updateCheckpointFocus();
    this.checkpointEl.classList.remove('hidden');
  }

  openRunSummary(roundsSurvived, totalTimeSec, weaponSys, vehicleKills = 0, longestDriveM = 0) {
    const acc = weaponSys.shotsFired > 0 ? Math.round((weaponSys.shotsHit / weaponSys.shotsFired) * 100) : 0;
    this.currentStats = {
      rounds: roundsSurvived,
      totalTimeSec,
      totalTimeStr: formatDurationMMSS(totalTimeSec),
      totalKills: weaponSys.totalKills,
      killsByType: Array.from(weaponSys.killsByEnemyType),
      accuracyPct: acc,
      bestWeapon: computeMostUsedWeaponName(weaponSys),
      favKill: weaponSys.meleeKills > weaponSys.grenadeKills ? 'CLOSE-QUARTERS MELEE' : (weaponSys.grenadeKills > 0 ? 'ORDNANCE DETONATION' : 'PRECISION FIRE'),
      longestHeadshotM: Number(weaponSys.longestHeadshotM.toFixed(1)),
      vehicleKills,
      longestDriveM: Math.round(longestDriveM),
      earnedTitle: computeEarnedTitle(weaponSys, vehicleKills, longestDriveM * 0.1),
      inputDevice: this.input.activeScheme,
      playerName: ''
    };
    this.cardIndex = 0;
    this.renderSummaryCard();
    this.summaryEl.classList.remove('hidden');
  }

  stepCard(delta) {
    this.cardIndex = Math.max(0, Math.min(4, this.cardIndex + delta));
    this.renderSummaryCard();
  }

  renderSummaryCard() {
    const s = this.currentStats;
    if (!s) return;
    const idx = this.cardIndex;

    let html = '';
    if (idx === 0) {
      html = `<div class="wc-kicker">CARD 01 / 05 // SURVIVAL</div>
              <div class="wc-headline">YOU SURVIVED<br>${s.rounds} ROUND${s.rounds === 1 ? '' : 'S'}</div>
              <div class="wc-huge">${s.totalTimeStr}</div>
              <div class="wc-sub">PLAY TIME ON INSTALLATION 04-ASHEN</div>`;
    } else if (idx === 1) {
      const maxK = Math.max(1, ...s.killsByType);
      const rows = [
        [NAMES.enemies.grunt + 'S', s.killsByType[0], '#ff8a3d'],
        [NAMES.enemies.jackal + 'S', s.killsByType[1], '#35e0ff'],
        [NAMES.enemies.elite + 'S', s.killsByType[2], '#4d88ff'],
        [NAMES.enemies.hunter + 'S', s.killsByType[3], '#4cff68']
      ].map(([lbl, cnt, col]) =>
        `<div class="wc-bar-row"><span>${lbl}</span><div class="wc-bar-track"><div class="wc-bar-fill" style="width:${Math.max(4, (cnt / maxK) * 100)}%;background:${col}"></div></div><strong>${cnt}</strong></div>`
      ).join('');
      html = `<div class="wc-kicker">CARD 02 / 05 // HOSTILES ELIMINATED</div>
              <div class="wc-huge">${s.totalKills}</div>
              <div class="wc-bars">${rows}</div>`;
    } else if (idx === 2) {
      html = `<div class="wc-kicker">CARD 03 / 05 // ARSENAL</div>
              <div class="wc-stat-block"><span>MOST-USED WEAPON</span><strong>${s.bestWeapon}</strong></div>
              <div class="wc-stat-block"><span>FAVORITE KILL STYLE</span><strong>${s.favKill}</strong></div>
              <div class="wc-stat-block"><span>LONGEST HEADSHOT</span><strong>${s.longestHeadshotM} m</strong></div>
              <div class="wc-stat-block"><span>OVERALL ACCURACY</span><strong>${s.accuracyPct}%</strong></div>`;
    } else if (idx === 3) {
      html = `<div class="wc-kicker">CARD 04 / 05 // MECHANIZED</div>
              <div class="wc-stat-block"><span>VEHICLE KILLS</span><strong>${s.vehicleKills}</strong></div>
              <div class="wc-stat-block"><span>LONGEST DRIVE</span><strong>${s.longestDriveM} m</strong></div>
              <div class="wc-sub">VIPER SKIFF &amp; BADGER ATV TELEMETRY</div>`;
    } else {
      html = `<div class="wc-kicker">CARD 05 / 05 // EARNED COMMENDATION</div>
              <div class="wc-title-badge">${s.earnedTitle}</div>
              <div class="wc-sub">ROUNDS: ${s.rounds} &bull; KILLS: ${s.totalKills} &bull; ${s.bestWeapon}</div>`;
    }

    this.cardBody.innerHTML = html;
    this.cardDots.innerHTML = [0, 1, 2, 3, 4]
      .map((i) => `<span class="wc-dot${i === idx ? ' active' : ''}"></span>`).join('');
  }

  async generateSharePng() {
    if (!this.currentStats) return null;
    this.currentStats.playerName = (this.nameInput.value || '').trim().slice(0, 16);
    const res = await renderCombinedShareImageBlob(this.currentStats);
    this.lastShareBlob = res;
    return res;
  }
}
