const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export class MissionManager {
  constructor() {
    this.mode = "free";
    this.active = false;
    this.waypoints = [];
    this.currentIndex = 0;
    this.entities = [];
    this.elapsedSec = 0;
    this.score = 0;
    this.completed = false;
    this.statusText = "";
  }

  clear(viewer) {
    if (viewer) {
      this.entities.forEach((e) => viewer.entities.remove(e));
    }
    this.entities = [];
    this.waypoints = [];
    this.currentIndex = 0;
    this.elapsedSec = 0;
    this.score = 0;
    this.completed = false;
    this.active = false;
    this.statusText = "";
  }

  startMode(viewer, mode, loc) {
    this.clear(viewer);
    this.mode = mode;
    if (mode === "free") {
      this.statusText = "";
      return;
    }

    const baseLat = loc.lat;
    const baseLon = loc.lon;
    const baseAlt = Math.max((loc.groundAlt || 0) + 320, loc.alt || 420);
    const hdgRad = (loc.heading || 0) * DEG2RAD;
    const count = mode === "timetrial" ? 5 : 4;

    for (let i = 1; i <= count; i++) {
      const distM = i * 1900;
      const weave = i % 2 === 0 ? 420 : -360;
      const dNorth = Math.cos(hdgRad) * distM - Math.sin(hdgRad) * weave;
      const dEast = Math.sin(hdgRad) * distM + Math.cos(hdgRad) * weave;
      const lat = baseLat + dNorth / 111000;
      const lon = baseLon + dEast / (111000 * Math.cos(baseLat * DEG2RAD));
      const alt = baseAlt + (i % 2 === 0 ? 110 : -40);
      this.waypoints.push({
        lat,
        lon,
        alt,
        position: Cesium.Cartesian3.fromDegrees(lon, lat, alt),
        reached: false,
      });

      const entity = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat, alt),
        ellipse: {
          semiMajorAxis: 85,
          semiMinorAxis: 85,
          height: alt,
          material: Cesium.Color.fromCssColorString("#4dffb8").withAlpha(i === 1 ? 0.25 : 0.08),
          outline: true,
          outlineColor: Cesium.Color.fromCssColorString(i === 1 ? "#ffbe3b" : "#4dffb8"),
          outlineWidth: 3,
        },
        label: {
          text: `WP ${i}`,
          font: "bold 13px sans-serif",
          fillColor: Cesium.Color.fromCssColorString("#4dffb8"),
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          pixelOffset: new Cesium.Cartesian2(0, -18),
        },
      });
      this.entities.push(entity);
    }

    this.active = true;
    this.statusText = mode === "landing"
      ? "TOUCHDOWN CHALLENGE"
      : `${mode.toUpperCase()} · WP 1/${this.waypoints.length}`;
  }

  getActiveWaypoint() {
    if (!this.active || this.completed || !this.waypoints[this.currentIndex]) return null;
    return this.waypoints[this.currentIndex];
  }

  update(dt, physicsState) {
    if (!this.active || this.completed) return null;
    this.elapsedSec += dt;

    const wp = this.waypoints[this.currentIndex];
    if (!wp) return null;

    const distM = Cesium.Cartesian3.distance(physicsState.position, wp.position);
    const bearingDeg = this._bearing(physicsState.latDeg, physicsState.lonDeg, wp.lat, wp.lon);

    if (distM < 220) {
      wp.reached = true;
      this.score += 250;
      const doneEntity = this.entities[this.currentIndex];
      if (doneEntity) {
        doneEntity.ellipse.outlineColor = Cesium.Color.fromCssColorString("#5ce1ff");
        doneEntity.ellipse.material = Cesium.Color.fromCssColorString("#5ce1ff").withAlpha(0.06);
      }
      this.currentIndex += 1;
      if (this.currentIndex >= this.waypoints.length) {
        this.completed = true;
        this.score += Math.max(100, Math.round(600 - this.elapsedSec * 4));
        this.statusText = `MISSION COMPLETE · ${this.score} PTS (${this.elapsedSec.toFixed(1)}s)`;
        return { completed: true, score: this.score, elapsedSec: this.elapsedSec };
      }
      const nextEntity = this.entities[this.currentIndex];
      if (nextEntity) {
        nextEntity.ellipse.outlineColor = Cesium.Color.fromCssColorString("#ffbe3b");
      }
      this.statusText = `${this.mode.toUpperCase()} · WP ${this.currentIndex + 1}/${this.waypoints.length} · ${Math.round(distM)}m`;
    } else {
      this.statusText = `${this.mode.toUpperCase()} · WP ${this.currentIndex + 1}/${this.waypoints.length} · ${(distM / 1000).toFixed(1)}km · BRG ${String(Math.round(bearingDeg)).padStart(3, "0")}°`;
    }

    return { distM, bearingDeg };
  }

  _bearing(lat1, lon1, lat2, lon2) {
    const phi1 = lat1 * DEG2RAD;
    const phi2 = lat2 * DEG2RAD;
    const dl = (lon2 - lon1) * DEG2RAD;
    const y = Math.sin(dl) * Math.cos(phi2);
    const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dl);
    return (Math.atan2(y, x) * RAD2DEG + 360) % 360;
  }
}
