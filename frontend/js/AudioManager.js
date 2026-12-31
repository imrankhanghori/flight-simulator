export class AudioManager {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.volumes = {
      master: 0.48,
      engine: 0.85,
      wind: 0.8,
      sfx: 0.9,
    };
    this._warnCooldown = 0;
  }

  init() {
    if (this.ready) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volumes.master;
    master.connect(ctx.destination);
    this.masterGain = master;

    const engineBus = ctx.createGain();
    engineBus.gain.value = this.volumes.engine;
    engineBus.connect(master);
    this.engineBus = engineBus;

    const windBus = ctx.createGain();
    windBus.gain.value = this.volumes.wind;
    windBus.connect(master);
    this.windBus = windBus;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.volumes.sfx;
    sfxBus.connect(master);
    this.sfxBus = sfxBus;

    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.25) * 1.4));
    }
    this.noiseBuffer = buf;

    const loopNoise = () => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start();
      return s;
    };

    this.turbineOsc = ctx.createOscillator();
    this.turbineOsc.type = "sine";
    this.turbineOsc.frequency.value = 190;
    this.turbineHarm = ctx.createOscillator();
    this.turbineHarm.type = "triangle";
    this.turbineHarm.frequency.value = 380;
    const tf = ctx.createBiquadFilter();
    tf.type = "bandpass";
    tf.frequency.value = 500;
    tf.Q.value = 1.6;
    this.turbineGain = ctx.createGain();
    this.turbineGain.gain.value = 0;
    this.turbineOsc.connect(tf);
    this.turbineHarm.connect(tf);
    tf.connect(this.turbineGain);
    this.turbineGain.connect(engineBus);
    this.turbineOsc.start();
    this.turbineHarm.start();

    const exSrc = loopNoise();
    this.exhaustFilter = ctx.createBiquadFilter();
    this.exhaustFilter.type = "lowpass";
    this.exhaustFilter.frequency.value = 220;
    this.exhaustGain = ctx.createGain();
    this.exhaustGain.gain.value = 0;
    exSrc.connect(this.exhaustFilter);
    this.exhaustFilter.connect(this.exhaustGain);
    this.exhaustGain.connect(engineBus);

    const wSrc = loopNoise();
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 780;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(windBus);

    const abSrc = loopNoise();
    this.abFilter = ctx.createBiquadFilter();
    this.abFilter.type = "lowpass";
    this.abFilter.frequency.value = 420;
    this.abGain = ctx.createGain();
    this.abGain.gain.value = 0;
    abSrc.connect(this.abFilter);
    this.abFilter.connect(this.abGain);
    this.abGain.connect(engineBus);

    const rainSrc = loopNoise();
    this.rainFilter = ctx.createBiquadFilter();
    this.rainFilter.type = "highpass";
    this.rainFilter.frequency.value = 1600;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(this.rainFilter);
    this.rainFilter.connect(this.rainGain);
    this.rainGain.connect(windBus);

    const rollSrc = loopNoise();
    this.rollFilter = ctx.createBiquadFilter();
    this.rollFilter.type = "lowpass";
    this.rollFilter.frequency.value = 140;
    this.rollGain = ctx.createGain();
    this.rollGain.gain.value = 0;
    rollSrc.connect(this.rollFilter);
    this.rollFilter.connect(this.rollGain);
    this.rollGain.connect(sfxBus);

    this.ready = true;
  }

  unlock() {
    if (!this.ready) this.init();
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  setVolume(channel, value) {
    const v = Math.max(0, Math.min(1, Number(value)));
    this.volumes[channel] = v;
    if (!this.ready || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (channel === "master" && !this.muted) this.masterGain.gain.setTargetAtTime(v, now, 0.05);
    if (channel === "engine") this.engineBus.gain.setTargetAtTime(v, now, 0.05);
    if (channel === "wind") this.windBus.gain.setTargetAtTime(v, now, 0.05);
    if (channel === "sfx") this.sfxBus.gain.setTargetAtTime(v, now, 0.05);
  }

  toggleMute() {
    this.unlock();
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volumes.master, this.ctx.currentTime, 0.06);
    }
    return this.muted;
  }

  update(dt, physicsState, systems, weather, cameraMode, paused, crashed) {
    if (!this.ready || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    if (paused || crashed || this.muted) {
      this.turbineGain.gain.setTargetAtTime(0, now, 0.1);
      this.exhaustGain.gain.setTargetAtTime(0, now, 0.1);
      this.windGain.gain.setTargetAtTime(0, now, 0.1);
      this.abGain.gain.setTargetAtTime(0, now, 0.08);
      this.rainGain.gain.setTargetAtTime(0, now, 0.1);
      this.rollGain.gain.setTargetAtTime(0, now, 0.1);
      return;
    }

    const rpm = Math.max(0, Math.min(1.2, systems.rpm));
    const speedNorm = Math.max(0, Math.min(1.3, physicsState.airspeedMs / 480));
    const isCockpit = cameraMode === "COCKPIT";

    const freq = 140 + rpm * 330 + (systems.afterburner ? 90 : 0);
    this.turbineOsc.frequency.setTargetAtTime(freq, now, 0.08);
    this.turbineHarm.frequency.setTargetAtTime(freq * 2.02, now, 0.08);
    this.turbineGain.gain.setTargetAtTime((rpm * 0.13) * (isCockpit ? 0.6 : 1.0), now, 0.08);

    this.exhaustFilter.frequency.setTargetAtTime(140 + rpm * 360 + speedNorm * 140, now, 0.08);
    this.exhaustGain.gain.setTargetAtTime((rpm * 0.28) * (isCockpit ? 0.68 : 1.0), now, 0.08);

    this.windFilter.frequency.setTargetAtTime(420 + speedNorm * 1350, now, 0.1);
    this.windGain.gain.setTargetAtTime(Math.min(0.4, (0.02 + speedNorm * 0.28) * (isCockpit ? 1.3 : 0.85)), now, 0.1);

    this.abFilter.frequency.setTargetAtTime(systems.afterburner ? 680 : 200, now, 0.07);
    this.abGain.gain.setTargetAtTime(systems.afterburner ? 0.52 : 0.0, now, 0.06);

    const rainAmt = weather ? weather.rainIntensity : 0;
    this.rainGain.gain.setTargetAtTime(rainAmt * (isCockpit ? 0.16 : 0.1), now, 0.2);

    const rollVol = physicsState.onGround ? Math.min(0.32, physicsState.groundSpeedMs / 100) : 0;
    this.rollGain.gain.setTargetAtTime(rollVol, now, 0.08);

    this._warnCooldown = Math.max(0, this._warnCooldown - dt);
    if (this._warnCooldown <= 0) {
      if (systems.pullUpWarning) {
        this.playWarningBeep(820, 0.14);
        this._warnCooldown = 0.48;
      } else if (systems.stallWarning) {
        this.playWarningBeep(460, 0.12);
        this._warnCooldown = 0.55;
      }
    }
  }

  playWarningBeep(freq, dur) {
    if (!this.ready || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = "square";
    o.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.connect(g);
    g.connect(this.sfxBus);
    o.start(now);
    o.stop(now + dur + 0.02);
  }

  playGear() {
    if (!this.ready || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(95, now);
    o.frequency.linearRampToValueAtTime(140, now + 0.45);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    o.connect(g);
    g.connect(this.sfxBus);
    o.start(now);
    o.stop(now + 0.52);
  }

  playThunder() {
    this._playFilteredNoise(220, 55, 2.2, 0.42);
  }

  playSonicBoom() {
    this._playFilteredNoise(920, 75, 0.65, 0.78);
  }

  playFlare() {
    this._playFilteredNoise(1400, 520, 0.28, 0.28);
  }

  playGunShot() {
    this._playFilteredNoise(820 + Math.random() * 160, 260, 0.06, 0.16);
  }

  playExplosion() {
    this.unlock();
    if (!this.ready || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const boom = this.ctx.createOscillator();
    boom.type = "sine";
    boom.frequency.setValueAtTime(125, now);
    boom.frequency.exponentialRampToValueAtTime(26, now + 0.7);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.85, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    boom.connect(bg);
    bg.connect(this.sfxBus);
    boom.start(now);
    boom.stop(now + 1.0);
    this._playFilteredNoise(1500, 95, 2.1, 0.92);
  }

  _playFilteredNoise(fStart, fEnd, dur, vol) {
    if (!this.ready || this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(fStart, now);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), now + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxBus);
    src.start(now);
    src.stop(now + dur + 0.05);
  }
}
