// Web Audio API synthesized sound effects (no external audio assets required)
class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gainVal: number, delay = 0, freqEnd?: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playLinePlace() {
    this.tone(420, 0.075, 'triangle', 0.09, 0, 290);
  }

  playClaim(isPremium: boolean, streakFire: boolean) {
    if (isPremium) {
      this.tone(523.25, 0.16, 'triangle', 0.11, 0);
      this.tone(659.25, 0.18, 'triangle', 0.11, 0.055);
      this.tone(783.99, 0.24, 'sine', 0.13, 0.11);
      this.tone(1046.5, 0.34, 'sine', 0.11, 0.16);
    } else {
      this.tone(440, 0.12, 'triangle', 0.09, 0);
      this.tone(554.37, 0.16, 'sine', 0.09, 0.05);
    }
    if (streakFire) {
      this.tone(880, 0.2, 'sawtooth', 0.04, 0.12, 1174);
    }
  }

  playReject() {
    this.tone(210, 0.14, 'square', 0.06, 0, 145);
    this.tone(175, 0.16, 'square', 0.05, 0.09, 120);
  }

  playPowerUp() {
    this.tone(360, 0.12, 'sine', 0.09, 0, 680);
    this.tone(540, 0.18, 'triangle', 0.08, 0.08, 860);
  }

  playSuddenDeath() {
    this.tone(490, 0.22, 'sawtooth', 0.06, 0, 740);
    this.tone(740, 0.22, 'sawtooth', 0.06, 0.24, 490);
    this.tone(490, 0.28, 'sawtooth', 0.07, 0.48, 880);
  }

  playVictory(won: boolean) {
    if (won) {
      this.tone(523.25, 0.16, 'triangle', 0.1, 0);
      this.tone(659.25, 0.16, 'triangle', 0.1, 0.11);
      this.tone(783.99, 0.18, 'triangle', 0.1, 0.22);
      this.tone(1046.5, 0.42, 'sine', 0.12, 0.34);
    } else {
      this.tone(392, 0.2, 'triangle', 0.08, 0);
      this.tone(349.23, 0.2, 'triangle', 0.08, 0.16);
      this.tone(311.13, 0.35, 'sine', 0.08, 0.32);
    }
  }
}

export const soundEngine = new SoundEngine();
