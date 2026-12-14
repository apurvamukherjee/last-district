import type { GameEvent } from '../core/events';
import type { Vec3 } from '../core/math';

/**
 * All sound is synthesised with Web Audio at run time: no recorded assets.
 * Positional sounds pan and fade by distance from the listener.
 */
/** Guns with a deeper, longer report. */
const HEAVY = new Set(['revolver_npc', 'revolver38', 'shotgun', 'shotgun_npc']);

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private noise!: AudioBuffer;
  private rainGain!: GainNode;
  private humGain!: GainNode;
  private listener = { x: 0, y: 0, z: 0, yaw: 0 };
  volume = 0.8;

  /** Browsers only allow audio after a user gesture, so this is called from a click. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Rain bed: two bands of filtered noise.
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.22;
    this.rainGain.connect(this.master);
    for (const [type, f, g] of [['highpass', 2500, 0.5], ['lowpass', 500, 0.7]] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = type;
      filt.frequency.value = f;
      const gain = ctx.createGain();
      gain.gain.value = g;
      src.connect(filt).connect(gain).connect(this.rainGain);
      src.start();
    }
    // Mains hum that comes in with the power.
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.humGain.connect(this.master);
    const hum = ctx.createOscillator();
    hum.frequency.value = 60;
    const hum2 = ctx.createOscillator();
    hum2.frequency.value = 120;
    const hg = ctx.createGain();
    hg.gain.value = 0.4;
    hum.connect(this.humGain);
    hum2.connect(hg).connect(this.humGain);
    hum.start();
    hum2.start();
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  setListener(pos: Vec3, yaw: number): void {
    this.listener = { ...pos, yaw };
  }

  /** Gain and stereo pan for a sound at a world position. */
  private place(at: Vec3 | null, range: number): { gain: number; pan: number } {
    if (!at) return { gain: 1, pan: 0 };
    const dx = at.x - this.listener.x;
    const dz = at.z - this.listener.z;
    const dist = Math.hypot(dx, dz, at.y - this.listener.y);
    const gain = Math.max(0, 1 - dist / range) ** 2;
    // Right vector for yaw: (-cos yaw, sin yaw).
    const pan = dist > 0.01 ? (dx * -Math.cos(this.listener.yaw) + dz * Math.sin(this.listener.yaw)) / dist : 0;
    return { gain, pan: Math.max(-1, Math.min(1, pan)) };
  }

  private out(at: Vec3 | null, range: number): AudioNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const { gain, pan } = this.place(at, range);
    if (gain < 0.01) return null;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.sfx);
    return g;
  }

  private burst(dest: AudioNode, opts: { dur: number; freq: number; type: BiquadFilterType; q?: number; gain: number; attack?: number; sweep?: number }): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = opts.type;
    f.frequency.setValueAtTime(opts.freq, t);
    if (opts.sweep) f.frequency.exponentialRampToValueAtTime(opts.sweep, t + opts.dur);
    f.Q.value = opts.q ?? 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain, t + (opts.attack ?? 0.003));
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random());
    src.stop(t + opts.dur + 0.05);
  }

  private tone(dest: AudioNode, freq: number, endFreq: number, dur: number, gain: number, type: OscillatorType = 'sine'): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  gunshot(at: Vec3 | null, heavy: boolean): void {
    const d = this.out(at, 140);
    if (!d) return;
    this.burst(d, { dur: 0.09, freq: 3200, type: 'bandpass', q: 0.6, gain: 0.9 });
    this.burst(d, { dur: heavy ? 0.5 : 0.35, freq: 1400, sweep: 180, type: 'lowpass', gain: 0.7 });
    this.tone(d, heavy ? 120 : 160, 45, 0.18, 0.8);
  }

  event(e: GameEvent, playerId: string): void {
    if (!this.ctx) return;
    switch (e.type) {
      case 'shot':
        // A shotgun's extra pellets share the one report.
        if (!e.pellet) this.gunshot(e.shooter === playerId ? null : e.from, HEAVY.has(e.weapon));
        break;
      case 'windup': {
        const d = this.out(e.at, 20);
        if (d) {
          this.burst(d, { dur: 0.14, freq: 300, type: 'lowpass', gain: 0.2 });
          setTimeout(() => d && this.burst(d, { dur: 0.22, freq: 500, sweep: 2200, type: 'bandpass', q: 3, gain: 0.3, attack: 0.08 }), 380);
        }
        break;
      }
      case 'blocked': {
        const d = this.out(null, 1);
        if (d) {
          this.burst(d, { dur: 0.12, freq: e.broke ? 500 : 2400, type: 'bandpass', q: 5, gain: 0.5 });
          if (!e.broke) this.tone(d, 1900, 1700, 0.25, 0.08, 'square');
        }
        break;
      }
      case 'dodge': {
        const d = this.out(null, 1);
        if (d) this.burst(d, { dur: 0.18, freq: 400, sweep: 1200, type: 'bandpass', q: 1.2, gain: 0.16, attack: 0.03 });
        break;
      }
      case 'impact': {
        const d = this.out(e.at, 40);
        if (d) this.burst(d, { dur: e.surface === 'flesh' ? 0.12 : 0.06, freq: e.surface === 'flesh' ? 400 : 2600, type: 'bandpass', q: 2, gain: 0.35 });
        break;
      }
      case 'swing': {
        const d = this.out(null, 1);
        if (d) this.burst(d, { dur: 0.22, freq: 600, sweep: 2400, type: 'bandpass', q: 3, gain: 0.25, attack: 0.08 });
        break;
      }
      case 'damage': {
        if (e.target === playerId) {
          const d = this.out(null, 1);
          if (d) this.tone(d, 220, 90, 0.2, 0.25, 'triangle');
        } else {
          // Hit confirmation for the shooter.
          const d = this.out(null, 1);
          if (d) this.tone(d, e.headshot ? 1800 : 1200, e.headshot ? 1500 : 1000, 0.05, 0.12, 'square');
        }
        break;
      }
      case 'dryFire': {
        const d = this.out(null, 1);
        if (d) this.burst(d, { dur: 0.03, freq: 4000, type: 'highpass', gain: 0.3 });
        break;
      }
      case 'reload': {
        const d = this.out(null, 1);
        if (d && e.who === playerId) {
          this.burst(d, { dur: 0.05, freq: 1800, type: 'bandpass', q: 4, gain: 0.3 });
          setTimeout(() => d && this.burst(d, { dur: 0.06, freq: 1200, type: 'bandpass', q: 4, gain: 0.35 }), 900);
        }
        break;
      }
      case 'footstep': {
        const d = this.out(e.at, e.loud ? 30 : 18);
        if (d) this.burst(d, { dur: 0.08, freq: 900 + Math.random() * 400, type: 'bandpass', q: 1.5, gain: e.loud ? 0.18 : 0.1 });
        break;
      }
      case 'pickup':
      case 'checkpoint': {
        const d = this.out(null, 1);
        if (d) {
          this.tone(d, 660, 660, 0.12, 0.12, 'triangle');
          setTimeout(() => this.tone(d, 990, 990, 0.16, 0.1, 'triangle'), 90);
        }
        break;
      }
      case 'heal': {
        const d = this.out(null, 1);
        if (d) this.burst(d, { dur: 0.3, freq: 3000, type: 'highpass', gain: 0.12 });
        break;
      }
      case 'lights': {
        if (e.restored) {
          const d = this.out(null, 1);
          if (d) {
            this.tone(d, 70, 40, 0.6, 0.9, 'square');
            this.burst(d, { dur: 0.4, freq: 300, type: 'lowpass', gain: 0.8 });
          }
          this.humGain.gain.setTargetAtTime(0.025, this.ctx.currentTime + 0.3, 1.5);
        } else this.humGain.gain.value = 0;
        break;
      }
      case 'alert': {
        const d = this.out(null, 1);
        if (d) this.tone(d, 300, 520, 0.18, 0.08, 'sawtooth');
        break;
      }
      case 'jump': {
        const d = this.out(null, 1);
        if (d) this.burst(d, { dur: 0.06, freq: 700, type: 'bandpass', gain: 0.1 });
        break;
      }
      case 'vehicle': {
        const d = this.out(null, 1);
        if (!d) break;
        if (e.kind === 'locked') {
          this.burst(d, { dur: 0.08, freq: 900, type: 'bandpass', q: 3, gain: 0.25 });
          break;
        }
        if (e.entered && e.kind === 'steal') this.burst(d, { dur: 0.35, freq: 4200, type: 'highpass', gain: 0.5, sweep: 0.6 });
        // Door shutting: a dull thump with a little rattle.
        this.burst(d, { dur: 0.12, freq: 160, type: 'lowpass', gain: 0.9 });
        this.burst(d, { dur: 0.05, freq: 1800, type: 'bandpass', q: 2, gain: 0.15 });
        break;
      }
      case 'horn': {
        const d = this.out(e.at, 90);
        if (d) {
          this.tone(d, 392, 392, 0.4, 0.12, 'square');
          this.tone(d, 466, 466, 0.4, 0.1, 'square');
        }
        break;
      }
      case 'crash': {
        const d = this.out(e.at, 110);
        if (!d) break;
        const k = Math.min(1, e.speed / 25);
        this.burst(d, { dur: 0.45, freq: 260, type: 'lowpass', gain: 0.6 + k * 0.9 });
        this.burst(d, { dur: 0.25, freq: 2400, type: 'bandpass', q: 1.5, gain: 0.2 + k * 0.5, sweep: 0.5 });
        break;
      }
      case 'spikes': {
        const d = this.out(e.at, 80);
        if (!d) break;
        this.burst(d, { dur: 0.09, freq: 1300, type: 'bandpass', gain: 0.8 });
        this.burst(d, { dur: 0.9, freq: 3000, type: 'highpass', gain: 0.25, attack: 0.02 });
        break;
      }
      case 'wanted': {
        if (e.level <= 0) break;
        const d = this.out(null, 1);
        if (d) this.tone(d, 220, 196, 0.5, 0.12, 'triangle');
        break;
      }
    }
  }

  private engine: { osc: OscillatorNode; osc2: OscillatorNode; filt: BiquadFilterNode; gain: GainNode } | null = null;
  private siren: { osc: OscillatorNode; gain: GainNode; pan: StereoPannerNode } | null = null;

  /**
   * Continuous car sounds, set every frame: the engine of the car the player drives (pitch from
   * speed through four gears, louder on the throttle) and the nearest police siren.
   */
  cars(drive: { speed: number; throttle: number; health: number } | null, siren: { at: Vec3; t: number } | null): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (drive && !this.engine) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const osc2 = ctx.createOscillator();
      osc2.type = 'square';
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.Q.value = 2;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const g2 = ctx.createGain();
      g2.gain.value = 0.35;
      osc.connect(filt);
      osc2.connect(g2).connect(filt);
      filt.connect(gain).connect(this.sfx);
      osc.start();
      osc2.start();
      this.engine = { osc, osc2, filt, gain };
    }
    if (this.engine) {
      if (drive) {
        const v = Math.abs(drive.speed);
        // Four gears: revs climb inside each band and drop at each change.
        const bands = [0, 7, 15, 25, 60];
        let gear = 0;
        while (gear < 3 && v > bands[gear + 1]!) gear++;
        const t = (v - bands[gear]!) / (bands[gear + 1]! - bands[gear]!);
        const rpm = 34 + t * 46 + drive.throttle * 6;
        this.engine.osc.frequency.setTargetAtTime(rpm, now, 0.05);
        this.engine.osc2.frequency.setTargetAtTime(rpm * 0.5 + (drive.health < 30 ? Math.random() * 6 : 0), now, 0.05);
        this.engine.filt.frequency.setTargetAtTime(260 + drive.throttle * 520 + v * 8, now, 0.08);
        this.engine.gain.gain.setTargetAtTime(0.1 + Math.abs(drive.throttle) * 0.14, now, 0.1);
      } else {
        const e = this.engine;
        e.gain.gain.setTargetAtTime(0, now, 0.08);
        e.osc.stop(now + 0.5);
        e.osc2.stop(now + 0.5);
        this.engine = null;
      }
    }
    if (siren && !this.siren) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      osc.connect(gain).connect(pan).connect(this.sfx);
      osc.start();
      this.siren = { osc, gain, pan };
    }
    if (this.siren) {
      if (siren) {
        // A wail that rises and falls every four seconds.
        const w = 0.5 - 0.5 * Math.cos((siren.t / 4) * Math.PI * 2);
        this.siren.osc.frequency.setTargetAtTime(640 + w * 700, now, 0.03);
        const { gain, pan } = this.place(siren.at, 220);
        this.siren.gain.gain.setTargetAtTime(gain * 0.16, now, 0.1);
        this.siren.pan.pan.setTargetAtTime(pan, now, 0.1);
      } else {
        const sNode = this.siren;
        sNode.gain.gain.setTargetAtTime(0, now, 0.1);
        sNode.osc.stop(now + 0.6);
        this.siren = null;
      }
    }
  }

  ui(): void {
    const d = this.out(null, 1);
    if (d) this.tone(d, 880, 700, 0.05, 0.06, 'triangle');
  }
}
