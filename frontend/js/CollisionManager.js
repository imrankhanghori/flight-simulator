export class CollisionManager {
  constructor() {
    this.crashed = false;
    this.crashTime = 0;
    this.crashPos = null;
    this.explosionEntity = null;
    this.smokeEntity = null;
    this.landings = 0;
    this.crashes = 0;
    this.lastLandingGrade = null;
    this.lastLandingTime = 0;
    this._prevHeight = null;
  }

  reset(viewer) {
    this.crashed = false;
    this.crashTime = 0;
    this.crashPos = null;
    this._prevHeight = null;
    if (this.explosionEntity && viewer) {
      viewer.entities.remove(this.explosionEntity);
      this.explosionEntity = null;
    }
    if (this.smokeEntity && viewer) {
      viewer.entities.remove(this.smokeEntity);
      this.smokeEntity = null;
    }
  }

  check(viewer, physics, systems, onCrash, onLanding) {
    if (this.crashed) return;
    const s = physics.state;
    const groundY = s.groundAltM;
    const wheelClearance = systems.gearDown ? 2.4 : 0.8;
    const contactAlt = groundY + wheelClearance;

    const crossedGround =
      this._prevHeight !== null && this._prevHeight > contactAlt && s.altM <= contactAlt;
    this._prevHeight = s.altM;

    if (s.onGround) {
      s.altM = contactAlt;
      s.aglM = wheelClearance;
      s.verticalSpeedMs = 0;
      const carto = Cesium.Cartographic.fromCartesian(s.position);
      Cesium.Cartesian3.fromRadians(carto.longitude, carto.latitude, contactAlt, undefined, s.position);
      s.gearCompression = Math.min(1, 0.25 + (systems.wheelBrakes ? 0.22 : 0));
      return;
    }

    if (s.altM <= contactAlt || crossedGround) {
      const descentRate = Math.abs(Math.min(0, s.verticalSpeedMs));
      const bankAbs = Math.abs(s.rollDeg);
      const pitchAbs = Math.abs(s.pitchDeg);
      const gearReady = systems.gearDown && systems.gearDeploy > 0.75;
      const safeLanding = gearReady && descentRate < 11.5 && bankAbs < 18 && pitchAbs < 20;

      if (safeLanding) {
        s.onGround = true;
        s.rollDeg = 0;
        s.pitchDeg = 0.8;
        s.altM = contactAlt;
        s.aglM = wheelClearance;
        s.verticalSpeedMs = 0;
        s.gearCompression = Math.min(1, descentRate / 10);
        const carto = Cesium.Cartographic.fromCartesian(s.position);
        Cesium.Cartesian3.fromRadians(carto.longitude, carto.latitude, contactAlt, undefined, s.position);
        this.landings += 1;

        let grade = "SMOOTH TOUCHDOWN";
        if (descentRate > 7.5) grade = "HARD LANDING";
        else if (descentRate > 4.0) grade = "FIRM LANDING";
        else if (descentRate < 1.8) grade = "BUTTER LANDING";
        this.lastLandingGrade = { grade, descentRate, speedKts: Math.round(s.airspeedMs * 1.943844) };
        this.lastLandingTime = performance.now();
        onLanding?.(this.lastLandingGrade);
      } else {
        this.triggerCrash(viewer, s, onCrash);
      }
    }
  }

  triggerCrash(viewer, s, onCrash) {
    if (this.crashed) return;
    this.crashed = true;
    this.crashes += 1;
    this.crashTime = performance.now();
    const carto = Cesium.Cartographic.fromCartesian(s.position);
    this.crashPos = Cesium.Cartesian3.fromRadians(
      carto.longitude,
      carto.latitude,
      Math.max(s.groundAltM, s.altM)
    );
    const impactSpeedKts = Math.round(s.airspeedMs * 1.943844);
    const impactVs = Math.round(s.verticalSpeedMs);
    s.airspeedMs = 0;
    s.groundSpeedMs = 0;

    const crashStart = this.crashTime;
    const fireballPos = this.crashPos;
    this.explosionEntity = viewer.entities.add({
      position: fireballPos,
      ellipsoid: {
        radii: new Cesium.CallbackProperty(() => {
          const t = Math.min((performance.now() - crashStart) / 1000, 1.8);
          const r = 6 + t * 52;
          return new Cesium.Cartesian3(r, r, r * 0.85);
        }, false),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const t = Math.min((performance.now() - crashStart) / 1000, 1.8);
            const alpha = Math.max(0, 0.96 - t * 0.54);
            const g = Math.max(0.12, 0.72 - t * 0.42);
            return new Cesium.Color(1.0, g, 0.08, alpha);
          }, false)
        ),
      },
    });

    this.smokeEntity = viewer.entities.add({
      position: fireballPos,
      ellipsoid: {
        radii: new Cesium.CallbackProperty(() => {
          const t = Math.min((performance.now() - crashStart) / 1000, 3.4);
          const r = 10 + t * 36;
          return new Cesium.Cartesian3(r, r, r * 1.2);
        }, false),
        material: new Cesium.ColorMaterialProperty(
          new Cesium.CallbackProperty(() => {
            const t = Math.min((performance.now() - crashStart) / 1000, 3.4);
            const alpha = Math.max(0, 0.78 - t * 0.22);
            return new Cesium.Color(0.15, 0.13, 0.12, alpha);
          }, false)
        ),
      },
    });

    onCrash?.({
      speedKts: impactSpeedKts,
      vsMs: impactVs,
      lat: s.latDeg.toFixed(4),
      lon: s.lonDeg.toFixed(4),
      reason: "GROUND IMPACT",
    });
  }
}
