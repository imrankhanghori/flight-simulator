export const WEATHER_PRESETS = [
  {
    id: "clear",
    label: "CLEAR",
    windSpeedMs: 2.5,
    windDirectionDeg: 240,
    turbulence: 0.0,
    fogDensity: 0.00018,
    cloudCover: 0.08,
    rainIntensity: 0.0,
    storm: false,
  },
  {
    id: "cloudy",
    label: "CLOUDY",
    windSpeedMs: 7.5,
    windDirectionDeg: 265,
    turbulence: 0.25,
    fogDensity: 0.00042,
    cloudCover: 0.65,
    rainIntensity: 0.0,
    storm: false,
  },
  {
    id: "rainy",
    label: "RAINY",
    windSpeedMs: 12.0,
    windDirectionDeg: 290,
    turbulence: 0.55,
    fogDensity: 0.00085,
    cloudCover: 0.88,
    rainIntensity: 0.65,
    storm: false,
  },
  {
    id: "stormy",
    label: "STORMY",
    windSpeedMs: 21.0,
    windDirectionDeg: 315,
    turbulence: 1.0,
    fogDensity: 0.00125,
    cloudCover: 1.0,
    rainIntensity: 1.0,
    storm: true,
  },
];

export class WeatherManager {
  constructor() {
    this.presetIndex = 0;
    this.state = { ...WEATHER_PRESETS[0], temperatureC: 24, liveSource: false };
    this._rainCanvas = null;
    this._rainCtx = null;
    this._drops = [];
    this._lightningTimer = 4.5;
    this._lightningFlash = 0;
    this._thunderPending = false;
  }

  initCanvas(canvas) {
    this._rainCanvas = canvas;
    if (!canvas) return;
    this._rainCtx = canvas.getContext("2d");
    this.resize();
    this._drops = Array.from({ length: 140 }, () => ({
      x: Math.random(),
      y: Math.random(),
      len: 14 + Math.random() * 20,
      speed: 1.2 + Math.random() * 1.4,
    }));
  }

  resize() {
    if (!this._rainCanvas) return;
    this._rainCanvas.width = window.innerWidth;
    this._rainCanvas.height = window.innerHeight;
  }

  applyPreset(index, viewer) {
    this.presetIndex = ((index % WEATHER_PRESETS.length) + WEATHER_PRESETS.length) % WEATHER_PRESETS.length;
    const p = WEATHER_PRESETS[this.presetIndex];
    this.state = { ...p, temperatureC: this.state.temperatureC ?? 24, liveSource: false };
    this._applyToScene(viewer);
    return this.state;
  }

  cyclePreset(viewer) {
    return this.applyPreset(this.presetIndex + 1, viewer);
  }

  async fetchLiveWeather(lat, lon, viewer) {
    try {
      const res = await fetch(`/api/weather?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`);
      if (!res.ok) return null;
      const data = await res.json();
      if (!data.available) return null;
      const found = WEATHER_PRESETS.findIndex((p) => p.id === data.condition);
      if (found >= 0) this.presetIndex = found;
      const base = WEATHER_PRESETS[this.presetIndex];
      this.state = {
        ...base,
        windSpeedMs: data.windSpeedMs ?? base.windSpeedMs,
        windDirectionDeg: data.windDirectionDeg ?? base.windDirectionDeg,
        temperatureC: data.temperatureC ?? 22,
        cloudCover: Math.max(base.cloudCover, (data.cloudCover ?? 0) / 100),
        liveSource: true,
      };
      this._applyToScene(viewer);
      return this.state;
    } catch {
      return null;
    }
  }

  _applyToScene(viewer) {
    if (!viewer) return;
    viewer.scene.fog.enabled = true;
    viewer.scene.fog.density = this.state.fogDensity;
  }

  consumeThunder() {
    if (!this._thunderPending) return false;
    this._thunderPending = false;
    return true;
  }

  update(dt, paused) {
    if (!paused && this.state.storm) {
      this._lightningTimer -= dt;
      if (this._lightningTimer <= 0) {
        this._lightningFlash = 0.72;
        this._thunderPending = true;
        this._lightningTimer = 4 + Math.random() * 7;
      }
    }
    this._lightningFlash = Math.max(0, this._lightningFlash - dt * 2.8);

    if (!this._rainCtx || !this._rainCanvas) return;
    const ctx = this._rainCtx;
    const w = this._rainCanvas.width;
    const h = this._rainCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (this._lightningFlash > 0.01) {
      ctx.fillStyle = `rgba(220, 238, 255, ${this._lightningFlash.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }

    const intensity = this.state.rainIntensity;
    if (intensity <= 0.02) return;

    const activeCount = Math.floor(this._drops.length * intensity);
    ctx.strokeStyle = `rgba(195, 225, 245, ${(0.28 + intensity * 0.28).toFixed(2)})`;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 0; i < activeCount; i++) {
      const d = this._drops[i];
      if (!paused) {
        d.y += d.speed * dt * (1.2 + intensity * 0.8);
        d.x += 0.16 * dt;
        if (d.y > 1.05) {
          d.y = -0.05;
          d.x = Math.random();
        }
        if (d.x > 1.05) d.x = -0.05;
      }
      const x = d.x * w;
      const y = d.y * h;
      ctx.moveTo(x, y);
      ctx.lineTo(x + 4, y + d.len);
    }
    ctx.stroke();
  }
}
