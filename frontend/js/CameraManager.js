const DEG2RAD = Math.PI / 180;
export const CAMERA_MODES = ["CHASE", "COCKPIT", "CINEMATIC", "WING", "ORBIT", "FREE"];

function shortestAngleDiff(target, current) {
  let diff = ((target - current + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

export class CameraManager {
  constructor() {
    this.modeIndex = 0;
    this.headingDeg = 190;
    this.pitchDeg = 0;
    this.rollDeg = 0;
    this.dist = 31;
    this.height = 7.4;
    this.orbitAngle = 0;
    this.orbitPitch = 0.22;
    this.freeYaw = 0;
    this.freePitch = 0;
    this.initialized = false;
    this._dragging = false;
    this._lastX = 0;
    this._lastY = 0;
    this._hpr = new Cesium.HeadingPitchRoll();
    this._frame = new Cesium.Matrix4();
    this._camOffset = new Cesium.Cartesian3();
    this._targetOffset = new Cesium.Cartesian3();
    this._camPos = new Cesium.Cartesian3();
    this._targetPos = new Cesium.Cartesian3();
    this._dir = new Cesium.Cartesian3();
    this._up = new Cesium.Cartesian3();
    this._carto = new Cesium.Cartographic();
  }

  get mode() {
    return CAMERA_MODES[this.modeIndex];
  }

  attachControls(element) {
    if (!element) return;
    element.addEventListener("pointerdown", (e) => {
      if (this.mode !== "ORBIT" && this.mode !== "FREE") return;
      this._dragging = true;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
    });
    window.addEventListener("pointermove", (e) => {
      if (!this._dragging) return;
      const dx = e.clientX - this._lastX;
      const dy = e.clientY - this._lastY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      if (this.mode === "ORBIT") {
        this.orbitAngle -= dx * 0.008;
        this.orbitPitch = Cesium.Math.clamp(this.orbitPitch + dy * 0.005, -0.35, 1.05);
      } else if (this.mode === "FREE") {
        this.freeYaw -= dx * 0.006;
        this.freePitch = Cesium.Math.clamp(this.freePitch - dy * 0.005, -0.9, 0.9);
      }
    });
    window.addEventListener("pointerup", () => {
      this._dragging = false;
    });
  }

  cycleMode() {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    if (this.mode === "FREE") {
      this.freeYaw = 0;
      this.freePitch = 0;
    }
    return this.mode;
  }

  snapTo(physicsState) {
    this.headingDeg = physicsState.headingDeg;
    this.pitchDeg = physicsState.pitchDeg * 0.65;
    this.rollDeg = physicsState.rollDeg * 0.2;
    this.dist = 31;
    this.height = 7.4;
    this.initialized = true;
  }

  update(dt, viewer, physicsState, systems, collision, weather) {
    if (!viewer || !physicsState.position) return;

    if (collision.crashed && collision.crashPos) {
      const elapsed = (performance.now() - collision.crashTime) / 1000;
      const shake = elapsed < 0.7 ? (1 - elapsed / 0.7) * 5.5 : 0;
      const sx = (Math.random() - 0.5) * shake;
      const sy = (Math.random() - 0.5) * shake;
      Cesium.Cartographic.fromCartesian(collision.crashPos, undefined, this._carto);
      const orbitLon = this._carto.longitude + Math.sin(elapsed * 0.45) * 0.0014;
      const orbitLat = this._carto.latitude - Math.cos(elapsed * 0.45) * 0.0014;
      Cesium.Cartesian3.fromRadians(orbitLon, orbitLat, this._carto.height + 95 + sx, undefined, this._camPos);
      Cesium.Cartesian3.clone(collision.crashPos, this._targetPos);
      this._targetPos.x += sy;
      Cesium.Cartesian3.subtract(this._targetPos, this._camPos, this._dir);
      Cesium.Cartesian3.normalize(this._dir, this._dir);
      Cesium.Cartesian3.normalize(this._camPos, this._up);
      viewer.camera.setView({ destination: this._camPos, orientation: { direction: this._dir, up: this._up } });
      return;
    }

    const stepDt = Math.min(Math.max(dt, 0.001), 0.05);
    const targetFovDeg = 58 + Math.min(18, physicsState.mach * 12) + (systems.afterburner ? 6 : 0);
    if (viewer.camera.frustum && typeof viewer.camera.frustum.fov === "number") {
      const desiredFov = targetFovDeg * DEG2RAD;
      viewer.camera.frustum.fov += (desiredFov - viewer.camera.frustum.fov) * Math.min(1, stepDt * 4.5);
    }

    const turb = (weather ? weather.turbulence : 0) * (physicsState.onGround ? 0.15 : 0.45);
    const abShake = systems.afterburner ? 0.12 : 0;
    const shakeAmp = turb + abShake;
    const shakeX = shakeAmp > 0 ? (Math.random() - 0.5) * shakeAmp : 0;
    const shakeZ = shakeAmp > 0 ? (Math.random() - 0.5) * shakeAmp : 0;

    if (this.mode === "COCKPIT" || this.mode === "WING" || this.mode === "FREE") {
      this._hpr.heading = (physicsState.headingDeg - 90) * DEG2RAD;
      this._hpr.pitch = physicsState.pitchDeg * DEG2RAD;
      this._hpr.roll = physicsState.rollDeg * DEG2RAD;
      Cesium.Transforms.headingPitchRollToFixedFrame(physicsState.position, this._hpr, undefined, undefined, this._frame);

      if (this.mode === "COCKPIT") {
        this._camOffset.x = 4.9;
        this._camOffset.y = shakeX * 0.2;
        this._camOffset.z = 1.48 + shakeZ * 0.2;
        this._targetOffset.x = 240;
        this._targetOffset.y = 0;
        this._targetOffset.z = 1.0;
      } else if (this.mode === "WING") {
        this._camOffset.x = -2.2;
        this._camOffset.y = 9.4;
        this._camOffset.z = 1.65;
        this._targetOffset.x = 8.0;
        this._targetOffset.y = -0.5;
        this._targetOffset.z = 0.0;
      } else {
        this._camOffset.x = 4.5;
        this._camOffset.y = 0;
        this._camOffset.z = 1.6;
        this._targetOffset.x = Math.cos(this.freeYaw) * Math.cos(this.freePitch) * 180;
        this._targetOffset.y = Math.sin(this.freeYaw) * Math.cos(this.freePitch) * 180;
        this._targetOffset.z = Math.sin(this.freePitch) * 180 + 1.4;
      }

      Cesium.Matrix4.multiplyByPoint(this._frame, this._camOffset, this._camPos);
      Cesium.Matrix4.multiplyByPoint(this._frame, this._targetOffset, this._targetPos);
      Cesium.Cartesian3.subtract(this._targetPos, this._camPos, this._dir);
      Cesium.Cartesian3.normalize(this._dir, this._dir);
      Cesium.Matrix4.multiplyByPointAsVector(this._frame, Cesium.Cartesian3.UNIT_Z, this._up);
      Cesium.Cartesian3.normalize(this._up, this._up);
      viewer.camera.setView({ destination: this._camPos, orientation: { direction: this._dir, up: this._up } });
      return;
    }

    if (!this.initialized) this.snapTo(physicsState);

    if (this.mode === "ORBIT") {
      if (!this._dragging) this.orbitAngle += stepDt * 0.25;
      this._hpr.heading = (physicsState.headingDeg - 90) * DEG2RAD;
      this._hpr.pitch = 0;
      this._hpr.roll = 0;
      Cesium.Transforms.headingPitchRollToFixedFrame(physicsState.position, this._hpr, undefined, undefined, this._frame);
      const radius = 32;
      this._camOffset.x = -Math.cos(this.orbitAngle) * Math.cos(this.orbitPitch) * radius;
      this._camOffset.y = Math.sin(this.orbitAngle) * Math.cos(this.orbitPitch) * radius;
      this._camOffset.z = Math.sin(this.orbitPitch) * radius + 3.5;
      this._targetOffset.x = 0;
      this._targetOffset.y = 0;
      this._targetOffset.z = 0;
      Cesium.Matrix4.multiplyByPoint(this._frame, this._camOffset, this._camPos);
      this._preventGroundClip(physicsState.groundAltM);
      Cesium.Matrix4.multiplyByPoint(this._frame, this._targetOffset, this._targetPos);
      Cesium.Cartesian3.subtract(this._targetPos, this._camPos, this._dir);
      Cesium.Cartesian3.normalize(this._dir, this._dir);
      Cesium.Matrix4.multiplyByPointAsVector(this._frame, Cesium.Cartesian3.UNIT_Z, this._up);
      Cesium.Cartesian3.normalize(this._up, this._up);
      viewer.camera.setView({ destination: this._camPos, orientation: { direction: this._dir, up: this._up } });
      return;
    }

    const turnSmooth = 1 - Math.exp(-5.0 * stepDt);
    const pitchSmooth = 1 - Math.exp(-4.8 * stepDt);
    const rollSmooth = 1 - Math.exp(-6.5 * stepDt);
    const distSmooth = 1 - Math.exp(-4.0 * stepDt);

    this.headingDeg = (this.headingDeg + shortestAngleDiff(physicsState.headingDeg, this.headingDeg) * turnSmooth + 360) % 360;
    this.pitchDeg += (physicsState.pitchDeg * 0.68 - this.pitchDeg) * pitchSmooth;
    this.rollDeg += (physicsState.rollDeg * 0.2 - this.rollDeg) * rollSmooth;

    const isCinematic = this.mode === "CINEMATIC";
    const targetDist = isCinematic ? (systems.afterburner ? 58 : 48) : (systems.afterburner ? 38 : 30);
    const targetHeight = isCinematic ? 12.5 : 7.4;
    this.dist += (targetDist - this.dist) * distSmooth;
    this.height += (targetHeight - this.height) * distSmooth;

    this._hpr.heading = (this.headingDeg - 90) * DEG2RAD;
    this._hpr.pitch = this.pitchDeg * DEG2RAD;
    this._hpr.roll = this.rollDeg * DEG2RAD;
    Cesium.Transforms.headingPitchRollToFixedFrame(physicsState.position, this._hpr, undefined, undefined, this._frame);

    const cineOffsetY = isCinematic ? Math.sin(performance.now() * 0.0005) * 14 : 0;
    this._camOffset.x = -this.dist;
    this._camOffset.y = cineOffsetY + shakeX;
    this._camOffset.z = this.height + shakeZ;
    this._targetOffset.x = 22;
    this._targetOffset.y = 0;
    this._targetOffset.z = -0.2;

    Cesium.Matrix4.multiplyByPoint(this._frame, this._camOffset, this._camPos);
    this._preventGroundClip(physicsState.groundAltM);
    Cesium.Matrix4.multiplyByPoint(this._frame, this._targetOffset, this._targetPos);
    Cesium.Cartesian3.subtract(this._targetPos, this._camPos, this._dir);
    Cesium.Cartesian3.normalize(this._dir, this._dir);
    Cesium.Matrix4.multiplyByPointAsVector(this._frame, Cesium.Cartesian3.UNIT_Z, this._up);
    Cesium.Cartesian3.normalize(this._up, this._up);
    viewer.camera.setView({ destination: this._camPos, orientation: { direction: this._dir, up: this._up } });
  }

  _preventGroundClip(groundAltM) {
    Cesium.Cartographic.fromCartesian(this._camPos, undefined, this._carto);
    const minCamAlt = groundAltM + 3.5;
    if (this._carto.height < minCamAlt) {
      this._carto.height = minCamAlt;
      Cesium.Cartesian3.fromRadians(
        this._carto.longitude,
        this._carto.latitude,
        this._carto.height,
        undefined,
        this._camPos
      );
    }
  }
}
