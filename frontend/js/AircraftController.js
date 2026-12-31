import { PerformanceManager } from "./PerformanceManager.js";
import { SaveManager } from "./SaveManager.js";
import { AircraftSystems } from "./AircraftSystems.js";
import { FlightPhysics } from "./FlightPhysics.js";
import { InputManager } from "./InputManager.js";
import { WeatherManager } from "./WeatherManager.js";
import { TerrainManager } from "./TerrainManager.js";
import { CollisionManager } from "./CollisionManager.js";
import { CameraManager } from "./CameraManager.js";
import { AudioManager } from "./AudioManager.js";
import { WorldManager } from "./WorldManager.js";
import { MissionManager } from "./MissionManager.js";
import { HUDManager } from "./HUDManager.js";

export class AircraftController {
  constructor() {
    this.perf = new PerformanceManager();
    this.save = new SaveManager();
    this.systems = new AircraftSystems();
    this.physics = new FlightPhysics();
    this.weather = new WeatherManager();
    this.terrain = new TerrainManager();
    this.collision = new CollisionManager();
    this.camera = new CameraManager();
    this.audio = new AudioManager();
    this.world = new WorldManager();
    this.mission = new MissionManager();
    this.hud = new HUDManager();

    const savedSettings = this.save.loadSettings();
    this.input = new InputManager((action, value) => this.handleAction(action, value), savedSettings.bindings);
    if (savedSettings.sensitivity) this.input.sensitivity = savedSettings.sensitivity;

    this.viewer = null;
    this.config = null;
    this.activeLocation = null;
    this.activeAircraft = null;
    this.paused = false;
    this.wasSupersonic = false;
    this._lastTs = performance.now();
    this._searchTimer = null;
    this._lastSearchResults = [];
  }

  async init() {
    this.hud.initCompass();
    this.weather.initCanvas(document.getElementById("rainCanvas"));
    window.addEventListener("resize", () => this.weather.resize());

    try {
      const res = await fetch("/api/config");
      this.config = await res.json();
    } catch {
      this.hud.setBadge("Backend Offline", "fallback");
      return;
    }

    Cesium.Ion.defaultAccessToken = "";
    this.viewer = new Cesium.Viewer("cesiumContainer", {
      animation: false,
      timeline: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      baseLayerPicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      baseLayer: false,
      shouldAnimate: true,
      shadows: false,
    });

    const mapInfo = await this.terrain.init(this.viewer, this.config);
    this.hud.setBadge(mapInfo.badge, "live");
    if (this.hud.el.mapLayerBtn) this.hud.el.mapLayerBtn.textContent = `MAP: ${mapInfo.label}`;

    const settings = this.save.loadSettings();
    this.perf.applyPreset(this.viewer, settings.graphicsPreset || "high", this.terrain.googleTileset);
    this.perf.monitorVisible = Boolean(settings.showFps);

    this.world.initEffects(this.viewer);
    this.camera.attachControls(document.getElementById("cesiumContainer"));

    const aircraftList = this.config.aircraft || [];
    this.activeAircraft = aircraftList[0] || null;
    if (this.activeAircraft) {
      this.physics.setAircraft(this.activeAircraft);
      this.systems.configureAircraft(this.activeAircraft);
    }
    await this.world.loadAircraftModel(this.viewer, this.activeAircraft);

    this.spawnLocation(this.config.defaultLocation, true);
    this._bindUI();
    this.input.initTouch(
      document.getElementById("joystickZone"),
      document.getElementById("joystickKnob"),
      document.getElementById("touchThrUp"),
      document.getElementById("touchThrDown"),
      document.getElementById("touchAbBtn"),
      document.getElementById("touchGearBtn"),
      document.getElementById("touchFlrBtn"),
      document.getElementById("touchGunBtn")
    );

    const history = await this.save.loadHistory();
    this.hud.renderHistory(history);

    this.viewer.scene.preUpdate.addEventListener(() => this._tick());
  }

  spawnLocation(loc, airborne = true) {
    this.activeLocation = loc;
    this.collision.reset(this.viewer);
    this.hud.hideCrash();
    this.world.clearTrails();
    this.terrain.setFallbackGroundAlt(loc.groundAlt || 0);
    this.physics.spawnAt(loc, this.systems, airborne && !loc.isAirport);
    this.camera.snapTo(this.physics.state);
    this.world.applySkyMode(this.world.skyModeIndex, this.viewer, this.physics.state);
    this.world.populateClouds(loc.lat, loc.lon, loc.groundAlt || 0, this.perf.preset.cloudCount, this.weather.state);
    if (this.hud.el.placeSearch) this.hud.el.placeSearch.value = loc.name;
    this.mission.clear(this.viewer);
  }

  handleAction(action) {
    if (action === "unlockAudio") this.audio.unlock();
    else if (action === "camera") {
      const m = this.camera.cycleMode();
      if (this.hud.el.cameraBtn) this.hud.el.cameraBtn.textContent = `CAM: ${m}`;
    } else if (action === "map") {
      const info = this.terrain.cycleLayer(this.viewer);
      this.hud.setBadge(info.badge, "live");
      if (this.hud.el.mapLayerBtn) this.hud.el.mapLayerBtn.textContent = `MAP: ${info.label}`;
    } else if (action === "sky") {
      const m = this.world.cycleSkyMode(this.viewer, this.physics.state);
      if (this.hud.el.skyBtn) this.hud.el.skyBtn.textContent = `SKY: ${m.label}`;
    } else if (action === "weather") {
      const w = this.weather.cyclePreset(this.viewer);
      if (this.hud.el.weatherBtn) this.hud.el.weatherBtn.textContent = `WX: ${w.label}`;
      this.world.populateClouds(this.physics.state.latDeg, this.physics.state.lonDeg, this.physics.state.groundAltM, this.perf.preset.cloudCount, w);
    } else if (action === "sound") {
      const muted = this.audio.toggleMute();
      if (this.hud.el.soundBtn) this.hud.el.soundBtn.textContent = muted ? "SFX: OFF" : "SFX: ON";
    } else if (action === "gear") {
      this.systems.toggleGear();
    } else if (action === "flaps") {
      this.systems.cycleFlaps();
    } else if (action === "airbrake") {
      this.systems.toggleAirbrake();
    } else if (action === "engine") {
      this.systems.toggleEngine();
    } else if (action === "assist") {
      this.systems.toggleFlightAssist();
    } else if (action === "flare") {
      this.world.deployFlares(this.physics.state, this.audio);
    } else if (action === "pause") {
      this.paused = !this.paused;
      if (this.hud.el.pauseBtn) this.hud.el.pauseBtn.textContent = this.paused ? "RESUME" : "PAUSE";
      this._lastTs = performance.now();
    } else if (action === "reset") {
      if (this.activeLocation) this.spawnLocation(this.activeLocation, !this.activeLocation.isAirport);
    } else if (action === "escapeSearch") {
      this.hud.el.placeSearch?.blur();
      this.hud.el.searchResults?.classList.add("hidden");
    }
  }

  _tick() {
    const now = performance.now();
    const dt = Math.min((now - this._lastTs) / 1000, 0.05);
    this._lastTs = now;

    this.perf.sampleFrame(dt, this.viewer, this.terrain.googleTileset, this.physics.state.airspeedMs);

    const sampledInput = this.input.sample(dt);
    this.systems.wheelBrakes = sampledInput.brakes || (this.physics.state.onGround && this.systems.throttle < 0.05 && this.physics.state.airspeedMs < 15);

    if (!this.paused && !this.collision.crashed) {
      this.physics.step(
        dt,
        sampledInput,
        this.systems,
        this.weather.state,
        (carto) => this.terrain.sampleGroundHeight(this.viewer, carto)
      );
      this.systems.update(dt, this.physics.state, this.weather.state);

      const trig = this.systems.consumeSoundTrigger();
      if (trig === "gear_down" || trig === "gear_up") this.audio.playGear();

      const supersonic = this.physics.state.mach >= 1.0;
      if (supersonic && !this.wasSupersonic) {
        this.audio.playSonicBoom();
        this.hud.showMachBanner();
      }
      this.wasSupersonic = supersonic;

      this.collision.check(
        this.viewer,
        this.physics,
        this.systems,
        (info) => {
          this.audio.playExplosion();
          this.hud.showCrash(info);
          this._recordFlight();
        },
        () => this._recordFlight()
      );

      this.mission.update(dt, this.physics.state);
    }

    this.weather.update(dt, this.paused);
    if (this.weather.consumeThunder()) this.audio.playThunder();

    this.world.update(
      dt,
      this.physics.state,
      this.systems,
      this.camera.mode,
      this.collision.crashed,
      sampledInput.gun,
      this.perf.preset.contrailMax,
      this.audio
    );
    this.camera.update(dt, this.viewer, this.physics.state, this.systems, this.collision, this.weather.state);
    this.hud.update(this.physics.state, this.systems, this.camera.mode, this.collision, this.mission, this.perf);
    this.audio.update(dt, this.physics.state, this.systems, this.weather.state, this.camera.mode, this.paused, this.collision.crashed);
  }

  async _recordFlight() {
    const p = this.physics.state;
    const records = await this.save.recordFlight({
      location: this.activeLocation?.name || "Unknown",
      aircraft: this.activeAircraft?.name || "Fighter Jet",
      durationSec: Math.round(p.flightDurationSec),
      distanceNm: Number(p.distanceNm.toFixed(2)),
      maxSpeedKts: Math.round(p.maxSpeedKts),
      maxAltM: Math.round(p.maxAltM),
      maxG: Number(p.maxG.toFixed(1)),
      landings: this.collision.landings,
      crashes: this.collision.crashes,
      score: this.mission.score,
      mode: this.mission.mode,
    });
    this.hud.renderHistory(records);
  }

  _bindUI() {
    const e = this.hud.el;
    e.mapLayerBtn?.addEventListener("click", () => this.handleAction("map"));
    e.skyBtn?.addEventListener("click", () => this.handleAction("sky"));
    e.weatherBtn?.addEventListener("click", () => this.handleAction("weather"));
    e.soundBtn?.addEventListener("click", () => this.handleAction("sound"));
    e.cameraBtn?.addEventListener("click", () => this.handleAction("camera"));
    e.resetBtn?.addEventListener("click", () => this.handleAction("reset"));
    e.respawnBtn?.addEventListener("click", () => this.handleAction("reset"));
    e.pauseBtn?.addEventListener("click", () => this.handleAction("pause"));
    e.menuBtn?.addEventListener("click", () => e.panelDrawer?.classList.toggle("hidden"));
    e.closeDrawerBtn?.addEventListener("click", () => e.panelDrawer?.classList.add("hidden"));

    document.getElementById("graphicsSelect")?.addEventListener("change", (ev) => {
      this.perf.applyPreset(this.viewer, ev.target.value, this.terrain.googleTileset);
      this.save.saveSettings({ ...this.save.loadSettings(), graphicsPreset: ev.target.value });
      this.world.populateClouds(this.physics.state.latDeg, this.physics.state.lonDeg, this.physics.state.groundAltM, this.perf.preset.cloudCount, this.weather.state);
    });

    document.getElementById("fpsToggle")?.addEventListener("change", (ev) => {
      this.perf.monitorVisible = ev.target.checked;
      this.save.saveSettings({ ...this.save.loadSettings(), showFps: ev.target.checked });
    });

    document.getElementById("sensSlider")?.addEventListener("input", (ev) => {
      this.input.sensitivity = Number(ev.target.value);
      this.save.saveSettings({ ...this.save.loadSettings(), sensitivity: this.input.sensitivity });
    });

    ["master", "engine", "wind", "sfx"].forEach((ch) => {
      document.getElementById(`vol_${ch}`)?.addEventListener("input", (ev) => {
        this.audio.setVolume(ch, ev.target.value);
      });
    });

    document.getElementById("liveWxBtn")?.addEventListener("click", async () => {
      const res = await this.weather.fetchLiveWeather(this.physics.state.latDeg, this.physics.state.lonDeg, this.viewer);
      if (res && e.weatherBtn) e.weatherBtn.textContent = `WX: ${res.label}`;
    });

    const acSelect = document.getElementById("aircraftSelect");
    if (acSelect && this.config.aircraft) {
      acSelect.innerHTML = this.config.aircraft.map((a) => `<option value="${a.id}">${a.name}</option>`).join("");
      acSelect.addEventListener("change", async (ev) => {
        const ac = this.config.aircraft.find((x) => x.id === ev.target.value);
        if (!ac) return;
        this.activeAircraft = ac;
        this.physics.setAircraft(ac);
        this.systems.configureAircraft(ac);
        await this.world.loadAircraftModel(this.viewer, ac);
      });
    }

    document.getElementById("missionSelect")?.addEventListener("change", (ev) => {
      this.mission.startMode(this.viewer, ev.target.value, this.activeLocation || this.config.defaultLocation);
    });

    document.getElementById("saveStateBtn")?.addEventListener("click", async () => {
      const p = this.physics.state;
      await this.save.saveFlightState({
        location: this.activeLocation,
        lat: p.latDeg,
        lon: p.lonDeg,
        alt: p.altM,
        heading: p.headingDeg,
        throttle: this.systems.throttle,
        fuelKg: this.systems.fuelKg,
      });
    });

    document.getElementById("loadStateBtn")?.addEventListener("click", async () => {
      const st = await this.save.loadFlightState();
      if (!st) return;
      this.spawnLocation({ ...(st.location || this.config.defaultLocation), lat: st.lat, lon: st.lon, alt: st.alt, heading: st.heading }, true);
      this.systems.throttle = st.throttle ?? 0.65;
      if (typeof st.fuelKg === "number") this.systems.fuelKg = st.fuelKg;
    });

    document.getElementById("clearHistoryBtn")?.addEventListener("click", async () => {
      await this.save.clearHistory();
      this.hud.renderHistory([]);
    });

    document.getElementById("tutorialBtn")?.addEventListener("click", () => {
      e.tutorialBox?.classList.toggle("hidden");
    });

    const showPresets = () => {
      const items = this.config.locations || [];
      this._renderSearch(items, "AIRPORTS & PRESET AIRSPACES");
    };
    e.placeSearch?.addEventListener("focus", () => {
      e.placeSearch.select();
      showPresets();
    });
    e.placeSearch?.addEventListener("input", () => {
      clearTimeout(this._searchTimer);
      const q = e.placeSearch.value.trim();
      if (q.length < 2) return showPresets();
      this._searchTimer = setTimeout(() => this._runSearch(q, false), 280);
    });
    e.placeSearch?.addEventListener("keydown", (ev) => {
      if (ev.code === "Enter") {
        ev.preventDefault();
        clearTimeout(this._searchTimer);
        this._runSearch(e.placeSearch.value, true);
      }
    });
    document.addEventListener("click", (ev) => {
      if (!ev.target.closest(".search-wrap")) e.searchResults?.classList.add("hidden");
    });
  }

  async _runSearch(query, jumpFirst) {
    const e = this.hud.el;
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    if (e.searchResults) {
      e.searchResults.innerHTML = `<div class="search-status">Searching...</div>`;
      e.searchResults.classList.remove("hidden");
    }
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      const localMatches = (this.config.locations || []).filter((l) => l.name.toLowerCase().includes(trimmed.toLowerCase()));
      const merged = [...localMatches];
      for (const r of data.results || []) {
        if (!merged.some((m) => m.name.toLowerCase() === r.name.toLowerCase())) merged.push(r);
      }
      this._lastSearchResults = merged;
      if (merged.length === 0) {
        if (e.searchResults) e.searchResults.innerHTML = `<div class="search-status">No places found.</div>`;
        return;
      }
      if (jumpFirst) {
        this._jumpPlace(merged[0]);
        return;
      }
      this._renderSearch(merged, null);
    } catch {
      if (e.searchResults) e.searchResults.innerHTML = `<div class="search-status">Search unavailable.</div>`;
    }
  }

  _renderSearch(items, label) {
    const box = this.hud.el.searchResults;
    if (!box) return;
    box.innerHTML = "";
    if (label) {
      const hdr = document.createElement("div");
      hdr.className = "search-status";
      hdr.textContent = label;
      box.appendChild(hdr);
    }
    for (const place of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-item";
      const t = document.createElement("strong");
      t.textContent = place.name;
      btn.appendChild(t);
      const subText = place.airport || place.displayName;
      if (subText) {
        const s = document.createElement("span");
        s.textContent = subText;
        btn.appendChild(s);
      }
      btn.addEventListener("click", () => this._jumpPlace(place));
      box.appendChild(btn);
    }
    box.classList.remove("hidden");
  }

  _jumpPlace(place) {
    this.spawnLocation(place, !place.isAirport);
    this.hud.el.searchResults?.classList.add("hidden");
    this.hud.el.placeSearch?.blur();
  }
}

const controller = new AircraftController();
controller.init();
