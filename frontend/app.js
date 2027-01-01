/* SkyStrike — Fighter Jet Simulator (CesiumJS + Google Photorealistic 3D Tiles) */

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const MS_TO_KTS = 1.943844;

const ui = {
  mapModeBadge: document.getElementById("mapModeBadge"),
  apiKeyBanner: document.getElementById("apiKeyBanner"),
  placeSearch: document.getElementById("placeSearch"),
  searchResults: document.getElementById("searchResults"),
  mapLayerBtn: document.getElementById("mapLayerBtn"),
  soundBtn: document.getElementById("soundBtn"),
  cameraBtn: document.getElementById("cameraBtn"),
  resetBtn: document.getElementById("resetBtn"),
  pauseBtn: document.getElementById("pauseBtn"),
  speedVal: document.getElementById("speedVal"),
  machVal: document.getElementById("machVal"),
  throttleVal: document.getElementById("throttleVal"),
  throttleFill: document.getElementById("throttleFill"),
  altVal: document.getElementById("altVal"),
  hdgVal: document.getElementById("hdgVal"),
  vsVal: document.getElementById("vsVal"),
  pitchVal: document.getElementById("pitchVal"),
  rollVal: document.getElementById("rollVal"),
  horizonLine: document.getElementById("horizonLine"),
  afterburnerTag: document.getElementById("afterburnerTag"),
  pullUpTag: document.getElementById("pullUpTag"),
  crashOverlay: document.getElementById("crashOverlay"),
  crashStats: document.getElementById("crashStats"),
  respawnBtn: document.getElementById("respawnBtn"),
  compassTrack: document.getElementById("compassTrack"),
  compassHeading: document.getElementById("compassHeading"),
  compassCardinal: document.getElementById("compassCardinal"),
};

const COMPASS_PX_PER_DEG = 3.2;
const COMPASS_LABELS = {
  0: "N",
  45: "NE",
  90: "E",
  135: "SE",
  180: "S",
  225: "SW",
  270: "W",
  315: "NW",
};
const CARDINAL_NAMES = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function initCompassTape() {
  if (!ui.compassTrack) return;
  const frag = document.createDocumentFragment();
  // Cover -360..720 degrees for seamless wrapping across 360°/0°
  for (let d = -360; d <= 720; d += 5) {
    const norm = ((d % 360) + 360) % 360;
    const isCardinal = Object.prototype.hasOwnProperty.call(COMPASS_LABELS, norm);
    const isMajor = norm % 15 === 0;

    const tick = document.createElement("div");
    tick.className = "compass-tick";
    if (isCardinal) tick.classList.add("cardinal");
    else if (isMajor) tick.classList.add("major");
    tick.style.left = `${(d + 360) * COMPASS_PX_PER_DEG}px`;

    const line = document.createElement("div");
    line.className = "compass-tick-line";
    tick.appendChild(line);

    if (isCardinal || isMajor) {
      const label = document.createElement("span");
      label.className = "compass-tick-label";
      label.textContent = isCardinal ? COMPASS_LABELS[norm] : String(norm).padStart(3, "0");
      tick.appendChild(label);
    }

    frag.appendChild(tick);
  }
  ui.compassTrack.appendChild(frag);
}

function getCardinalString(deg) {
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return CARDINAL_NAMES[idx];
}

const CAMERA_MODES = ["CHASE", "WIDE", "COCKPIT"];

/* Real-time procedural Web Audio sound engine (engine + wind + afterburner + crash) */
const soundEngine = {
  ctx: null,
  ready: false,
  muted: false,
  masterGain: null,
  noiseBuffer: null,
  turbineOsc: null,
  turbineHarm: null,
  turbineGain: null,
  exhaustFilter: null,
  exhaustGain: null,
  windFilter: null,
  windGain: null,
  abFilter: null,
  abGain: null,

  init() {
    if (this.ready) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.42;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Create looping 2-second noise buffer (slightly warm pink-ish tilt)
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 2;
    const buf = ctx.createBuffer(1, length, sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.25) * 1.4));
    }
    this.noiseBuffer = buf;

    const makeLoopNoise = () => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.start();
      return src;
    };

    // 1. Subtle deep compressor hum (pure soft sine — no harsh buzzy triangle whine!)
    const turbineOsc = ctx.createOscillator();
    turbineOsc.type = "sine";
    turbineOsc.frequency.value = 96;
    const turbineHarm = ctx.createOscillator();
    turbineHarm.type = "sine";
    turbineHarm.frequency.value = 192;
    const turbineFilter = ctx.createBiquadFilter();
    turbineFilter.type = "lowpass";
    turbineFilter.frequency.value = 300;
    turbineFilter.Q.value = 0.6;
    const turbineGain = ctx.createGain();
    turbineGain.gain.value = 0.0;
    turbineOsc.connect(turbineFilter);
    turbineHarm.connect(turbineFilter);
    turbineFilter.connect(turbineGain);
    turbineGain.connect(master);
    turbineOsc.start();
    turbineHarm.start();

    // 2. Smooth deep jet exhaust rumble (warm low-end whoosh)
    const exhaustSrc = makeLoopNoise();
    const exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = "lowpass";
    exhaustFilter.frequency.value = 140;
    exhaustFilter.Q.value = 0.65;
    const exhaustGain = ctx.createGain();
    exhaustGain.gain.value = 0.0;
    exhaustSrc.connect(exhaustFilter);
    exhaustFilter.connect(exhaustGain);
    exhaustGain.connect(master);

    // 3. Silky air-stream wind (no harsh hiss)
    const windSrc = makeLoopNoise();
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.45;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);

    // 4. Afterburner deep thunderous roar
    const abSrc = makeLoopNoise();
    const abFilter = ctx.createBiquadFilter();
    abFilter.type = "lowpass";
    abFilter.frequency.value = 320;
    abFilter.Q.value = 0.9;
    const abGain = ctx.createGain();
    abGain.gain.value = 0.0;
    abSrc.connect(abFilter);
    abFilter.connect(abGain);
    abGain.connect(master);

    this.turbineOsc = turbineOsc;
    this.turbineHarm = turbineHarm;
    this.turbineGain = turbineGain;
    this.exhaustFilter = exhaustFilter;
    this.exhaustGain = exhaustGain;
    this.windFilter = windFilter;
    this.windGain = windGain;
    this.abFilter = abFilter;
    this.abGain = abGain;
    this.ready = true;
  },

  unlock() {
    if (!this.ready) this.init();
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => { });
    }
  },

  toggleMute() {
    this.unlock();
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.06);
    }
    if (ui.soundBtn) {
      ui.soundBtn.textContent = this.muted ? "SFX: OFF" : "SFX: ON";
    }
  },

  update() {
    if (!this.ready || !this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;

    if (state.paused || state.crashed || this.muted) {
      this.turbineGain.gain.setTargetAtTime(0, now, 0.12);
      this.exhaustGain.gain.setTargetAtTime(0, now, 0.12);
      this.windGain.gain.setTargetAtTime(0, now, 0.12);
      this.abGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const thr = Cesium.Math.clamp(state.throttle, 0.15, 1.0);
    const speedNorm = Cesium.Math.clamp(state.speedMs / 500, 0, 1.2);
    const isCockpit = CAMERA_MODES[state.cameraModeIndex] === "COCKPIT";

    // Subtle velvety jet engine hum (no ear-fatiguing pitch whine)
    const baseFreq = 86 + thr * 64 + (state.afterburner ? 28 : 0);
    this.turbineOsc.frequency.setTargetAtTime(baseFreq, now, 0.14);
    this.turbineHarm.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.14);
    this.turbineGain.gain.setTargetAtTime((0.02 + thr * 0.038) * (isCockpit ? 0.55 : 1.0), now, 0.14);

    // Deep smooth jet exhaust rumble (chest-feel low whoosh)
    this.exhaustFilter.frequency.setTargetAtTime(98 + thr * 115 + speedNorm * 65, now, 0.12);
    this.exhaustGain.gain.setTargetAtTime((0.18 + thr * 0.28) * (isCockpit ? 0.78 : 1.0), now, 0.12);

    // Smooth silky wind airflow (gentle broad breeze)
    this.windFilter.frequency.setTargetAtTime(280 + speedNorm * 420, now, 0.14);
    this.windGain.gain.setTargetAtTime(
      Math.min(0.28, (0.03 + speedNorm * 0.18) * (isCockpit ? 1.25 : 0.85)),
      now,
      0.14
    );

    // Afterburner deep roar
    const abTarget = state.afterburner ? 0.62 : 0.0;
    this.abFilter.frequency.setTargetAtTime(state.afterburner ? 420 : 160, now, 0.08);
    this.abGain.gain.setTargetAtTime(abTarget, now, 0.07);
  },

  playExplosion() {
    this.unlock();
    if (!this.ready || this.muted || !this.ctx || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Low sub-bass thump
    const boom = ctx.createOscillator();
    boom.type = "sine";
    boom.frequency.setValueAtTime(120, now);
    boom.frequency.exponentialRampToValueAtTime(28, now + 0.65);
    const boomGain = ctx.createGain();
    boomGain.gain.setValueAtTime(0.8, now);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    boom.connect(boomGain);
    boomGain.connect(this.masterGain);
    boom.start(now);
    boom.stop(now + 0.95);

    // Filtered noise blast
    const blast = ctx.createBufferSource();
    blast.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(110, now + 1.8);
    const blastGain = ctx.createGain();
    blastGain.gain.setValueAtTime(0.95, now);
    blastGain.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
    blast.connect(filter);
    filter.connect(blastGain);
    blastGain.connect(this.masterGain);
    blast.start(now);
    blast.stop(now + 2.2);
  },
};

window.addEventListener("pointerdown", () => soundEngine.unlock(), { once: false });
const FREE_LAYERS = [
  {
    id: "esri-sat",
    label: "SATELLITE",
    badge: "Esri Satellite (Free)",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    credit: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics",
    maxLevel: 17,
  },
  {
    id: "eox-sat",
    label: "SENTINEL-2",
    badge: "Sentinel-2 Cloudless (Free)",
    url: "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg",
    credit: "Sentinel-2 cloudless by EOX IT Services GmbH",
    maxLevel: 15,
  },
  {
    id: "osm",
    label: "STREET",
    badge: "OpenStreetMap (Free)",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    credit: "© OpenStreetMap contributors",
    maxLevel: 19,
  },
];

let activeLayerIndex = 0;
let activeImageryLayer = null;
let googleTileset = null;

const keys = new Set();
function isTypingInInput() {
  const el = document.activeElement;
  return el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

window.addEventListener("keydown", (e) => {
  if (isTypingInInput()) {
    if (e.code === "Escape") {
      ui.placeSearch.blur();
      hideSearchResults();
    }
    return;
  }

  const code = e.code;
  if (
    ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)
  ) {
    e.preventDefault();
  }
  keys.add(code);

  if (e.repeat) return;
  soundEngine.unlock();
  if (code === "KeyM") cycleMapLayer();
  if (code === "KeyJ") toggleBots();
  if (code === "KeyU") soundEngine.toggleMute();
  if (code === "KeyC") cycleCamera();
  if (code === "KeyR") resetFlight();
  if (code === "KeyP") togglePause();
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

let viewer = null;
let config = null;
let activeLocation = null;
let jetModel = null;
let modelYawFix = Cesium.Matrix4.IDENTITY;
let afterburnerPrims = [];
let jetParts = [];
let customModelEntity = null;

// Spring-damped camera state so the PLANE visibly banks, pitches & moves instead of the world!
const camState = {
  headingDeg: 190,
  pitchDeg: 0,
  rollDeg: 0,
  dist: 31,
  height: 7.4,
  initialized: false,
};

const state = {
  position: null, // Cesium.Cartesian3
  headingDeg: 165, // compass heading (0 = N, 90 = E)
  pitchDeg: 0,
  rollDeg: 0,
  throttle: 0.65,
  speedMs: 215, // ~418 knots
  verticalSpeedMs: 0,
  afterburner: false,
  paused: false,
  crashed: false,
  crashTime: 0,
  crashPos: null,
  groundAlt: 0,
  cameraModeIndex: 0,
  lastTimestamp: performance.now(),
};

let explosionEntity = null;
let smokeEntity = null;

function setBadge(text, modeClass) {
  ui.mapModeBadge.textContent = text;
  ui.mapModeBadge.className = `badge ${modeClass}`;
}

function getCesiumHeadingRad(compassDeg) {
  // Cesium HPR heading: 0 = East, +PI/2 = South, -PI/2 = North
  return (compassDeg - 90) * DEG2RAD;
}

function clearCrashEffects() {
  if (explosionEntity && viewer) {
    viewer.entities.remove(explosionEntity);
    explosionEntity = null;
  }
  if (smokeEntity && viewer) {
    viewer.entities.remove(smokeEntity);
    smokeEntity = null;
  }
  if (ui.crashOverlay) ui.crashOverlay.classList.add("hidden");
  if (ui.pullUpTag) ui.pullUpTag.classList.add("hidden");
}

function getStaggeredSpawnLocation(loc, slotOverride) {
  const slot = typeof slotOverride === "number"
    ? slotOverride
    : (typeof mp !== "undefined" ? mp.spawnSlot : 0);
  if (!slot && slot !== 0) return loc;
  const ring = Math.floor((slot + 1) / 2);
  const side = slot === 0 ? 0 : (slot % 2 === 1 ? 1 : -1);
  // Formation spacing: ~70m laterally per slot, slight fore/aft stagger, +12m altitude step
  const lateralM = side * ring * 70;
  const forwardM = -ring * 24;
  const altOffsetM = ring * 12;
  const hdgRad = (loc.heading ?? 0) * DEG2RAD;
  const dEast = Math.cos(hdgRad) * lateralM + Math.sin(hdgRad) * forwardM;
  const dNorth = -Math.sin(hdgRad) * lateralM + Math.cos(hdgRad) * forwardM;
  const cosLat = Math.max(0.2, Math.cos(loc.lat * DEG2RAD));
  return {
    ...loc,
    lon: loc.lon + dEast / (111000 * cosLat),
    lat: loc.lat + dNorth / 111000,
    alt: (loc.alt ?? 380) + altOffsetM,
  };
}

function setAircraftFromLocation(loc, applySlotOffset = true) {
  clearCrashEffects();
  activeLocation = loc;
  const spawnLoc = applySlotOffset ? getStaggeredSpawnLocation(loc) : loc;
  state.position = Cesium.Cartesian3.fromDegrees(spawnLoc.lon, spawnLoc.lat, spawnLoc.alt);
  state.headingDeg = spawnLoc.heading ?? 0;
  state.pitchDeg = 0;
  state.rollDeg = 0;
  state.throttle = 0.65;
  state.speedMs = 215;
  state.verticalSpeedMs = 0;
  state.afterburner = false;
  state.crashed = false;
  state.onGround = false;
  state.crashTime = 0;
  state.crashPos = null;
  phys.accum = 0;
  phys.pitchRate = 0;
  phys.rollRate = 0;
  phys.yawRate = 0;
  phys.aoaDeg = 2.0;
  phys.gForce = 1.0;
  phys.fuelKg = PHYS_FUEL_CAP;
  phys.stalling = false;
  camState.headingDeg = state.headingDeg;
  camState.pitchDeg = 0;
  camState.rollDeg = 0;
  camState.dist = 31;
  camState.height = 7.4;
  camState.initialized = true;
  if (typeof mp !== "undefined") {
    mp.hp = MAX_BULLET_HP;
    mp.spawnGraceUntil = performance.now() + 2500;
    if (mp.ws && mp.ws.readyState === WebSocket.OPEN) {
      mp.ws.send(JSON.stringify({ type: "respawn" }));
    }
  }
  updateJetTransform();
  updateCamera();
}

function triggerCrash(impactSpeedMs, impactVsMs, carto) {
  if (state.crashed) return;
  state.crashed = true;
  state.crashTime = performance.now();
  state.crashPos = Cesium.Cartesian3.fromRadians(
    carto.longitude,
    carto.latitude,
    Math.max(state.groundAlt, carto.height)
  );
  state.speedMs = 0;
  state.afterburner = false;
  soundEngine.playExplosion();

  if (jetModel) jetModel.show = false;
  if (customModelEntity) customModelEntity.show = false;
  if (ui.pullUpTag) ui.pullUpTag.classList.add("hidden");

  // Expanding fireball + smoke puff at impact site
  const crashStart = state.crashTime;
  const fireballPos = state.crashPos;
  explosionEntity = viewer.entities.add({
    position: fireballPos,
    ellipsoid: {
      radii: new Cesium.CallbackProperty(() => {
        const t = Math.min((performance.now() - crashStart) / 1000, 1.8);
        const r = 6 + t * 48;
        return new Cesium.Cartesian3(r, r, r * 0.85);
      }, false),
      material: new Cesium.ColorMaterialProperty(
        new Cesium.CallbackProperty(() => {
          const t = Math.min((performance.now() - crashStart) / 1000, 1.8);
          const alpha = Math.max(0, 0.95 - t * 0.55);
          const g = Math.max(0.15, 0.72 - t * 0.42);
          return new Cesium.Color(1.0, g, 0.08, alpha);
        }, false)
      ),
    },
  });

  smokeEntity = viewer.entities.add({
    position: fireballPos,
    ellipsoid: {
      radii: new Cesium.CallbackProperty(() => {
        const t = Math.min((performance.now() - crashStart) / 1000, 3.0);
        const r = 10 + t * 34;
        return new Cesium.Cartesian3(r, r, r * 1.15);
      }, false),
      material: new Cesium.ColorMaterialProperty(
        new Cesium.CallbackProperty(() => {
          const t = Math.min((performance.now() - crashStart) / 1000, 3.0);
          const alpha = Math.max(0, 0.75 - t * 0.22);
          return new Cesium.Color(0.16, 0.14, 0.13, alpha);
        }, false)
      ),
    },
  });

  const kts = Math.round(impactSpeedMs * MS_TO_KTS);
  const vs = Math.round(impactVsMs);
  const lat = Cesium.Math.toDegrees(carto.latitude).toFixed(4);
  const lon = Cesium.Math.toDegrees(carto.longitude).toFixed(4);
  ui.crashStats.innerHTML =
    `Impact Speed: <strong>${kts} KTS</strong><br>` +
    `Descent Rate: <strong>${vs} m/s</strong><br>` +
    `Coords: <strong>${lat}, ${lon}</strong>`;
  ui.crashOverlay.classList.remove("hidden");
}

function resetFlight() {
  if (activeLocation) setAircraftFromLocation(activeLocation);
}

function cycleCamera() {
  state.cameraModeIndex = (state.cameraModeIndex + 1) % CAMERA_MODES.length;
  ui.cameraBtn.textContent = `CAM: ${CAMERA_MODES[state.cameraModeIndex]}`;
}

function togglePause() {
  state.paused = !state.paused;
  ui.pauseBtn.textContent = state.paused ? "RESUME" : "PAUSE";
  state.lastTimestamp = performance.now();
}

function applyFreeLayer(index) {
  activeLayerIndex = index % FREE_LAYERS.length;
  const spec = FREE_LAYERS[activeLayerIndex];

  if (googleTileset) {
    googleTileset.show = false;
  }
  viewer.scene.globe.show = true;

  if (activeImageryLayer) {
    viewer.imageryLayers.remove(activeImageryLayer, true);
    activeImageryLayer = null;
  }

  const provider = new Cesium.UrlTemplateImageryProvider({
    url: spec.url,
    credit: spec.credit,
    maximumLevel: spec.maxLevel,
    tileWidth: 256,
    tileHeight: 256,
  });
  activeImageryLayer = viewer.imageryLayers.addImageryProvider(provider);
  activeImageryLayer.brightness = 1.03;
  activeImageryLayer.contrast = 1.16;
  activeImageryLayer.saturation = 1.14;
  activeImageryLayer.gamma = 0.96;
  ui.mapLayerBtn.textContent = `MAP: ${spec.label}`;
  setBadge(spec.badge, "live");
}

function cycleMapLayer() {
  if (!viewer) return;
  applyFreeLayer(activeLayerIndex + 1);
}

ui.mapLayerBtn.addEventListener("click", cycleMapLayer);
if (ui.soundBtn) ui.soundBtn.addEventListener("click", () => soundEngine.toggleMute());
ui.cameraBtn.addEventListener("click", cycleCamera);
ui.resetBtn.addEventListener("click", resetFlight);
ui.pauseBtn.addEventListener("click", togglePause);
if (ui.respawnBtn) ui.respawnBtn.addEventListener("click", resetFlight);
let searchTimer = null;
let lastSearchResults = [];

function hideSearchResults() {
  if (ui.searchResults) ui.searchResults.classList.add("hidden");
}

function showSearchStatus(text) {
  ui.searchResults.innerHTML = "";
  const div = document.createElement("div");
  div.className = "search-status";
  div.textContent = text;
  ui.searchResults.appendChild(div);
  ui.searchResults.classList.remove("hidden");
}

// Official religious No-Fly Zones (Makkah, Madinah & Masjid al-Aqsa — 50 km radius)
const NO_FLY_ZONES = [
  { id: "makkah", name: "Makkah (Restricted No-Fly Zone)", lat: 21.4225, lon: 39.8262, radiusM: 50000, warnM: 58000 },
  { id: "madinah", name: "Madinah (Restricted No-Fly Zone)", lat: 24.4672, lon: 39.6111, radiusM: 50000, warnM: 58000 },
  { id: "masjid-al-aqsa", name: "Masjid al-Aqsa, Palestine (Restricted No-Fly Zone)", lat: 31.7761, lon: 35.2358, radiusM: 50000, warnM: 58000 },
];
let activeNfzBanner = "";
let nfzEntitiesAdded = false;

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const p1 = lat1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const dp = (lat2 - lat1) * DEG2RAD;
  const dl = (lon2 - lon1) * DEG2RAD;
  const a = Math.sin(dp / 2) * Math.sin(dp / 2) +
            Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getViolatedNoFlyZone(lat, lon) {
  for (const z of NO_FLY_ZONES) {
    if (haversineMeters(lat, lon, z.lat, z.lon) < z.radiusM) return z;
  }
  return null;
}

// Real-world airports where safe landing & takeoff are allowed (~2.8 km radius)
const AIRPORTS = [
  { code: "VABB", name: "Mumbai Intl", lat: 19.0896, lon: 72.8656, radiusM: 2800 },
  { code: "VIDP", name: "New Delhi Intl", lat: 28.5562, lon: 77.1000, radiusM: 3200 },
  { code: "VOBL", name: "Bengaluru Intl", lat: 13.1986, lon: 77.7066, radiusM: 3200 },
  { code: "VOBM", name: "Belagavi Airport", lat: 15.8593, lon: 74.6183, radiusM: 2600 },
  { code: "VOGO", name: "Goa Dabolim", lat: 15.3808, lon: 73.8314, radiusM: 2800 },
  { code: "VIJP", name: "Jaipur Intl", lat: 26.8242, lon: 75.8122, radiusM: 2800 },
  { code: "VOHS", name: "Hyderabad Intl", lat: 17.2403, lon: 78.4294, radiusM: 3200 },
  { code: "VOMM", name: "Chennai Intl", lat: 12.9941, lon: 80.1709, radiusM: 2800 },
  { code: "VECC", name: "Kolkata Intl", lat: 22.6547, lon: 88.4467, radiusM: 2800 },
  { code: "VILH", name: "Leh Airport", lat: 34.1359, lon: 77.5465, radiusM: 2800 },
  { code: "KSFO", name: "San Francisco Intl", lat: 37.6213, lon: -122.3790, radiusM: 3200 },
  { code: "OMDB", name: "Dubai Intl", lat: 25.2532, lon: 55.3657, radiusM: 3200 },
  { code: "EGLL", name: "London Heathrow", lat: 51.4700, lon: -0.4543, radiusM: 3200 },
  { code: "RJTT", name: "Tokyo Haneda", lat: 35.5494, lon: 139.7798, radiusM: 3200 },
  { code: "KJFK", name: "JFK New York", lat: 40.6413, lon: -73.7781, radiusM: 3200 },
];
let activeLandingBanner = "";
let activeLandingUntil = 0;

function getAirportAt(lat, lon) {
  for (const ap of AIRPORTS) {
    if (haversineMeters(lat, lon, ap.lat, ap.lon) <= ap.radiusM) return ap;
  }
  return null;
}

function addNoFlyZoneOverlays() {
  if (!viewer || nfzEntitiesAdded) return;
  nfzEntitiesAdded = true;
  for (const z of NO_FLY_ZONES) {
    viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(z.lon, z.lat, 0),
      ellipse: {
        semiMajorAxis: z.radiusM,
        semiMinorAxis: z.radiusM,
        height: 20,
        material: Cesium.Color.fromCssColorString("#ff3b30").withAlpha(0.14),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString("#ff3b30").withAlpha(0.85),
        outlineWidth: 2,
      },
    });
  }
  // Subtle green landing zone circles at real airports
  for (const ap of AIRPORTS) {
    viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(ap.lon, ap.lat, 0),
      ellipse: {
        semiMajorAxis: ap.radiusM,
        semiMinorAxis: ap.radiusM,
        height: 12,
        material: Cesium.Color.fromCssColorString("#4dffb8").withAlpha(0.08),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString("#4dffb8").withAlpha(0.65),
        outlineWidth: 2,
      },
    });
  }
}

function jumpToSearchResult(place) {
  const zone = getViolatedNoFlyZone(place.lat, place.lon);
  if (zone) {
    showSearchStatus(`No-Fly Zone: Cannot spawn inside ${zone.name}.`);
    return;
  }
  setAircraftFromLocation(place);
  ui.placeSearch.value = place.name;
  hideSearchResults();
  ui.placeSearch.blur();
  keys.clear();
}

function renderDropdownItems(items, sectionLabel) {
  ui.searchResults.innerHTML = "";
  if (sectionLabel) {
    const hdr = document.createElement("div");
    hdr.className = "search-status";
    hdr.textContent = sectionLabel;
    ui.searchResults.appendChild(hdr);
  }
  for (const place of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "search-item";
    const title = document.createElement("strong");
    title.textContent = place.name;
    btn.appendChild(title);
    if (place.displayName) {
      const sub = document.createElement("span");
      sub.textContent = place.displayName;
      btn.appendChild(sub);
    }
    btn.addEventListener("click", () => jumpToSearchResult(place));
    ui.searchResults.appendChild(btn);
  }
  ui.searchResults.classList.remove("hidden");
}

function showPresetsList() {
  if (!config || !config.locations) return;
  lastSearchResults = config.locations;
  renderDropdownItems(config.locations, "PRESET AIRSPACES (or type to search any place)");
}

async function runPlaceSearch(query, jumpFirst = false) {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    showPresetsList();
    return;
  }
  showSearchStatus("Searching...");
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
    const data = await res.json();
    const remote = data.results || [];
    const localMatches = (config.locations || []).filter((l) =>
      l.name.toLowerCase().includes(trimmed.toLowerCase())
    );
    const merged = [...localMatches];
    for (const r of remote) {
      if (!merged.some((m) => m.name.toLowerCase() === r.name.toLowerCase())) {
        merged.push(r);
      }
    }
    lastSearchResults = merged;
    if (lastSearchResults.length === 0) {
      showSearchStatus("No places found.");
      return;
    }
    if (jumpFirst) {
      jumpToSearchResult(lastSearchResults[0]);
      return;
    }
    renderDropdownItems(lastSearchResults, null);
  } catch (err) {
    console.error("Search failed:", err);
    showSearchStatus("Search error. Check connection.");
  }
}

ui.placeSearch.addEventListener("focus", () => {
  ui.placeSearch.select();
  showPresetsList();
});

ui.placeSearch.addEventListener("input", () => {
  clearTimeout(searchTimer);
  const q = ui.placeSearch.value;
  if (q.trim().length < 2) {
    showPresetsList();
    return;
  }
  searchTimer = setTimeout(() => runPlaceSearch(q, false), 300);
});

ui.placeSearch.addEventListener("keydown", (e) => {
  if (e.code === "Enter") {
    e.preventDefault();
    clearTimeout(searchTimer);
    runPlaceSearch(ui.placeSearch.value, true);
  }
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-wrap")) {
    hideSearchResults();
  }
});

async function loadJetGlb(url) {
  try {
    const versionedUrl = `${url}?v=3`;
    const isUserGltf = url.includes("model.gltf");
    // Blockbench exports face -Z, so rotate 180° around up (Z) to point nose forward (+X)
    modelYawFix = isUserGltf
      ? Cesium.Matrix4.fromRotationTranslation(Cesium.Matrix3.fromRotationZ(Math.PI))
      : Cesium.Matrix4.IDENTITY;
    jetModel = await Cesium.Model.fromGltfAsync({
      url: versionedUrl,
      modelMatrix: Cesium.Matrix4.IDENTITY,
      scale: isUserGltf ? 3.8 : 1.0,
      minimumPixelSize: 64,
      maximumScale: 60,
      forwardAxis: Cesium.Axis.Z,
      upAxis: Cesium.Axis.Y,
      shadows: Cesium.ShadowMode.DISABLED,
      imageBasedLighting: new Cesium.ImageBasedLighting({
        imageBasedLightingFactor: new Cesium.Cartesian2(1.25, 1.0),
      }),
    });
    viewer.scene.primitives.add(jetModel);

    // Auto-normalize user model scale once loaded so it fits the chase camera cleanly
    jetModel.readyEvent.addEventListener(() => {
      try {
        const radius = jetModel.boundingSphere?.radius || 0;
        if (radius > 0.1 && isUserGltf) {
          const targetRadius = 9.5;
          const adjusted = (jetModel.scale || 1.0) * (targetRadius / radius);
          jetModel.scale = Cesium.Math.clamp(adjusted, 0.25, 25);
        }
        console.log("Loaded plane model:", versionedUrl, "radius:", radius.toFixed(2), "scale:", jetModel.scale.toFixed(2));
      } catch (e) {
        console.warn("Could not auto-scale model:", e);
      }
    });

    if (!isUserGltf) {
      createAfterburnerPrimitives();
    }
  } catch (err) {
    console.error("Failed to load plane model, falling back to procedural jet:", err);
    createProceduralJet();
  }
}

function createAfterburnerPrimitives() {
  // Twin synchronous Cesium.Primitives so flames update at 60 FPS with ZERO flicker
  for (const side of [-0.68, 0.68]) {
    const geom = new Cesium.CylinderGeometry({
      length: 5.5,
      topRadius: 0.04,
      bottomRadius: 0.44,
      slices: 16,
    });
    const inst = new Cesium.GeometryInstance({
      geometry: geom,
      attributes: {
        color: Cesium.ColorGeometryInstanceAttribute.fromColor(
          Cesium.Color.fromCssColorString("#36b6ff").withAlpha(0.88)
        ),
      },
    });
    const prim = new Cesium.Primitive({
      geometryInstances: inst,
      appearance: new Cesium.PerInstanceColorAppearance({
        translucent: true,
        flat: true,
      }),
      asynchronous: false,
      show: false,
    });
    viewer.scene.primitives.add(prim);
    afterburnerPrims.push({ prim, side });
  }
}

function createProceduralJet() {
  // CallbackProperty-based fallback so Cesium updates transforms smoothly every frame
  const bodyColor = Cesium.Color.fromCssColorString("#3b4956");
  const getPos = () => state.position;
  const getOri = () =>
    Cesium.Transforms.headingPitchRollQuaternion(
      state.position,
      new Cesium.HeadingPitchRoll(
        getCesiumHeadingRad(state.headingDeg),
        state.pitchDeg * DEG2RAD,
        state.rollDeg * DEG2RAD
      )
    );
  customModelEntity = viewer.entities.add({
    position: new Cesium.CallbackProperty(getPos, false),
    orientation: new Cesium.CallbackProperty(getOri, false),
    box: { dimensions: new Cesium.Cartesian3(14, 2.6, 1.6), material: bodyColor },
  });
}

function updateJetTransform() {
  if (!state.position) return;

  const hpr = new Cesium.HeadingPitchRoll(
    getCesiumHeadingRad(state.headingDeg),
    state.pitchDeg * DEG2RAD,
    state.rollDeg * DEG2RAD
  );
  const aircraftFrame = Cesium.Transforms.headingPitchRollToFixedFrame(
    state.position,
    hpr
  );

  const visibleModel =
    !state.crashed && CAMERA_MODES[state.cameraModeIndex] !== "COCKPIT";

  if (jetModel) {
    jetModel.modelMatrix = Cesium.Matrix4.multiply(
      aircraftFrame,
      modelYawFix,
      new Cesium.Matrix4()
    );
    jetModel.show = visibleModel;
  }
  if (customModelEntity) {
    customModelEntity.show = visibleModel;
  }

  // Update twin flickering afterburner flame cones synchronously
  const showFlames = visibleModel && (state.afterburner || state.throttle > 0.78);
  const pulse = 0.88 + Math.random() * 0.28;
  const flameScaleZ = state.afterburner ? 1.55 * pulse : 0.62 * pulse;
  const flameBackX = state.afterburner ? -13.0 : -10.8;
  for (const { prim, side } of afterburnerPrims) {
    prim.show = showFlames;
    if (!showFlames) continue;
    const localRot = Cesium.Matrix3.fromRotationY(-Math.PI / 2);
    const localScale = Cesium.Matrix3.fromScale(
      new Cesium.Cartesian3(state.afterburner ? 1.15 : 0.78, state.afterburner ? 1.15 : 0.78, flameScaleZ)
    );
    const rs = Cesium.Matrix3.multiply(localRot, localScale, new Cesium.Matrix3());
    const localMat = Cesium.Matrix4.fromRotationTranslation(
      rs,
      new Cesium.Cartesian3(flameBackX, -side, -0.02),
      new Cesium.Matrix4()
    );
    prim.modelMatrix = Cesium.Matrix4.multiply(
      aircraftFrame,
      localMat,
      new Cesium.Matrix4()
    );
  }
}

function shortestAngleDiffDeg(target, current) {
  let diff = ((target - current + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

function updateCamera(dt = 0.016) {
  if (!viewer || !state.position) return;

  if (state.crashed && state.crashPos) {
    const elapsed = (performance.now() - state.crashTime) / 1000;
    const shake = elapsed < 0.7 ? (1 - elapsed / 0.7) * 6 : 0;
    const sx = (Math.random() - 0.5) * shake;
    const sy = (Math.random() - 0.5) * shake;
    const carto = Cesium.Cartographic.fromCartesian(state.crashPos);
    const orbitLon = carto.longitude + Math.sin(elapsed * 0.45) * 0.0014;
    const orbitLat = carto.latitude - Math.cos(elapsed * 0.45) * 0.0014;
    const camPos = Cesium.Cartesian3.fromRadians(
      orbitLon,
      orbitLat,
      carto.height + 95 + sx
    );
    const target = Cesium.Cartesian3.clone(state.crashPos);
    target.x += sy;
    const direction = Cesium.Cartesian3.normalize(
      Cesium.Cartesian3.subtract(target, camPos, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
    const up = Cesium.Cartesian3.normalize(camPos, new Cesium.Cartesian3());
    viewer.camera.setView({ destination: camPos, orientation: { direction, up } });
    return;
  }

  const mode = CAMERA_MODES[state.cameraModeIndex];
  const stepDt = Math.min(Math.max(dt, 0.001), 0.05);

  if (mode === "COCKPIT") {
    const hpr = new Cesium.HeadingPitchRoll(
      getCesiumHeadingRad(state.headingDeg),
      state.pitchDeg * DEG2RAD,
      state.rollDeg * DEG2RAD
    );
    const frame = Cesium.Transforms.headingPitchRollToFixedFrame(state.position, hpr);
    const camPos = Cesium.Matrix4.multiplyByPoint(
      frame,
      new Cesium.Cartesian3(4.9, 0, 1.48),
      new Cesium.Cartesian3()
    );
    const targetPos = Cesium.Matrix4.multiplyByPoint(
      frame,
      new Cesium.Cartesian3(240, 0, 1.0),
      new Cesium.Cartesian3()
    );
    const direction = Cesium.Cartesian3.normalize(
      Cesium.Cartesian3.subtract(targetPos, camPos, new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
    const up = Cesium.Cartesian3.normalize(
      Cesium.Matrix4.multiplyByPointAsVector(frame, new Cesium.Cartesian3(0, 0, 1), new Cesium.Cartesian3()),
      new Cesium.Cartesian3()
    );
    viewer.camera.setView({ destination: camPos, orientation: { direction, up } });
    return;
  }

  // Spring-damped chase camera: world stays grounded while YOUR JET banks, pitches & accelerates!
  if (!camState.initialized) {
    camState.headingDeg = state.headingDeg;
    camState.pitchDeg = state.pitchDeg * 0.65;
    camState.rollDeg = state.rollDeg * 0.22;
    camState.initialized = true;
  }

  const turnSmooth = 1 - Math.exp(-5.0 * stepDt);
  const pitchSmooth = 1 - Math.exp(-4.8 * stepDt);
  const rollSmooth = 1 - Math.exp(-6.5 * stepDt);
  const distSmooth = 1 - Math.exp(-4.0 * stepDt);

  camState.headingDeg =
    (camState.headingDeg + shortestAngleDiffDeg(state.headingDeg, camState.headingDeg) * turnSmooth + 360) % 360;
  camState.pitchDeg += (state.pitchDeg * 0.68 - camState.pitchDeg) * pitchSmooth;
  // Subtle 20% roll coupling so the plane DRAMATICALLY banks relative to the horizon!
  camState.rollDeg += (state.rollDeg * 0.20 - camState.rollDeg) * rollSmooth;

  const targetDist = mode === "WIDE"
    ? (state.afterburner ? 64 : 54)
    : (state.afterburner ? 39 : 31);
  const targetHeight = mode === "WIDE" ? 13.5 : 7.6;
  camState.dist += (targetDist - camState.dist) * distSmooth;
  camState.height += (targetHeight - camState.height) * distSmooth;

  const camHpr = new Cesium.HeadingPitchRoll(
    getCesiumHeadingRad(camState.headingDeg),
    camState.pitchDeg * DEG2RAD,
    camState.rollDeg * DEG2RAD
  );
  const camFrame = Cesium.Transforms.headingPitchRollToFixedFrame(state.position, camHpr);

  const camPos = Cesium.Matrix4.multiplyByPoint(
    camFrame,
    new Cesium.Cartesian3(-camState.dist, 0, camState.height),
    new Cesium.Cartesian3()
  );
  const targetPos = Cesium.Matrix4.multiplyByPoint(
    camFrame,
    new Cesium.Cartesian3(24, 0, -0.4),
    new Cesium.Cartesian3()
  );
  const direction = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.subtract(targetPos, camPos, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  const up = Cesium.Cartesian3.normalize(
    Cesium.Matrix4.multiplyByPointAsVector(camFrame, new Cesium.Cartesian3(0, 0, 1), new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );

  viewer.camera.setView({
    destination: camPos,
    orientation: { direction, up },
  });
}

// Mobile / Touch flight inputs (-1..+1 analog stick + hold buttons)
const touchInput = {
  pitch: 0,
  roll: 0,
  throttleUp: false,
  throttleDown: false,
  afterburner: false,
  gun: false,
};

function initTouchControls() {
  const zone = document.getElementById("joystickZone");
  const knob = document.getElementById("joystickKnob");
  const btnUp = document.getElementById("touchThrUp");
  const btnDown = document.getElementById("touchThrDown");
  const btnAb = document.getElementById("touchAbBtn");
  const btnGun = document.getElementById("touchGunBtn");
  if (!zone || !knob) return;

  let activePointerId = null;
  const maxRadius = 38;

  const setKnob = (dx, dy) => {
    knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  };

  const resetStick = () => {
    activePointerId = null;
    touchInput.pitch = 0;
    touchInput.roll = 0;
    setKnob(0, 0);
  };

  const updateStickFromEvent = (e) => {
    const rect = zone.querySelector(".joystick-base").getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    setKnob(dx, dy);
    touchInput.roll = dx / maxRadius;
    touchInput.pitch = dy / maxRadius; // push up = nose down, pull down = nose up
  };

  zone.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    soundEngine.unlock();
    activePointerId = e.pointerId;
    zone.setPointerCapture?.(e.pointerId);
    updateStickFromEvent(e);
  });
  zone.addEventListener("pointermove", (e) => {
    if (e.pointerId !== activePointerId) return;
    e.preventDefault();
    updateStickFromEvent(e);
  });
  zone.addEventListener("pointerup", (e) => {
    if (e.pointerId === activePointerId) resetStick();
  });
  zone.addEventListener("pointercancel", resetStick);

  const bindHold = (btn, prop) => {
    if (!btn) return;
    const on = (e) => {
      e.preventDefault();
      soundEngine.unlock();
      touchInput[prop] = true;
      btn.classList.add("active");
    };
    const off = () => {
      touchInput[prop] = false;
      btn.classList.remove("active");
    };
    btn.addEventListener("pointerdown", on);
    btn.addEventListener("pointerup", off);
    btn.addEventListener("pointerleave", off);
    btn.addEventListener("pointercancel", off);
  };

  bindHold(btnUp, "throttleUp");
  bindHold(btnDown, "throttleDown");
  bindHold(btnAb, "afterburner");
  bindHold(btnGun, "gun");
}

const PHYS_FIXED_DT = 1 / 120;
const PHYS_GRAVITY = 9.80665;
const PHYS_SEA_RHO = 1.225;
const PHYS_MASS_KG = 18400;
const PHYS_WING_AREA = 62.0;
const PHYS_MAX_THRUST = 175000;
const PHYS_AB_THRUST = 265000;
const PHYS_FUEL_CAP = 9400;

const phys = {
  accum: 0,
  pitchRate: 0,
  rollRate: 0,
  yawRate: 0,
  aoaDeg: 2.0,
  gForce: 1.0,
  mach: 0.63,
  airDensity: PHYS_SEA_RHO,
  fuelKg: PHYS_FUEL_CAP,
  stalling: false,
  timeSec: 0,
  windMs: 4.5,
  windDirDeg: 240,
  turbulence: 0.12,
  hpr: new Cesium.HeadingPitchRoll(),
  frame: new Cesium.Matrix4(),
  vec: new Cesium.Cartesian3(),
  disp: new Cesium.Cartesian3(),
  carto: new Cesium.Cartographic(),
};

function stepPhysics(dt) {
  phys.accum += Math.min(dt, 0.05);
  let steps = 0;
  while (phys.accum >= PHYS_FIXED_DT && steps < 8) {
    stepPhysicsFixed(PHYS_FIXED_DT);
    phys.accum -= PHYS_FIXED_DT;
    steps += 1;
  }
}

function stepPhysicsFixed(dt) {
  const keyPitch =
    (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) -
    (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0);
  const keyRoll =
    (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) -
    (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
  const pitchInput = Cesium.Math.clamp(keyPitch + touchInput.pitch, -1, 1);
  const rollInput = Cesium.Math.clamp(keyRoll + touchInput.roll, -1, 1);
  const yawInput = (keys.has("KeyE") ? 1 : 0) - (keys.has("KeyQ") ? 1 : 0);

  if (keys.has("ShiftLeft") || keys.has("ShiftRight") || touchInput.throttleUp) {
    state.throttle = Math.min(1, state.throttle + 0.5 * dt);
  }
  if (keys.has("ControlLeft") || keys.has("ControlRight") || touchInput.throttleDown) {
    state.throttle = Math.max(0.15, state.throttle - 0.5 * dt);
  }
  state.afterburner = (keys.has("Space") || touchInput.afterburner) && phys.fuelKg > 1;

  Cesium.Cartographic.fromCartesian(state.position, undefined, phys.carto);
  const altM = Math.max(0, phys.carto.height);
  const rho = PHYS_SEA_RHO * Math.exp(-Math.min(altM, 30000) / 8500);
  const tempK = Math.max(216.65, 288.15 - 0.0065 * Math.min(altM, 11000));
  const speedOfSound = Math.sqrt(1.4 * 287.05 * tempK);
  phys.airDensity = rho;

  const vAir = Math.max(10, state.speedMs);
  const totalMass = PHYS_MASS_KG + phys.fuelKg * 0.65;
  const q = 0.5 * rho * vAir * vAir;
  const ctrlAuth = Cesium.Math.clamp(0.35 + (vAir / 160) * 0.65, 0.3, 1.15);

  const turbPitch = Math.sin(phys.timeSec * 5.7) * phys.turbulence * 2.0;
  const turbRoll = Math.cos(phys.timeSec * 4.3) * phys.turbulence * 2.6;

  const targetPitchRate = pitchInput * 46 * ctrlAuth + turbPitch;
  const targetRollRate = rollInput * 84 * ctrlAuth + turbRoll;
  const bankTurnRate = Math.sin(state.rollDeg * DEG2RAD) * Cesium.Math.clamp(vAir / 120, 0.35, 1.35) * 32;
  const targetYawRate = bankTurnRate + yawInput * 28 * ctrlAuth;

  phys.pitchRate += (targetPitchRate - phys.pitchRate) * Math.min(1, 8.2 * dt);
  phys.rollRate += (targetRollRate - phys.rollRate) * Math.min(1, 8.2 * dt);
  phys.yawRate += (targetYawRate - phys.yawRate) * Math.min(1, 6.2 * dt);

  state.pitchDeg = Cesium.Math.clamp(state.pitchDeg + phys.pitchRate * dt, -80, 80);
  state.rollDeg = Cesium.Math.clamp(state.rollDeg + phys.rollRate * dt, -86, 86);
  state.headingDeg = (state.headingDeg + phys.yawRate * dt + 360) % 360;

  if (Math.abs(rollInput) < 0.02) {
    state.rollDeg *= Math.pow(0.5, dt);
  }
  if (Math.abs(pitchInput) < 0.02) {
    state.pitchDeg *= Math.pow(0.86, dt);
  }

  const baseAoa = Cesium.Math.clamp(
    2.2 + pitchInput * 11.5 + (1 - Math.cos(state.rollDeg * DEG2RAD)) * 4.2,
    -10,
    25
  );
  phys.aoaDeg += (baseAoa - phys.aoaDeg) * Math.min(1, 5.2 * dt);

  phys.stalling = phys.aoaDeg > 17.8 || state.speedMs < 72;
  if (phys.stalling) {
    state.pitchDeg = Math.max(-42, state.pitchDeg - 20 * dt);
  }

  const cl = phys.stalling ? 0.55 : Cesium.Math.clamp(0.095 * phys.aoaDeg, -0.75, 1.8);
  const liftN = q * PHYS_WING_AREA * cl;
  const cd = 0.018 + (cl * cl) / (Math.PI * 3.8 * 0.8);
  const dragN = q * PHYS_WING_AREA * cd;

  const altThrustFactor = Math.pow(rho / PHYS_SEA_RHO, 0.6);
  const thrustBase = phys.fuelKg > 0
    ? (state.afterburner ? PHYS_AB_THRUST : PHYS_MAX_THRUST * state.throttle)
    : 0;
  const thrustN = thrustBase * altThrustFactor;

  const gravitySin = PHYS_GRAVITY * Math.sin(state.pitchDeg * DEG2RAD);
  const accel = (thrustN - dragN) / totalMass - gravitySin;
  const minSpd = state.onGround ? 0 : 45;
  state.speedMs = Cesium.Math.clamp(state.speedMs + accel * dt, minSpd, 580);
  phys.mach = state.speedMs / speedOfSound;

  const weightN = totalMass * PHYS_GRAVITY;
  phys.gForce = Cesium.Math.clamp(
    Math.max(liftN / weightN, 1 / Math.max(0.2, Math.cos(state.rollDeg * DEG2RAD))) + pitchInput * 1.4,
    -2.5,
    9.0
  );

  if (phys.fuelKg > 0) {
    const burn = 0.25 + state.throttle * 1.35 + (state.afterburner ? 3.8 : 0);
    phys.fuelKg = Math.max(0, phys.fuelKg - burn * dt);
  }

  phys.hpr.heading = getCesiumHeadingRad(state.headingDeg);
  phys.hpr.pitch = state.pitchDeg * DEG2RAD;
  phys.hpr.roll = state.rollDeg * DEG2RAD;
  Cesium.Transforms.headingPitchRollToFixedFrame(
    state.position,
    phys.hpr,
    undefined,
    undefined,
    phys.frame
  );

  Cesium.Matrix4.multiplyByPointAsVector(phys.frame, Cesium.Cartesian3.UNIT_X, phys.vec);
  Cesium.Cartesian3.normalize(phys.vec, phys.vec);

  const windRad = (phys.windDirDeg - state.headingDeg) * DEG2RAD;
  const gsForward = Math.max(20, state.speedMs - phys.windMs * Math.cos(windRad) * 0.35);
  const prevHeight = phys.carto.height;

  Cesium.Cartesian3.multiplyByScalar(phys.vec, gsForward * dt, phys.disp);
  Cesium.Cartesian3.add(state.position, phys.disp, state.position);

  const crosswind = phys.windMs * Math.sin(windRad) * 0.16;
  if (Math.abs(crosswind) > 0.01) {
    Cesium.Matrix4.multiplyByPointAsVector(phys.frame, Cesium.Cartesian3.UNIT_Y, phys.vec);
    Cesium.Cartesian3.multiplyByScalar(phys.vec, crosswind * dt, phys.disp);
    Cesium.Cartesian3.add(state.position, phys.disp, state.position);
  }

  Cesium.Cartographic.fromCartesian(state.position, undefined, phys.carto);
  const myLatDeg = phys.carto.latitude * RAD2DEG;
  const myLonDeg = phys.carto.longitude * RAD2DEG;

  // Enforce Makkah & Madinah No-Fly Zones (warn nearby, push aircraft back at boundary)
  activeNfzBanner = "";
  for (const z of NO_FLY_ZONES) {
    const distM = haversineMeters(myLatDeg, myLonDeg, z.lat, z.lon);
    if (distM < z.radiusM) {
      const dLat = myLatDeg - z.lat;
      const dLon = myLonDeg - z.lon;
      const norm = Math.hypot(dLat, dLon) || 1e-6;
      const cosLat = Math.max(0.2, Math.cos(z.lat * DEG2RAD));
      const pushDegLat = (dLat / norm) * ((z.radiusM + 120) / 111000);
      const pushDegLon = (dLon / norm) * ((z.radiusM + 120) / (111000 * cosLat));
      const safeLat = z.lat + pushDegLat;
      const safeLon = z.lon + pushDegLon;
      Cesium.Cartesian3.fromDegrees(safeLon, safeLat, phys.carto.height, undefined, state.position);
      // Turn heading outward away from the restricted zone
      const outHeading = (Math.atan2(pushDegLon * cosLat, pushDegLat) * RAD2DEG + 360) % 360;
      state.headingDeg = outHeading;
      Cesium.Cartographic.fromCartesian(state.position, undefined, phys.carto);
      activeNfzBanner = `RESTRICTED NO-FLY ZONE: ${z.id.toUpperCase()}`;
      break;
    } else if (distM < z.warnM) {
      activeNfzBanner = `NO-FLY ZONE AHEAD: ${z.id.toUpperCase()} — TURN AWAY`;
    }
  }

  state.verticalSpeedMs = (phys.carto.height - prevHeight) / dt;
  phys.timeSec += dt;

  const sampledHeight = viewer.scene.globe.getHeight(phys.carto);
  state.groundAlt = Number.isFinite(sampledHeight) ? sampledHeight : 0;

  // Safe landing & takeoff allowed ONLY at airports; everywhere else crashes!
  const ap = getAirportAt(myLatDeg, myLonDeg);
  if (state.onGround) {
    if (!ap) {
      triggerCrash(state.speedMs, state.verticalSpeedMs, phys.carto);
      return;
    }
    if (state.speedMs > 68 && (keys.has("KeyS") || keys.has("ArrowDown") || touchInput.pitch > 0.2)) {
      state.onGround = false;
    } else {
      state.pitchDeg = 0;
      state.rollDeg = 0;
      state.verticalSpeedMs = 0;
      if (state.throttle <= 0.22 && !state.afterburner) {
        state.speedMs = Math.max(0, state.speedMs - 18 * dt);
      }
      Cesium.Cartesian3.fromRadians(phys.carto.longitude, phys.carto.latitude, state.groundAlt + 3, undefined, state.position);
      phys.carto.height = state.groundAlt + 3;
    }
    return;
  }

  if (phys.carto.height <= state.groundAlt + 3) {
    const gentleTouchdown = state.verticalSpeedMs > -18 && Math.abs(state.rollDeg) < 24;
    if (ap && gentleTouchdown) {
      state.onGround = true;
      state.pitchDeg = 0;
      state.rollDeg = 0;
      state.verticalSpeedMs = 0;
      Cesium.Cartesian3.fromRadians(phys.carto.longitude, phys.carto.latitude, state.groundAlt + 3, undefined, state.position);
      activeLandingBanner = `LANDED AT ${ap.code} · ${ap.name.toUpperCase()}`;
      activeLandingUntil = performance.now() + 3500;
    } else {
      triggerCrash(state.speedMs, state.verticalSpeedMs, phys.carto);
    }
  }
}

function updateHud() {
  const carto = Cesium.Cartographic.fromCartesian(state.position);
  const knots = Math.round(state.speedMs * MS_TO_KTS);
  const mach = phys.mach.toFixed(2);
  const throttlePct = Math.round(state.throttle * 100);

  ui.speedVal.textContent = knots;
  ui.machVal.textContent = mach;
  ui.throttleVal.textContent = state.afterburner ? "A/B" : `${throttlePct}%`;
  ui.throttleFill.style.width = `${state.afterburner ? 100 : throttlePct}%`;

  ui.altVal.textContent = Math.round(carto.height);
  ui.hdgVal.textContent = `${String(Math.round(state.headingDeg)).padStart(3, "0")}°`;
  const vs = Math.round(state.verticalSpeedMs);
  ui.vsVal.textContent = `${vs >= 0 ? "+" : ""}${vs} m/s`;
  ui.pitchVal.textContent = `${Math.round(state.pitchDeg)}°`;
  ui.rollVal.textContent = `${Math.round(state.rollDeg)}°`;

  ui.horizonLine.style.transform = `rotate(${-state.rollDeg.toFixed(1)}deg) translateY(${(state.pitchDeg * 1.8).toFixed(1)}px)`;
  const isCockpitView = CAMERA_MODES[state.cameraModeIndex] === "COCKPIT";
  const fpm = document.querySelector(".flight-path-marker");
  if (fpm) fpm.classList.toggle("hidden", !isCockpitView);
  ui.horizonLine.classList.toggle("hidden", !isCockpitView);
  if (ui.afterburnerTag) ui.afterburnerTag.classList.add("hidden");

  const agl = carto.height - state.groundAlt;
  const lowDanger = !state.crashed && agl < 110 && state.verticalSpeedMs < -8;
  if (ui.pullUpTag) ui.pullUpTag.classList.toggle("hidden", !lowDanger);

  if (ui.compassTrack) {
    const viewportHalf = ui.compassTrack.parentElement.clientWidth / 2;
    const offsetX = viewportHalf - (state.headingDeg + 360) * COMPASS_PX_PER_DEG;
    ui.compassTrack.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;
    const hdgRounded = Math.round(((state.headingDeg % 360) + 360) % 360) % 360;
    ui.compassHeading.textContent = `${String(hdgRounded).padStart(3, "0")}°`;
    ui.compassCardinal.textContent = getCardinalString(state.headingDeg);
  }

  drawRadar();
}

const RADAR_RANGE_M = 100000; // 100 km range

function drawRadar() {
  const canvas = document.getElementById("radarCanvas");
  if (!canvas || !state.position) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const r = w / 2 - 4;

  ctx.clearRect(0, 0, w, h);

  // Dark circular radar background
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(5, 16, 22, 0.88)";
  ctx.fill();
  ctx.strokeStyle = "rgba(77, 255, 184, 0.5)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Concentric range rings (50 km, 100 km) & crosshair
  ctx.strokeStyle = "rgba(77, 255, 184, 0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx, cy + r);
  ctx.stroke();

  // Subtle rotating radar sweep arc
  const sweep = (performance.now() / 850) % (Math.PI * 2);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r, sweep, sweep + 0.42);
  ctx.closePath();
  ctx.fillStyle = "rgba(77, 255, 184, 0.11)";
  ctx.fill();

  // Rotating North (N) marker relative to aircraft heading
  const northRad = (-state.headingDeg - 90) * DEG2RAD;
  const nx = cx + Math.cos(northRad) * (r - 11);
  const ny = cy + Math.sin(northRad) * (r - 11);
  ctx.fillStyle = "#5ce1ff";
  ctx.font = "900 11px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("N", nx, ny);

  // Enemy multiplayer red dots within 100 km (disappear immediately on crash/death)
  if (typeof mp !== "undefined" && mp.remotes && mp.remotes.size > 0) {
    const myCarto = Cesium.Cartographic.fromCartesian(state.position);
    const myLat = Cesium.Math.toDegrees(myCarto.latitude);
    const myLon = Cesium.Math.toDegrees(myCarto.longitude);
    const cosMyLat = Math.max(0.2, Math.cos(myLat * DEG2RAD));
    const hdgRad = state.headingDeg * DEG2RAD;
    const cosH = Math.cos(hdgRad);
    const sinH = Math.sin(hdgRad);
    const usableR = r - 7;

    for (const remote of mp.remotes.values()) {
      if (!remote.current || remote.crashed) continue;
      const dEast = (remote.current.lon - myLon) * 111000 * cosMyLat;
      const dNorth = (remote.current.lat - myLat) * 111000;
      const distM = Math.hypot(dEast, dNorth);
      if (distM > RADAR_RANGE_M) continue;

      // Rotate into heading-up radar coordinates (+Y = ahead / top of circle)
      const rightM = dEast * cosH - dNorth * sinH;
      const fwdM = dEast * sinH + dNorth * cosH;
      // High-sensitivity nonlinear scaling (pow 0.35) so nearby planes strongly indicate direction
      const normDist = Math.pow(Math.min(1, distM / RADAR_RANGE_M), 0.35);
      const dotR = distM > 10 ? Math.max(12, normDist * usableR) : 0;
      const invLen = 1 / Math.max(1, distM);
      const px = cx + rightM * invLen * dotR;
      const py = cy - fwdM * invLen * dotR;

      ctx.beginPath();
      ctx.arc(px, py, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = "#ff3b30";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 190, 185, 0.85)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Own aircraft green triangle in center pointing up
  ctx.beginPath();
  ctx.moveTo(cx, cy - 7);
  ctx.lineTo(cx - 4.8, cy + 5.5);
  ctx.lineTo(cx, cy + 2.5);
  ctx.lineTo(cx + 4.8, cy + 5.5);
  ctx.closePath();
  ctx.fillStyle = "#4dffb8";
  ctx.fill();
}

async function init() {
  initCompassTape();
  initTouchControls();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  try {
    const res = await fetch("/api/config");
    config = await res.json();
  } catch (err) {
    console.error("Failed to fetch /api/config:", err);
    setBadge("Backend Offline", "fallback");
    return;
  }

  // Show default location name inside the unified AIRSPACE search/select box
  ui.placeSearch.value = config.defaultLocation.name;

  // Avoid needing a Cesium Ion token when using Google Photorealistic 3D Tiles or OSM fallback
  Cesium.Ion.defaultAccessToken = "";

  const viewerOptions = {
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
  };

  viewer = new Cesium.Viewer("cesiumContainer", viewerOptions);
  viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 2);
  Cesium.RequestScheduler.maximumRequestsPerServer = 18;
  viewer.scene.postProcessStages.fxaa.enabled = false;
  viewer.scene.fog.enabled = true;
  viewer.scene.fog.density = 0.00018;
  viewer.scene.globe.showGroundAtmosphere = true;
  viewer.scene.globe.depthTestAgainstTerrain = false;
  // Crisp LOD balanced against maxLevel 15 so ground is sharp without white tiles
  viewer.scene.globe.maximumScreenSpaceError = 1.8;
  viewer.scene.globe.tileCacheSize = 1000;
  viewer.scene.globe.preloadSiblings = false;
  viewer.scene.globe.preloadAncestors = true;
  viewer.scene.globe.loadingDescendantLimit = 12;

  if (config.hasApiKey) {
    try {
      Cesium.GoogleMaps.defaultApiKey = config.googleMapsApiKey;
      googleTileset = await Cesium.createGooglePhotorealistic3DTileset({
        onlyUsingWithGoogleGeocoder: true,
      });
      viewer.scene.primitives.add(googleTileset);
      viewer.scene.globe.show = false;
      setBadge("Google 3D Tiles LIVE", "live");
      ui.mapLayerBtn.textContent = "MAP: GOOGLE 3D";
      ui.apiKeyBanner.classList.add("hidden");
    } catch (err) {
      console.error("Google Photorealistic 3D Tiles failed to load:", err);
      applyFreeLayer(0);
    }
  } else {
    applyFreeLayer(0);
    ui.apiKeyBanner.classList.add("hidden");
  }

  if (config.modelUrl) {
    await loadJetGlb(config.modelUrl);
  } else {
    createProceduralJet();
  }

  setAircraftFromLocation(config.defaultLocation);
  addNoFlyZoneOverlays();

  // Main flight simulation loop
  initMultiplayerAndGun();
  viewer.scene.preUpdate.addEventListener(() => {
    const now = performance.now();
    const dt = Math.min((now - state.lastTimestamp) / 1000, 0.05);
    state.lastTimestamp = now;

    if (mp.started && !state.paused && !state.crashed) {
      stepPhysics(dt);
    }
    updateJetTransform();
    updateCamera(dt);
    updateHud();
    if (mp.started) {
      updateMultiplayerAndGun(dt);
      soundEngine.update();
    }
  });
}

const MAX_BULLET_HP = 5;

const mp = {
  ws: null,
  started: false,
  playerId: `p_${Math.random().toString(36).slice(2, 10)}`,
  pilotName: "PILOT",
  sessionId: "",
  connected: false,
  count: 1,
  hp: MAX_BULLET_HP,
  hits: 0,
  spawnSlot: 0,
  spawnGraceUntil: 0,
  sendAccum: 0,
  gunCooldown: 0,
  hitBannerUntil: 0,
  remotes: new Map(),
  tracers: [],
  tracerCollection: null,
  localLabel: null,
};

function pointToSegmentDistance(point, segStart, segEnd) {
  const ab = Cesium.Cartesian3.subtract(segEnd, segStart, new Cesium.Cartesian3());
  const ap = Cesium.Cartesian3.subtract(point, segStart, new Cesium.Cartesian3());
  const abLenSq = Cesium.Cartesian3.magnitudeSquared(ab);
  if (abLenSq < 1e-6) return Cesium.Cartesian3.distance(point, segStart);
  const t = Cesium.Math.clamp(Cesium.Cartesian3.dot(ap, ab) / abLenSq, 0, 1);
  const closest = Cesium.Cartesian3.add(
    segStart,
    Cesium.Cartesian3.multiplyByScalar(ab, t, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  return Cesium.Cartesian3.distance(point, closest);
}

function randomSessionId() {
  return `FS-${Math.floor(1000 + Math.random() * 9000)}`;
}

function updateSessionBadge() {
  const el = document.getElementById("sessionBadge");
  if (!el) return;
  el.textContent = mp.connected ? `ONLINE · ${mp.count}P` : "OFFLINE";
}

function playGunSound() {
  soundEngine.unlock();
  if (!soundEngine.ready || soundEngine.muted || !soundEngine.ctx || !soundEngine.noiseBuffer) return;
  const ctx = soundEngine.ctx;
  const now = ctx.currentTime;

  // Low punchy rotary cannon thump
  const thump = ctx.createOscillator();
  thump.type = "triangle";
  thump.frequency.setValueAtTime(165 + Math.random() * 22, now);
  thump.frequency.exponentialRampToValueAtTime(48, now + 0.055);
  const thumpGain = ctx.createGain();
  thumpGain.gain.setValueAtTime(0.42, now);
  thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
  thump.connect(thumpGain);
  thumpGain.connect(soundEngine.masterGain);
  thump.start(now);
  thump.stop(now + 0.065);

  // Crisp metallic muzzle crack
  const crack = ctx.createBufferSource();
  crack.buffer = soundEngine.noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1150 + Math.random() * 280, now);
  filter.Q.value = 1.1;
  const crackGain = ctx.createGain();
  crackGain.gain.setValueAtTime(0.48, now);
  crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);
  crack.connect(filter);
  filter.connect(crackGain);
  crackGain.connect(soundEngine.masterGain);
  crack.start(now);
  crack.stop(now + 0.058);
}

function spawnTracer(pos, vel, isLocal) {
  if (!mp.tracerCollection) return;
  const pt = mp.tracerCollection.add({
    position: Cesium.Cartesian3.clone(pos),
    pixelSize: isLocal ? 6 : 5,
    color: Cesium.Color.fromCssColorString(isLocal ? "#fff099" : "#ff8844"),
  });
  mp.tracers.push({ pt, pos: Cesium.Cartesian3.clone(pos), vel: Cesium.Cartesian3.clone(vel), life: 2.8, isLocal });
}

function fireLocalGun() {
  if (!state.position || state.crashed || state.paused) return;
  const hpr = new Cesium.HeadingPitchRoll(
    getCesiumHeadingRad(state.headingDeg),
    state.pitchDeg * DEG2RAD,
    state.rollDeg * DEG2RAD
  );
  const frame = Cesium.Transforms.headingPitchRollToFixedFrame(state.position, hpr);
  const startPos = Cesium.Matrix4.multiplyByPoint(frame, new Cesium.Cartesian3(9.5, 0.85, -0.15), new Cesium.Cartesian3());
  const fwd = Cesium.Matrix4.multiplyByPointAsVector(frame, Cesium.Cartesian3.UNIT_X, new Cesium.Cartesian3());
  Cesium.Cartesian3.normalize(fwd, fwd);
  const vel = Cesium.Cartesian3.multiplyByScalar(fwd, state.speedMs + 1450, new Cesium.Cartesian3());

  spawnTracer(startPos, vel, true);
  playGunSound();

  const nowFire = performance.now();
  if (mp.ws && mp.ws.readyState === WebSocket.OPEN && nowFire - _mpScratch.lastFireSendAt >= 110) {
    _mpScratch.lastFireSendAt = nowFire;
    mp.ws.send(JSON.stringify({
      type: "fire",
      pos: [Math.round(startPos.x), Math.round(startPos.y), Math.round(startPos.z)],
      vel: [Math.round(vel.x), Math.round(vel.y), Math.round(vel.z)],
    }));
  }
}

async function ensureRemotePlayer(id, name) {
  if (mp.remotes.has(id)) {
    const existing = mp.remotes.get(id);
    if (name) existing.name = name;
    return existing;
  }
  const tagEl = document.createElement("div");
  tagEl.className = "remote-tag hidden";
  tagEl.textContent = name || "PILOT";
  document.body.appendChild(tagEl);

  const entry = {
    id,
    name: name || "PILOT",
    target: null,
    current: null,
    model: null,
    label: null,
    tagEl,
  };
  mp.remotes.set(id, entry);

  if (config.modelUrl) {
    try {
      const isUser = config.modelUrl.includes("model.gltf");
      const m = await Cesium.Model.fromGltfAsync({
        url: `${config.modelUrl}?v=mp`,
        modelMatrix: Cesium.Matrix4.IDENTITY,
        scale: isUser ? 3.8 : 1.0,
        minimumPixelSize: 64,
        maximumScale: 80,
        forwardAxis: Cesium.Axis.Z,
        upAxis: Cesium.Axis.Y,
        shadows: Cesium.ShadowMode.DISABLED,
        imageBasedLighting: new Cesium.ImageBasedLighting({
          imageBasedLightingFactor: new Cesium.Cartesian2(1.3, 1.0),
        }),
      });
      m.readyEvent.addEventListener(() => {
        const r = m.boundingSphere?.radius || 0;
        if (r > 0.1 && isUser) m.scale = Cesium.Math.clamp(m.scale * (9.5 / r), 0.25, 25);
      });
      m.show = false;
      viewer.scene.primitives.add(m);
      entry.model = m;
      entry.isUserGltf = isUser;
    } catch {}
  }
  return entry;
}

let remoteAudio = null;

function ensureRemoteAudio() {
  if (remoteAudio || !soundEngine.ready || !soundEngine.ctx || !soundEngine.noiseBuffer) return remoteAudio;
  const ctx = soundEngine.ctx;
  const src = ctx.createBufferSource();
  src.buffer = soundEngine.noiseBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 260;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(soundEngine.masterGain);
  src.start();

  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.value = 240;
  const oscFilter = ctx.createBiquadFilter();
  oscFilter.type = "bandpass";
  oscFilter.frequency.value = 460;
  oscFilter.Q.value = 1.8;
  const oscGain = ctx.createGain();
  oscGain.gain.value = 0;
  osc.connect(oscFilter);
  oscFilter.connect(oscGain);
  oscGain.connect(soundEngine.masterGain);
  osc.start();

  remoteAudio = { filter, gain, osc, oscGain };
  return remoteAudio;
}

function updateRemoteFlybySound(nearestDist, nearestSpeed) {
  const ra = ensureRemoteAudio();
  if (!ra || !soundEngine.ctx) return;
  const now = soundEngine.ctx.currentTime;
  if (soundEngine.muted || state.paused || state.crashed || nearestDist > 900) {
    ra.gain.gain.setTargetAtTime(0, now, 0.12);
    ra.oscGain.gain.setTargetAtTime(0, now, 0.12);
    return;
  }
  const prox = Math.pow(1 - nearestDist / 900, 1.8);
  const spdNorm = Cesium.Math.clamp((nearestSpeed || 220) / 450, 0.4, 1.3);
  ra.filter.frequency.setTargetAtTime(220 + prox * 620 * spdNorm, now, 0.08);
  ra.gain.gain.setTargetAtTime(prox * 0.52, now, 0.08);
  ra.osc.frequency.setTargetAtTime(195 + spdNorm * 145 + prox * 70, now, 0.08);
  ra.oscGain.gain.setTargetAtTime(prox * 0.14, now, 0.08);
}

function playRemoteGunSound(dist) {
  if (!soundEngine.ready || soundEngine.muted || !soundEngine.ctx || !soundEngine.noiseBuffer) return;
  if (dist > 1600) return;
  const vol = Math.pow(1 - dist / 1600, 1.6);
  const ctx = soundEngine.ctx;
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = soundEngine.noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(980 - (dist / 1600) * 420, now);
  filter.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.42 * vol, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
  src.connect(filter);
  filter.connect(g);
  g.connect(soundEngine.masterGain);
  src.start(now);
  src.stop(now + 0.065);
}

function playRemoteExplosionSound(dist) {
  if (!soundEngine.ready || soundEngine.muted || !soundEngine.ctx || !soundEngine.noiseBuffer) return;
  if (dist > 2500) return;
  const vol = Math.pow(1 - dist / 2500, 1.5);
  const ctx = soundEngine.ctx;
  const now = ctx.currentTime;
  const boom = ctx.createOscillator();
  boom.type = "sine";
  boom.frequency.setValueAtTime(115, now);
  boom.frequency.exponentialRampToValueAtTime(26, now + 0.65);
  const bg = ctx.createGain();
  bg.gain.setValueAtTime(0.75 * vol, now);
  bg.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
  boom.connect(bg);
  bg.connect(soundEngine.masterGain);
  boom.start(now);
  boom.stop(now + 0.9);

  const blast = ctx.createBufferSource();
  blast.buffer = soundEngine.noiseBuffer;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(1100 - (dist / 2500) * 650, now);
  f.frequency.exponentialRampToValueAtTime(85, now + 1.5);
  const fg = ctx.createGain();
  fg.gain.setValueAtTime(0.8 * vol, now);
  fg.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
  blast.connect(f);
  f.connect(fg);
  fg.connect(soundEngine.masterGain);
  blast.start(now);
  blast.stop(now + 1.65);
}

function spawnRemoteExplosion(pos) {
  if (!viewer || !pos) return;
  if (state.position) {
    playRemoteExplosionSound(Cesium.Cartesian3.distance(state.position, pos));
  }
  const start = performance.now();
  const fireball = viewer.entities.add({
    position: Cesium.Cartesian3.clone(pos),
    ellipsoid: {
      radii: new Cesium.CallbackProperty(() => {
        const t = Math.min((performance.now() - start) / 1000, 1.5);
        const r = 6 + t * 44;
        return new Cesium.Cartesian3(r, r, r * 0.85);
      }, false),
      material: new Cesium.ColorMaterialProperty(
        new Cesium.CallbackProperty(() => {
          const t = Math.min((performance.now() - start) / 1000, 1.5);
          const alpha = Math.max(0, 0.95 - t * 0.65);
          const g = Math.max(0.12, 0.72 - t * 0.45);
          return new Cesium.Color(1.0, g, 0.08, alpha);
        }, false)
      ),
    },
  });
  setTimeout(() => {
    try { viewer.entities.remove(fireball); } catch {}
  }, 1600);
}

function removeRemotePlayer(id) {
  const entry = mp.remotes.get(id);
  if (!entry) return;
  if (entry.model) viewer.scene.primitives.remove(entry.model);
  if (entry.label) viewer.entities.remove(entry.label);
  if (entry.tagEl) entry.tagEl.remove();
  mp.remotes.delete(id);
}

function connectMultiplayer(name) {
  mp.pilotName = (name || "PILOT").toUpperCase().slice(0, 16);
  mp.sessionId = "GLOBAL";
  try {
    localStorage.setItem("fs_pilot_name", mp.pilotName);
  } catch {}

  if (mp.localLabel) mp.localLabel.label.text = mp.pilotName;

  if (mp.ws) {
    try { mp.ws.close(); } catch {}
    mp.ws = null;
  }
  for (const id of Array.from(mp.remotes.keys())) removeRemotePlayer(id);

  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  mp.ws = ws;
  updateSessionBadge();

  ws.addEventListener("open", () => {
    mp.connected = true;
    ws.send(JSON.stringify({ type: "join", id: mp.playerId, name: mp.pilotName }));
    updateSessionBadge();
  });

  ws.addEventListener("close", () => {
    mp.connected = false;
    updateSessionBadge();
  });

  ws.addEventListener("message", (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.type === "welcome") {
      mp.count = msg.count || 1;
      if (typeof msg.slot === "number") {
        mp.spawnSlot = msg.slot;
        if (activeLocation) setAircraftFromLocation(activeLocation, true);
      }
      for (const p of msg.players || []) {
        ensureRemotePlayer(p.id, p.name);
        const entry = mp.remotes.get(p.id);
        if (entry && p.state) {
          entry.target = p.state;
          entry.current = { ...p.state };
          entry.lastPacketAt = performance.now();
        }
      }
      updateSessionBadge();
    } else if (msg.type === "player_joined") {
      mp.count = msg.count || mp.count + 1;
      ensureRemotePlayer(msg.id, msg.name);
      updateSessionBadge();
    } else if (msg.type === "player_left") {
      mp.count = msg.count || Math.max(1, mp.count - 1);
      removeRemotePlayer(msg.id);
      updateSessionBadge();
    } else if (msg.type === "state" && msg.state) {
      let entry = mp.remotes.get(msg.id);
      if (!entry) {
        ensureRemotePlayer(msg.id, msg.name);
        entry = mp.remotes.get(msg.id);
      } else if (msg.name && entry.label) {
        entry.name = msg.name;
        entry.label.label.text = msg.name;
      }
      if (entry) {
        entry.target = msg.state;
        entry.lastPacketAt = performance.now();
        if (!entry.current) entry.current = { ...msg.state };
      }
    } else if (msg.type === "fire" && Array.isArray(msg.pos) && Array.isArray(msg.vel)) {
      const fPos = new Cesium.Cartesian3(msg.pos[0], msg.pos[1], msg.pos[2]);
      spawnTracer(
        fPos,
        new Cesium.Cartesian3(msg.vel[0], msg.vel[1], msg.vel[2]),
        false
      );
      if (state.position) {
        playRemoteGunSound(Cesium.Cartesian3.distance(state.position, fPos));
      }
    } else if (msg.type === "damaged") {
      const dmg = Math.max(1, Number(msg.damage || 1));
      mp.hp = Math.max(0, mp.hp - dmg);
      const hm = document.getElementById("hitMarker");
      if (hm) {
        hm.textContent = `HIT BY ${msg.by || "ENEMY"} (${mp.hp}/${MAX_BULLET_HP})`;
        hm.classList.remove("hidden");
        mp.hitBannerUntil = performance.now() + 950;
      }
      if (mp.hp <= 0 && !state.crashed) {
        if (mp.ws && mp.ws.readyState === WebSocket.OPEN) {
          mp.ws.send(JSON.stringify({ type: "defeated", by: msg.by || "ENEMY" }));
        }
        const carto = Cesium.Cartographic.fromCartesian(state.position);
        triggerCrash(state.speedMs, state.verticalSpeedMs, carto);
        mp.hp = MAX_BULLET_HP;
      }
    } else if (msg.type === "defeated") {
      const hm = document.getElementById("hitMarker");
      if (hm) {
        hm.textContent = `${msg.by || "PILOT"} DEFEATED ${msg.victim || "PILOT"}!`;
        hm.classList.remove("hidden");
        mp.hitBannerUntil = performance.now() + 2600;
      }
      for (const remote of mp.remotes.values()) {
        if (remote.name === msg.victim) {
          if (!remote.crashed && remote.current) {
            const p = Cesium.Cartesian3.fromDegrees(remote.current.lon, remote.current.lat, remote.current.alt);
            spawnRemoteExplosion(p);
          }
          remote.crashed = true;
          if (remote.model) remote.model.show = false;
          if (remote.tagEl) remote.tagEl.classList.add("hidden");
        }
      }
    } else if (msg.type === "respawn") {
      const remote = mp.remotes.get(msg.id);
      if (remote) {
        remote.crashed = false;
      }
    } else if (msg.type === "midair_crash") {
      const hm = document.getElementById("hitMarker");
      if (hm) {
        hm.textContent = `COLLIDED WITH ${msg.with || "PILOT"}!`;
        hm.classList.remove("hidden");
        mp.hitBannerUntil = performance.now() + 2600;
      }
      if (!state.crashed && state.position) {
        const carto = Cesium.Cartographic.fromCartesian(state.position);
        triggerCrash(state.speedMs, state.verticalSpeedMs, carto);
        mp.hp = MAX_BULLET_HP;
      }
    }
  });
}

function initMultiplayerAndGun() {
  mp.tracerCollection = viewer.scene.primitives.add(new Cesium.PointPrimitiveCollection());

  mp.localLabel = viewer.entities.add({
    position: new Cesium.CallbackProperty(() => state.position, false),
    label: {
      text: mp.pilotName,
      font: "700 12px Segoe UI, sans-serif",
      fillColor: Cesium.Color.fromCssColorString("#4dffb8"),
      style: Cesium.LabelStyle.FILL,
      showBackground: true,
      backgroundColor: Cesium.Color.fromCssColorString("#070e14").withAlpha(0.78),
      backgroundPadding: new Cesium.Cartesian2(8, 4),
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      eyeOffset: new Cesium.Cartesian3(0, 5.2, 0),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
    show: false,
  });

  const lobby = document.getElementById("lobbyOverlay");
  const nameInput = document.getElementById("pilotNameInput");
  const launchBtn = document.getElementById("launchBtn");
  const badge = document.getElementById("sessionBadge");
  const hint = document.getElementById("lobbyHint");

  // Mobile settings gear toggle (hides/shows search, map, camera, sfx, reset, pause)
  const mobileMenuBtn = document.getElementById("mobileMenuBtn");
  const mainToolbar = document.getElementById("mainToolbar");
  const botsBtn = document.getElementById("botsBtn");
  if (botsBtn) {
    botsBtn.addEventListener("click", () => toggleBots());
  }
  if (mobileMenuBtn && mainToolbar) {
    mobileMenuBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = mainToolbar.classList.toggle("open");
      mobileMenuBtn.classList.toggle("active", open);
      document.body.classList.toggle("mobile-menu-open", open);
    });
    document.addEventListener("click", (e) => {
      if (
        mainToolbar.classList.contains("open") &&
        !mainToolbar.contains(e.target) &&
        !mobileMenuBtn.contains(e.target)
      ) {
        mainToolbar.classList.remove("open");
        mobileMenuBtn.classList.remove("active");
        document.body.classList.remove("mobile-menu-open");
      }
    });
  }

  const savedName = localStorage.getItem("fs_pilot_name") || "";
  if (nameInput) nameInput.value = savedName;

  const doLaunch = () => {
    const nm = (nameInput?.value || "").trim();
    if (!nm) {
      if (hint) hint.textContent = "Enter your name to start the game.";
      nameInput?.focus();
      return;
    }
    mp.started = true;
    state.lastTimestamp = performance.now();
    soundEngine.unlock();
    connectMultiplayer(nm);
    lobby?.classList.add("hidden");
    keys.clear();
  };

  launchBtn?.addEventListener("click", doLaunch);
  nameInput?.addEventListener("keydown", (e) => { if (e.code === "Enter") doLaunch(); });

  badge?.addEventListener("click", () => {
    lobby?.classList.remove("hidden");
  });
}

const _mpScratch = {
  hpr: new Cesium.HeadingPitchRoll(),
  frame: new Cesium.Matrix4(),
  pos: new Cesium.Cartesian3(),
  rPos: new Cesium.Cartesian3(),
  prevPos: new Cesium.Cartesian3(),
  step: new Cesium.Cartesian3(),
  screen: new Cesium.Cartesian2(),
  yawFixUser: Cesium.Matrix4.fromRotationTranslation(Cesium.Matrix3.fromRotationZ(Math.PI)),
  yawFixNone: Cesium.Matrix4.IDENTITY,
  lastFireSendAt: 0,
  hitMarkerEl: null,
  hpEl: null,
  hitsEl: null,
  radarCapEl: null,
};

function updateMultiplayerAndGun(dt) {
  const nowMs = performance.now();
  const lobbyOpen = !document.getElementById("lobbyOverlay")?.classList.contains("hidden");
  mp.gunCooldown = Math.max(0, mp.gunCooldown - dt);
  if (!lobbyOpen && (keys.has("KeyG") || touchInput.gun) && mp.gunCooldown <= 0) {
    fireLocalGun();
    mp.gunCooldown = 0.068;
  }

  for (let i = mp.tracers.length - 1; i >= 0; i--) {
    const t = mp.tracers[i];
    t.life -= dt;
    if (t.life <= 0) {
      mp.tracerCollection?.remove(t.pt);
      mp.tracers.splice(i, 1);
      continue;
    }
    Cesium.Cartesian3.clone(t.pos, _mpScratch.prevPos);
    Cesium.Cartesian3.multiplyByScalar(t.vel, dt, _mpScratch.step);
    Cesium.Cartesian3.add(t.pos, _mpScratch.step, t.pos);
    t.pt.position = t.pos;

    if (t.isLocal) {
      for (const [rid, remote] of mp.remotes.entries()) {
        if (!remote.current || remote.crashed) continue;
        Cesium.Cartesian3.fromDegrees(remote.current.lon, remote.current.lat, remote.current.alt, undefined, _mpScratch.rPos);
        if (pointToSegmentDistance(_mpScratch.rPos, _mpScratch.prevPos, t.pos) < 34) {
          mp.hits += 1;
          // 1 bullet instantly kills AI bots; multiplayer players still take 5 bullets
          remote.hp = remote.isBot
            ? 0
            : Math.max(0, (typeof remote.hp === "number" ? remote.hp : MAX_BULLET_HP) - 1);
          const hm = _mpScratch.hitMarkerEl || (_mpScratch.hitMarkerEl = document.getElementById("hitMarker"));
          if (remote.isBot) {
            remote.target.hp = remote.hp;
            if (remote.hp <= 0) {
              remote.target.crashed = true;
              spawnRemoteExplosion(_mpScratch.rPos);
              remote.crashed = true;
              remote.respawnAt = performance.now() + 6000;
              if (remote.model) remote.model.show = false;
              if (remote.tagEl) remote.tagEl.classList.add("hidden");
              if (hm) {
                hm.textContent = `${remote.name} DEFEATED!`;
                hm.classList.remove("hidden");
                mp.hitBannerUntil = performance.now() + 1800;
              }
            } else if (hm) {
              hm.textContent = `HIT! ${remote.name}`;
              hm.classList.remove("hidden");
              mp.hitBannerUntil = performance.now() + 700;
            }
          } else {
            if (hm) {
              hm.textContent = `HIT! ${remote.name}`;
              hm.classList.remove("hidden");
              mp.hitBannerUntil = performance.now() + 700;
            }
            if (mp.ws && mp.ws.readyState === WebSocket.OPEN) {
              mp.ws.send(JSON.stringify({ type: "hit", targetId: rid, damage: 1 }));
            }
          }
          mp.tracerCollection?.remove(t.pt);
          mp.tracers.splice(i, 1);
          break;
        }
      }
    } else if (t.fromBot && !state.crashed && state.position && nowMs > (mp.spawnGraceUntil || 0)) {
      if (pointToSegmentDistance(state.position, _mpScratch.prevPos, t.pos) < 20) {
        mp.hp = Math.max(0, mp.hp - 1);
        const hm = _mpScratch.hitMarkerEl || (_mpScratch.hitMarkerEl = document.getElementById("hitMarker"));
        if (hm) {
          hm.textContent = `HIT BY ${t.botName || "BOT"} (${mp.hp}/${MAX_BULLET_HP})`;
          hm.classList.remove("hidden");
          mp.hitBannerUntil = performance.now() + 900;
        }
        if (mp.hp <= 0) {
          const carto = Cesium.Cartographic.fromCartesian(state.position);
          triggerCrash(state.speedMs, state.verticalSpeedMs, carto);
          mp.hp = MAX_BULLET_HP;
        }
        mp.tracerCollection?.remove(t.pt);
        mp.tracers.splice(i, 1);
        continue;
      }
    }
  }

  const hm = _mpScratch.hitMarkerEl || (_mpScratch.hitMarkerEl = document.getElementById("hitMarker"));
  if (hm) {
    if (activeNfzBanner) {
      hm.textContent = activeNfzBanner;
      hm.classList.remove("hidden");
    } else if (performance.now() < activeLandingUntil && activeLandingBanner) {
      hm.textContent = activeLandingBanner;
      hm.classList.remove("hidden");
    } else if (performance.now() > mp.hitBannerUntil) {
      hm.classList.add("hidden");
    }
  }

  const hpEl = _mpScratch.hpEl || (_mpScratch.hpEl = document.getElementById("hpVal"));
  const hitsEl = _mpScratch.hitsEl || (_mpScratch.hitsEl = document.getElementById("hitsVal"));
  if (hpEl) hpEl.textContent = String(Math.round((mp.hp / MAX_BULLET_HP) * 100));
  if (hitsEl) hitsEl.textContent = String(mp.hits);

  // Send compact state at 10 Hz (cuts Render free-tier WS load in half; dead-reckoning keeps 60 FPS smooth)
  mp.sendAccum += dt;
  if (mp.ws && mp.ws.readyState === WebSocket.OPEN && state.position && mp.sendAccum >= 0.1) {
    mp.sendAccum = 0;
    const carto = Cesium.Cartographic.fromCartesian(state.position);
    mp.ws.send(JSON.stringify({
      type: "state",
      state: {
        lon: Number(Cesium.Math.toDegrees(carto.longitude).toFixed(5)),
        lat: Number(Cesium.Math.toDegrees(carto.latitude).toFixed(5)),
        alt: Math.round(carto.height * 10) / 10,
        hdg: Math.round(state.headingDeg * 10) / 10,
        pitch: Math.round(state.pitchDeg * 10) / 10,
        roll: Math.round(state.rollDeg * 10) / 10,
        speed: Math.round(state.speedMs),
        crashed: state.crashed,
        hp: mp.hp,
      },
    }));
  }

  const lerp = Math.min(1, dt * 11);
  let nearestFlybyDist = Infinity;
  let nearestFlybySpeed = 220;
  for (const [rid, remote] of Array.from(mp.remotes.entries())) {
    if (!remote.target || !remote.current) continue;

    // Auto-remove ghost/offline players if no packet arrives for 5 seconds (skip AI bots)
    if (!remote.isBot && nowMs - (remote.lastPacketAt || nowMs) > 5000) {
      removeRemotePlayer(rid);
      mp.count = Math.max(1, Array.from(mp.remotes.values()).filter((r) => !r.isBot).length + 1);
      updateSessionBadge();
      continue;
    }

    if (remote.target.crashed) {
      if (!remote.crashed) {
        Cesium.Cartesian3.fromDegrees(remote.current.lon, remote.current.lat, remote.current.alt, undefined, _mpScratch.pos);
        spawnRemoteExplosion(_mpScratch.pos);
      }
      remote.crashed = true;
      if (remote.model) remote.model.show = false;
      if (remote.tagEl) remote.tagEl.classList.add("hidden");
      continue;
    } else if (remote.crashed && remote.target.crashed === false) {
      remote.crashed = false;
      remote.hp = MAX_BULLET_HP;
    }
    if (!remote.isBot && typeof remote.target.hp === "number") {
      remote.hp = remote.target.hp;
    }

    const ageSec = Math.min(0.6, Math.max(0, (nowMs - (remote.lastPacketAt || nowMs)) / 1000));
    const speedMs = Number(remote.target.speed || 0);
    let predLon = remote.target.lon;
    let predLat = remote.target.lat;
    let predAlt = remote.target.alt;
    if (speedMs > 1 && ageSec > 0.001) {
      const hRad = remote.target.hdg * DEG2RAD;
      const pRad = remote.target.pitch * DEG2RAD;
      const horizDist = speedMs * Math.cos(pRad) * ageSec;
      const dNorth = Math.cos(hRad) * horizDist;
      const dEast = Math.sin(hRad) * horizDist;
      const cosLat = Math.max(0.2, Math.cos(remote.target.lat * DEG2RAD));
      predLat += dNorth / 111000;
      predLon += dEast / (111000 * cosLat);
      predAlt += speedMs * Math.sin(pRad) * ageSec;
    }

    remote.current.lon += (predLon - remote.current.lon) * lerp;
    remote.current.lat += (predLat - remote.current.lat) * lerp;
    remote.current.alt += (predAlt - remote.current.alt) * lerp;
    remote.current.hdg += shortestAngleDiffDeg(remote.target.hdg, remote.current.hdg) * lerp;
    remote.current.pitch += (remote.target.pitch - remote.current.pitch) * lerp;
    remote.current.roll += (remote.target.roll - remote.current.roll) * lerp;

    Cesium.Cartesian3.fromDegrees(remote.current.lon, remote.current.lat, remote.current.alt, undefined, _mpScratch.pos);
    const pos = _mpScratch.pos;
    if (!remote.crashed && state.position) {
      const rd = Cesium.Cartesian3.distance(state.position, pos);
      if (rd < nearestFlybyDist) {
        nearestFlybyDist = rd;
        nearestFlybySpeed = Number(remote.target.speed || 220);
      }
    }
    if (remote.model) {
      _mpScratch.hpr.heading = getCesiumHeadingRad(remote.current.hdg);
      _mpScratch.hpr.pitch = remote.current.pitch * DEG2RAD;
      _mpScratch.hpr.roll = remote.current.roll * DEG2RAD;
      Cesium.Transforms.headingPitchRollToFixedFrame(pos, _mpScratch.hpr, undefined, undefined, _mpScratch.frame);
      const yawFix = remote.isUserGltf ? _mpScratch.yawFixUser : _mpScratch.yawFixNone;
      Cesium.Matrix4.multiply(_mpScratch.frame, yawFix, remote.model.modelMatrix);
      remote.model.show = true;
    }

    if (remote.tagEl) {
      const screen = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, pos, _mpScratch.screen);
      const onScreen = screen && screen.x > -40 && screen.x < window.innerWidth + 40 && screen.y > -40 && screen.y < window.innerHeight + 40;
      if (onScreen && !remote.crashed) {
        remote.tagEl.textContent = remote.name;
        remote.tagEl.style.left = `${screen.x.toFixed(1)}px`;
        remote.tagEl.style.top = `${Math.max(24, screen.y - 26).toFixed(1)}px`;
        remote.tagEl.classList.remove("hidden");
      } else {
        remote.tagEl.classList.add("hidden");
      }
    }

    if (
      !state.crashed &&
      !remote.crashed &&
      state.position &&
      nowMs > (mp.spawnGraceUntil || 0) &&
      Cesium.Cartesian3.distance(state.position, pos) < 7.5
    ) {
      spawnRemoteExplosion(pos);
      remote.crashed = true;
      if (remote.model) remote.model.show = false;
      if (remote.tagEl) remote.tagEl.classList.add("hidden");
      if (mp.ws && mp.ws.readyState === WebSocket.OPEN) {
        mp.ws.send(JSON.stringify({ type: "collided", targetId: remote.id }));
      }
      if (hm) {
        hm.textContent = `COLLIDED WITH ${remote.name}!`;
        hm.classList.remove("hidden");
        mp.hitBannerUntil = performance.now() + 2600;
      }
      const myCarto = Cesium.Cartographic.fromCartesian(state.position);
      triggerCrash(state.speedMs, state.verticalSpeedMs, myCarto);
      mp.hp = MAX_BULLET_HP;
    }
  }

  updateBots(dt);
  updateRemoteFlybySound(nearestFlybyDist, nearestFlybySpeed);
}

// Easy-mode AI fighter bots (3 friendly-paced targets that fly, turn gently, and fire bursts)
let botsEnabled = false;
const BOT_IDS = ["bot_1", "bot_2", "bot_3"];

function spawnSingleBot(botId, index) {
  if (!state.position || !viewer) return;
  const myCarto = Cesium.Cartographic.fromCartesian(state.position);
  const myLat = Cesium.Math.toDegrees(myCarto.latitude);
  const myLon = Cesium.Math.toDegrees(myCarto.longitude);
  const cosLat = Math.max(0.2, Math.cos(myLat * DEG2RAD));
  // 3 distinct persistent roles: 0 = FRONT overtake, 1 = BACK tail, 2 = RIGHT flanker
  let angleDeg = state.headingDeg;
  let distM = 1100;
  let botHdg = (state.headingDeg + 180) % 360;
  let botSpeed = 165;
  if (index === 0) {
    // FRONT: approaches head-on / overtaking pass
    angleDeg = state.headingDeg;
    distM = 1150;
    botHdg = (state.headingDeg + 180) % 360;
    botSpeed = 158;
  } else if (index === 1) {
    // LEFT: swings in from the left wing
    angleDeg = (state.headingDeg + 270) % 360;
    distM = 850;
    botHdg = (state.headingDeg + 65) % 360;
    botSpeed = 185;
  } else {
    // RIGHT: swings in from the right wing
    angleDeg = (state.headingDeg + 90) % 360;
    distM = 850;
    botHdg = (state.headingDeg + 295) % 360;
    botSpeed = 185;
  }
  const angle = angleDeg * DEG2RAD;
  const dNorth = Math.cos(angle) * distM;
  const dEast = Math.sin(angle) * distM;
  const alt = Math.max(state.groundAlt + 180, myCarto.height + (index - 1) * 35);

  const botState = {
    lon: myLon + dEast / (111000 * cosLat),
    lat: myLat + dNorth / 111000,
    alt,
    hdg: botHdg,
    pitch: 0,
    roll: 0,
    speed: botSpeed,
    crashed: false,
    hp: MAX_BULLET_HP,
  };

  ensureRemotePlayer(botId, `BOT-${index + 1}`);
  const entry = mp.remotes.get(botId);
  if (entry) {
    entry.isBot = true;
    entry.botIndex = index;
    entry.target = { ...botState };
    entry.current = { ...botState };
    entry.hp = MAX_BULLET_HP;
    entry.crashed = false;
    entry.respawnAt = 0;
    entry.fireTimer = 2.2 + index * 1.1;
    entry.lastPacketAt = performance.now();
  }
}

function toggleBots() {
  botsEnabled = !botsEnabled;
  const btn = document.getElementById("botsBtn");
  if (btn) btn.textContent = botsEnabled ? "BOTS: ON" : "BOTS: OFF";

  if (botsEnabled) {
    BOT_IDS.forEach((id, idx) => spawnSingleBot(id, idx));
  } else {
    BOT_IDS.forEach((id) => removeRemotePlayer(id));
  }
}

function updateBots(dt) {
  if (!botsEnabled || !state.position) return;
  const nowMs = performance.now();
  const myCarto = Cesium.Cartographic.fromCartesian(state.position);
  const myLat = Cesium.Math.toDegrees(myCarto.latitude);
  const myLon = Cesium.Math.toDegrees(myCarto.longitude);
  const myAlt = myCarto.height;

  for (let i = 0; i < BOT_IDS.length; i++) {
    const id = BOT_IDS[i];
    const bot = mp.remotes.get(id);
    if (!bot || !bot.isBot) continue;

    if (bot.crashed) {
      if (bot.respawnAt && nowMs >= bot.respawnAt) {
        spawnSingleBot(id, i);
      }
      continue;
    }

    const t = bot.target;
    bot.lastPacketAt = nowMs;

    const cosLat = Math.max(0.2, Math.cos(t.lat * DEG2RAD));
    const myHdgRad = state.headingDeg * DEG2RAD;
    const myFwdE = Math.sin(myHdgRad);
    const myFwdN = Math.cos(myHdgRad);
    const myRightE = Math.cos(myHdgRad);
    const myRightN = -Math.sin(myHdgRad);

    const toMeE = (myLon - t.lon) * 111000 * cosLat;
    const toMeN = (myLat - t.lat) * 111000;
    const distM = Math.hypot(toMeE, toMeN);

    // Each existing bot keeps its own attack vector continuously (NO teleport/spawn spam!)
    let aimOffsetE = 0;
    let aimOffsetN = 0;
    if (i === 0) {
      // BOT-1 (FRONT): aims ahead of player for head-on / overtaking passes
      aimOffsetE = myFwdE * 380;
      aimOffsetN = myFwdN * 380;
      t.speed = state.speedMs * 0.72 + 45;
    } else if (i === 1) {
      // BOT-2 (LEFT): swings in from the left flank
      aimOffsetE = -myRightE * 160 + myFwdE * 160;
      aimOffsetN = -myRightN * 160 + myFwdN * 160;
      t.speed = distM > 600 ? Math.min(330, state.speedMs + 40) : Math.max(140, state.speedMs * 0.95);
    } else {
      // BOT-3 (RIGHT): swings in from the right flank
      aimOffsetE = myRightE * 160 + myFwdE * 120;
      aimOffsetN = myRightN * 160 + myFwdN * 120;
      t.speed = distM > 600 ? Math.min(330, state.speedMs + 40) : Math.max(140, state.speedMs * 0.95);
    }

    const dEast = toMeE + aimOffsetE;
    const dNorth = toMeN + aimOffsetN;
    const desiredHdg = (Math.atan2(dEast, dNorth) * RAD2DEG + 360) % 360;

    const diff = shortestAngleDiffDeg(desiredHdg, t.hdg);
    const turnRate = 32;
    t.hdg = (t.hdg + Cesium.Math.clamp(diff, -turnRate * dt, turnRate * dt) + 360) % 360;
    t.roll = Cesium.Math.clamp(diff * 0.75, -42, 42);

    const targetAlt = Math.max(state.groundAlt + 150, myAlt + (i - 1) * 30);
    const altDiff = targetAlt - t.alt;
    t.pitch = Cesium.Math.clamp(altDiff * 0.08, -14, 14);

    // Move bot continuously forward
    const hRad = t.hdg * DEG2RAD;
    const pRad = t.pitch * DEG2RAD;
    const horiz = t.speed * Math.cos(pRad) * dt;
    t.lat += (Math.cos(hRad) * horiz) / 111000;
    t.lon += (Math.sin(hRad) * horiz) / (111000 * cosLat);
    t.alt = Math.max(state.groundAlt + 110, t.alt + t.speed * Math.sin(pRad) * dt);

    // Fire visible orange tracer bursts when lined up within range
    bot.fireTimer = (bot.fireTimer || 1.8) - dt;
    if (
      !state.crashed &&
      !state.paused &&
      distM < 1500 &&
      distM > 140 &&
      Math.abs(diff) < 35 &&
      bot.fireTimer <= 0
    ) {
      bot.fireTimer = 1.9 + Math.random() * 1.4;
      const startPos = Cesium.Cartesian3.fromDegrees(t.lon, t.lat, t.alt);
      const aimPos = Cesium.Cartesian3.clone(state.position);
      // Generous easy-mode scatter so player can dodge easily
      const dir = Cesium.Cartesian3.subtract(aimPos, startPos, new Cesium.Cartesian3());
      Cesium.Cartesian3.normalize(dir, dir);
      dir.x += (Math.random() - 0.5) * 0.14;
      dir.y += (Math.random() - 0.5) * 0.14;
      dir.z += (Math.random() - 0.5) * 0.1;
      Cesium.Cartesian3.normalize(dir, dir);
      const vel = Cesium.Cartesian3.multiplyByScalar(dir, 920, new Cesium.Cartesian3());
      if (mp.tracerCollection) {
        const pt = mp.tracerCollection.add({
          position: Cesium.Cartesian3.clone(startPos),
          pixelSize: 5,
          color: Cesium.Color.fromCssColorString("#ff7733"),
        });
        mp.tracers.push({ pt, pos: startPos, vel, life: 1.8, isLocal: false, fromBot: true, botName: bot.name });
      }
      playRemoteGunSound(distM);
    }
  }
}

window.addEventListener("pagehide", () => {
  if (mp.ws && mp.ws.readyState === WebSocket.OPEN) {
    try { mp.ws.close(); } catch {}
  }
});
window.addEventListener("beforeunload", () => {
  if (mp.ws && mp.ws.readyState === WebSocket.OPEN) {
    try { mp.ws.close(); } catch {}
  }
});

init();
