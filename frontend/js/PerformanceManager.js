export const GRAPHICS_PRESETS = {
  low: {
    id: "low",
    label: "Low",
    resolutionScale: 0.75,
    maximumScreenSpaceError: 8,
    tileCacheSize: 60,
    shadows: false,
    fxaa: false,
    fogDensity: 0.0005,
    skyAtmosphere: true,
    contrailMax: 16,
    cloudCount: 14,
  },
  medium: {
    id: "medium",
    label: "Medium",
    resolutionScale: 0.9,
    maximumScreenSpaceError: 4,
    tileCacheSize: 120,
    shadows: false,
    fxaa: true,
    fogDensity: 0.00038,
    skyAtmosphere: true,
    contrailMax: 26,
    cloudCount: 24,
  },
  high: {
    id: "high",
    label: "High",
    resolutionScale: 1.0,
    maximumScreenSpaceError: 2.5,
    tileCacheSize: 220,
    shadows: true,
    fxaa: true,
    fogDensity: 0.00028,
    skyAtmosphere: true,
    contrailMax: 38,
    cloudCount: 36,
  },
  ultra: {
    id: "ultra",
    label: "Ultra",
    resolutionScale: 1.0,
    maximumScreenSpaceError: 1.5,
    tileCacheSize: 320,
    shadows: true,
    fxaa: true,
    fogDensity: 0.00022,
    skyAtmosphere: true,
    contrailMax: 52,
    cloudCount: 50,
  },
};

export class PerformanceManager {
  constructor() {
    this.presetId = "high";
    this.adaptiveEnabled = true;
    this.fps = 60;
    this.frameMs = 16.6;
    this.avgFps = 60;
    this._accumTime = 0;
    this._frames = 0;
    this._lowFpsStreak = 0;
    this._sseBoost = 0;
    this.monitorVisible = false;
  }

  get preset() {
    return GRAPHICS_PRESETS[this.presetId] || GRAPHICS_PRESETS.high;
  }

  applyPreset(viewer, presetId, tileset = null) {
    if (!GRAPHICS_PRESETS[presetId]) return;
    this.presetId = presetId;
    this._sseBoost = 0;
    if (!viewer) return;
    const p = this.preset;
    viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, p.resolutionScale);
    viewer.scene.globe.maximumScreenSpaceError = p.maximumScreenSpaceError;
    viewer.scene.globe.tileCacheSize = p.tileCacheSize;
    viewer.scene.fog.enabled = true;
    viewer.scene.fog.density = p.fogDensity;
    viewer.scene.postProcessStages.fxaa.enabled = p.fxaa;
    viewer.shadows = p.shadows;
    viewer.scene.skyAtmosphere.show = p.skyAtmosphere;
    if (tileset) {
      tileset.maximumScreenSpaceError = Math.max(4, p.maximumScreenSpaceError * 2.5);
    }
  }

  sampleFrame(dt, viewer, tileset = null, speedMs = 200) {
    if (dt <= 0) return;
    this._accumTime += dt;
    this._frames += 1;
    this.frameMs = dt * 1000;
    if (this._accumTime < 0.5) return;

    this.fps = Math.round(this._frames / this._accumTime);
    this.avgFps = Math.round(this.avgFps * 0.65 + this.fps * 0.35);
    this._accumTime = 0;
    this._frames = 0;

    if (!this.adaptiveEnabled || !viewer) return;
    const baseSse = this.preset.maximumScreenSpaceError;
    const speedExtra = speedMs > 340 ? 1.5 : speedMs > 240 ? 0.6 : 0;

    if (this.fps < 42) {
      this._lowFpsStreak += 1;
      this._sseBoost = Math.min(6, this._sseBoost + 0.8);
    } else if (this.fps > 56) {
      this._lowFpsStreak = Math.max(0, this._lowFpsStreak - 1);
      this._sseBoost = Math.max(0, this._sseBoost - 0.35);
    }

    const targetSse = baseSse + speedExtra + this._sseBoost;
    viewer.scene.globe.maximumScreenSpaceError = targetSse;
    if (tileset) {
      tileset.maximumScreenSpaceError = Math.max(4, targetSse * 2.5);
    }
  }

  getStats() {
    const mem = performance.memory
      ? Math.round(performance.memory.usedJSHeapSize / (1024 * 1024))
      : null;
    return {
      fps: this.fps,
      avgFps: this.avgFps,
      frameMs: this.frameMs,
      preset: this.preset.label,
      sseBoost: this._sseBoost,
      memMb: mem,
    };
  }
}
