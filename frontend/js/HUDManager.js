const COMPASS_PX_PER_DEG = 3.2;
const COMPASS_LABELS = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
const CARDINAL_NAMES = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const MS_TO_KTS = 1.943844;
const DEG2RAD = Math.PI / 180;

export class HUDManager {
  constructor() {
    this.el = {
      mapModeBadge: document.getElementById("mapModeBadge"),
      placeSearch: document.getElementById("placeSearch"),
      searchResults: document.getElementById("searchResults"),
      mapLayerBtn: document.getElementById("mapLayerBtn"),
      skyBtn: document.getElementById("skyBtn"),
      weatherBtn: document.getElementById("weatherBtn"),
      soundBtn: document.getElementById("soundBtn"),
      cameraBtn: document.getElementById("cameraBtn"),
      menuBtn: document.getElementById("menuBtn"),
      resetBtn: document.getElementById("resetBtn"),
      pauseBtn: document.getElementById("pauseBtn"),
      speedVal: document.getElementById("speedVal"),
      gsVal: document.getElementById("gsVal"),
      machVal: document.getElementById("machVal"),
      gVal: document.getElementById("gVal"),
      aoaVal: document.getElementById("aoaVal"),
      throttleVal: document.getElementById("throttleVal"),
      throttleFill: document.getElementById("throttleFill"),
      fuelVal: document.getElementById("fuelVal"),
      fuelFill: document.getElementById("fuelFill"),
      altVal: document.getElementById("altVal"),
      aglVal: document.getElementById("aglVal"),
      hdgVal: document.getElementById("hdgVal"),
      vsVal: document.getElementById("vsVal"),
      pitchVal: document.getElementById("pitchVal"),
      rollVal: document.getElementById("rollVal"),
      coordsVal: document.getElementById("coordsVal"),
      timerVal: document.getElementById("timerVal"),
      sysGear: document.getElementById("sysGear"),
      sysFlaps: document.getElementById("sysFlaps"),
      sysBrake: document.getElementById("sysBrake"),
      sysEng: document.getElementById("sysEng"),
      sysAssist: document.getElementById("sysAssist"),
      horizonLine: document.getElementById("horizonLine"),
      fpm: document.querySelector(".flight-path-marker"),
      pullUpTag: document.getElementById("pullUpTag"),
      stallTag: document.getElementById("stallTag"),
      overspeedTag: document.getElementById("overspeedTag"),
      machBanner: document.getElementById("machBanner"),
      landingBanner: document.getElementById("landingBanner"),
      missionBanner: document.getElementById("missionBanner"),
      speedVignette: document.getElementById("speedVignette"),
      crashOverlay: document.getElementById("crashOverlay"),
      crashStats: document.getElementById("crashStats"),
      respawnBtn: document.getElementById("respawnBtn"),
      compassTrack: document.getElementById("compassTrack"),
      compassHeading: document.getElementById("compassHeading"),
      compassCardinal: document.getElementById("compassCardinal"),
      radarCanvas: document.getElementById("radarCanvas"),
      fpsBadge: document.getElementById("fpsBadge"),
      panelDrawer: document.getElementById("panelDrawer"),
      closeDrawerBtn: document.getElementById("closeDrawerBtn"),
      historyList: document.getElementById("historyList"),
      tutorialBox: document.getElementById("tutorialBox"),
    };
    this.radarHistory = [];
    this._machBannerUntil = 0;
  }

  initCompass() {
    if (!this.el.compassTrack) return;
    const frag = document.createDocumentFragment();
    for (let d = -360; d <= 720; d += 5) {
      const norm = ((d % 360) + 360) % 360;
      const isCard = Object.prototype.hasOwnProperty.call(COMPASS_LABELS, norm);
      const isMajor = norm % 15 === 0;
      const tick = document.createElement("div");
      tick.className = "compass-tick";
      if (isCard) tick.classList.add("cardinal");
      else if (isMajor) tick.classList.add("major");
      tick.style.left = `${(d + 360) * COMPASS_PX_PER_DEG}px`;
      const line = document.createElement("div");
      line.className = "compass-tick-line";
      tick.appendChild(line);
      if (isCard || isMajor) {
        const label = document.createElement("span");
        label.className = "compass-tick-label";
        label.textContent = isCard ? COMPASS_LABELS[norm] : String(norm).padStart(3, "0");
        tick.appendChild(label);
      }
      frag.appendChild(tick);
    }
    this.el.compassTrack.appendChild(frag);
  }

  setBadge(text, mode = "live") {
    if (!this.el.mapModeBadge) return;
    this.el.mapModeBadge.textContent = text;
    this.el.mapModeBadge.className = `badge ${mode}`;
  }

  showMachBanner() {
    this._machBannerUntil = performance.now() + 2600;
  }

  showCrash(info) {
    if (!this.el.crashOverlay || !this.el.crashStats) return;
    this.el.crashStats.innerHTML =
      `Impact Speed: <strong>${info.speedKts} KTS</strong><br>` +
      `Descent Rate: <strong>${info.vsMs} m/s</strong><br>` +
      `Coords: <strong>${info.lat}, ${info.lon}</strong>`;
    this.el.crashOverlay.classList.remove("hidden");
  }

  hideCrash() {
    this.el.crashOverlay?.classList.add("hidden");
    this.radarHistory.length = 0;
  }

  renderHistory(records) {
    const box = this.el.historyList;
    if (!box) return;
    if (!records || records.length === 0) {
      box.innerHTML = `<div class="drawer-empty">No recorded flights yet.</div>`;
      return;
    }
    box.innerHTML = records.slice(0, 10).map((r) => `
      <div class="history-item">
        <strong>${r.location || "Flight"}</strong>
        <span>${Math.round(r.durationSec || 0)}s · ${Number(r.distanceNm || 0).toFixed(1)} NM · Max ${Math.round(r.maxSpeedKts || 0)} KTS · ${r.landings || 0}L/${r.crashes || 0}C</span>
      </div>
    `).join("");
  }

  update(p, systems, cameraMode, collision, mission, perf) {
    const e = this.el;
    const ias = Math.round(p.airspeedMs * MS_TO_KTS);
    const gs = Math.round(p.groundSpeedMs * MS_TO_KTS);
    const thrPct = Math.round(systems.throttle * 100);
    const fuelPct = Math.round(systems.fuelPct);

    if (e.speedVal) e.speedVal.textContent = ias;
    if (e.gsVal) e.gsVal.textContent = gs;
    if (e.machVal) e.machVal.textContent = p.mach.toFixed(2);
    if (e.gVal) e.gVal.textContent = p.gForce.toFixed(1);
    if (e.aoaVal) e.aoaVal.textContent = `${p.aoaDeg.toFixed(1)}°`;
    if (e.throttleVal) e.throttleVal.textContent = systems.afterburner ? "A/B" : `${thrPct}%`;
    if (e.throttleFill) e.throttleFill.style.width = `${systems.afterburner ? 100 : thrPct}%`;
    if (e.fuelVal) e.fuelVal.textContent = `${fuelPct}%`;
    if (e.fuelFill) e.fuelFill.style.width = `${fuelPct}%`;

    if (e.altVal) e.altVal.textContent = Math.round(p.altM);
    if (e.aglVal) e.aglVal.textContent = Math.round(p.aglM);
    if (e.hdgVal) e.hdgVal.textContent = `${String(Math.round(p.headingDeg) % 360).padStart(3, "0")}°`;
    const vs = Math.round(p.verticalSpeedMs);
    if (e.vsVal) e.vsVal.textContent = `${vs >= 0 ? "+" : ""}${vs}`;
    if (e.pitchVal) e.pitchVal.textContent = `${Math.round(p.pitchDeg)}°`;
    if (e.rollVal) e.rollVal.textContent = `${Math.round(p.rollDeg)}°`;
    if (e.coordsVal) e.coordsVal.textContent = `${p.latDeg.toFixed(3)}, ${p.lonDeg.toFixed(3)}`;

    if (e.timerVal) {
      const m = Math.floor(p.flightDurationSec / 60);
      const s = Math.floor(p.flightDurationSec % 60);
      e.timerVal.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }

    if (e.sysGear) {
      e.sysGear.textContent = systems.gearDown ? "GEAR DN" : "GEAR UP";
      e.sysGear.classList.toggle("on", systems.gearDown);
    }
    if (e.sysFlaps) {
      const labels = ["FLAP 0", "FLAP 1", "FLAP FULL"];
      e.sysFlaps.textContent = labels[systems.flapsLevel] || "FLAP 0";
      e.sysFlaps.classList.toggle("on", systems.flapsLevel > 0);
    }
    if (e.sysBrake) {
      e.sysBrake.textContent = systems.airbrake ? "AIRBRK ON" : (systems.wheelBrakes ? "BRK ON" : "BRK OFF");
      e.sysBrake.classList.toggle("on", systems.airbrake || systems.wheelBrakes);
    }
    if (e.sysEng) {
      e.sysEng.textContent = systems.engineOn ? "ENG ON" : "ENG OFF";
      e.sysEng.classList.toggle("on", systems.engineOn);
    }
    if (e.sysAssist) {
      e.sysAssist.textContent = systems.flightAssist ? "ASSIST ON" : "ASSIST OFF";
      e.sysAssist.classList.toggle("on", systems.flightAssist);
    }

    const isCockpit = cameraMode === "COCKPIT";
    if (e.fpm) e.fpm.classList.toggle("hidden", !isCockpit);
    if (e.horizonLine) {
      e.horizonLine.classList.toggle("hidden", !isCockpit);
      e.horizonLine.style.transform = `rotate(${-p.rollDeg.toFixed(1)}deg) translateY(${(p.pitchDeg * 1.8).toFixed(1)}px)`;
    }

    if (e.pullUpTag) e.pullUpTag.classList.toggle("hidden", collision.crashed || !systems.pullUpWarning);
    if (e.stallTag) e.stallTag.classList.toggle("hidden", collision.crashed || !systems.stallWarning);
    if (e.overspeedTag) e.overspeedTag.classList.toggle("hidden", collision.crashed || !systems.overspeedWarning);
    if (e.machBanner) e.machBanner.classList.toggle("hidden", performance.now() > this._machBannerUntil);

    if (e.landingBanner) {
      const showLand = collision.lastLandingGrade && (performance.now() - collision.lastLandingTime < 3500);
      e.landingBanner.classList.toggle("hidden", !showLand);
      if (showLand) {
        const g = collision.lastLandingGrade;
        e.landingBanner.textContent = `${g.grade} · ${g.speedKts} KTS · -${g.descentRate.toFixed(1)} m/s`;
      }
    }

    if (e.missionBanner) {
      e.missionBanner.classList.toggle("hidden", !mission.statusText);
      e.missionBanner.textContent = mission.statusText;
    }

    if (e.speedVignette) {
      const vig = systems.afterburner ? 0.72 : Math.max(0, (p.mach - 0.88) * 1.3);
      e.speedVignette.style.opacity = collision.crashed ? "0" : String(Math.min(0.82, vig));
    }

    if (e.compassTrack) {
      const half = e.compassTrack.parentElement.clientWidth / 2;
      const offsetX = half - (p.headingDeg + 360) * COMPASS_PX_PER_DEG;
      e.compassTrack.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;
      const hdgR = Math.round(((p.headingDeg % 360) + 360) % 360) % 360;
      e.compassHeading.textContent = `${String(hdgR).padStart(3, "0")}°`;
      e.compassCardinal.textContent = CARDINAL_NAMES[Math.round(hdgR / 45) % 8];
    }

    if (e.fpsBadge) {
      e.fpsBadge.classList.toggle("hidden", !perf.monitorVisible);
      if (perf.monitorVisible) {
        const st = perf.getStats();
        e.fpsBadge.textContent = `${st.fps} FPS · ${st.frameMs.toFixed(1)}ms · ${st.preset}${st.memMb ? ` · ${st.memMb}MB` : ""}`;
      }
    }

    this._drawRadar(p, mission.getActiveWaypoint());
  }

  _drawRadar(p, wp) {
    const canvas = this.el.radarCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = w / 2 - 4;
    ctx.clearRect(0, 0, w, h);

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(5, 16, 20, 0.88)";
    ctx.fill();
    ctx.strokeStyle = "rgba(77, 255, 184, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.strokeStyle = "rgba(77, 255, 184, 0.16)";
    ctx.lineWidth = 1;
    for (const frac of [0.33, 0.66]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    const northRad = (-p.headingDeg - 90) * DEG2RAD;
    ctx.fillStyle = "#5ce1ff";
    ctx.font = "bold 10px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", cx + Math.cos(northRad) * (r - 10), cy + Math.sin(northRad) * (r - 10));

    const sweep = (performance.now() / 650) % (Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, sweep, sweep + 0.45);
    ctx.closePath();
    ctx.fillStyle = "rgba(77, 255, 184, 0.12)";
    ctx.fill();

    if (
      this.radarHistory.length === 0 ||
      Math.abs(p.lonDeg - this.radarHistory[this.radarHistory.length - 1].lon) > 0.0004 ||
      Math.abs(p.latDeg - this.radarHistory[this.radarHistory.length - 1].lat) > 0.0004
    ) {
      this.radarHistory.push({ lon: p.lonDeg, lat: p.latDeg });
      if (this.radarHistory.length > 36) this.radarHistory.shift();
    }

    const hRad = p.headingDeg * DEG2RAD;
    const cosH = Math.cos(hRad);
    const sinH = Math.sin(hRad);
    const project = (lat, lon) => {
      const dx = (lon - p.lonDeg) * 111000 * Math.cos(p.latDeg * DEG2RAD);
      const dy = (lat - p.latDeg) * 111000;
      return [cx + (dx * cosH - dy * sinH) * 0.01, cy - (dx * sinH + dy * cosH) * 0.01];
    };

    ctx.beginPath();
    this.radarHistory.forEach((pt, i) => {
      const [px, py] = project(pt.lat, pt.lon);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = "rgba(92, 225, 255, 0.55)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    if (wp) {
      const [wx, wy] = project(wp.lat, wp.lon);
      const dx = wx - cx;
      const dy = wy - cy;
      const d = Math.hypot(dx, dy);
      const scale = d > r - 8 ? (r - 8) / d : 1;
      ctx.beginPath();
      ctx.arc(cx + dx * scale, cy + dy * scale, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#ffbe3b";
      ctx.fill();
    }

    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx - 5, cy + 6);
    ctx.lineTo(cx, cy + 3);
    ctx.lineTo(cx + 5, cy + 6);
    ctx.closePath();
    ctx.fillStyle = "#4dffb8";
    ctx.fill();
  }
}
