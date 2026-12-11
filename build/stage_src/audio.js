// Small synthesized sound effects, unlocked by the player's Play gesture.
export class GameAudio {
  constructor(settings) {
    this.settings = settings;
    this.context = null;
    this.master = null;
  }

  enable() {
    if (!this.context) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.context = new AudioCtx();
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') this.context.resume();
    this.updateVolume();
  }

  updateVolume() {
    if (!this.master || !this.context) return;
    const muted = this.settings.values.muteOnHidden && document.hidden;
    const level = this.settings.values.volMaster * this.settings.values.volEffects / 10000;
    this.master.gain.setTargetAtTime(muted ? 0 : level * 0.55, this.context.currentTime, 0.03);
  }

  play(kind, id = 0) {
    if (!this.context || this.context.state !== 'running' || !this.master) return;
    const now = this.context.currentTime;
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    const duration = kind === 'explosion' ? 0.48 : kind === 'hitmarker' ? 0.08 : kind === 'shot' ? 0.16 : 0.24;
    const isEnergy = kind === 'shot' && id >= 7;
    osc.type = (isEnergy || kind === 'hitmarker') ? 'sawtooth' : kind === 'explosion' ? 'triangle' : 'square';
    const base = kind === 'hitmarker' ? 950 : kind === 'explosion' ? 105 : kind === 'grenade' ? 380 : kind === 'reload' ? 620 : isEnergy ? 420 + id * 36 : 180 + (id % 6) * 24;
    osc.frequency.setValueAtTime(base * (kind === 'explosion' ? 1.8 : 1), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(42, base * 0.45), now + duration);
    gain.gain.setValueAtTime(kind === 'explosion' ? 0.34 : kind === 'hitmarker' ? 0.45 : 0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration);
  }
}
