const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const GRAVITY = 9.80665;
const SEA_LEVEL_DENSITY = 1.225;
const FIXED_DT = 1 / 120;

export class FlightPhysics {
  constructor() {
    this.aircraft = {
      id: "su30",
      name: "Strike Fighter",
      massKg: 18400,
      wingAreaM2: 62.0,
      maxThrustN: 175000,
      afterburnerThrustN: 265000,
      maxSpeedMs: 620,
    };

    this._accumulator = 0;
    this._hprScratch = new Cesium.HeadingPitchRoll();
    this._qPitch = new Cesium.Quaternion();
    this._qRoll = new Cesium.Quaternion();
    this._qYaw = new Cesium.Quaternion();
    this._vecScratch = new Cesium.Cartesian3();
    this._dispScratch = new Cesium.Cartesian3();
    this._frameScratch = new Cesium.Matrix4();
    this._cartoScratch = new Cesium.Cartographic();

    this.state = {
      position: null,
      headingDeg: 190,
      pitchDeg: 0,
      rollDeg: 0,
      pitchRate: 0,
      rollRate: 0,
      yawRate: 0,
      orientation: new Cesium.Quaternion(),
      velocityBody: new Cesium.Cartesian3(215, 0, 0),
      airspeedMs: 215,
      groundSpeedMs: 215,
      verticalSpeedMs: 0,
      mach: 0.63,
      aoaDeg: 2.0,
      gForce: 1.0,
      altM: 420,
      aglM: 408,
      groundAltM: 12,
      airDensity: SEA_LEVEL_DENSITY,
      onGround: false,
      stalling: false,
      distanceNm: 0,
      flightDurationSec: 0,
      maxSpeedKts: 418,
      maxAltM: 420,
      maxG: 1.0,
      latDeg: 18.9438,
      lonDeg: 72.8235,
      gearCompression: 0,
    };
  }

  setAircraft(spec) {
    if (!spec) return;
    this.aircraft = { ...this.aircraft, ...spec };
  }

  spawnAt(loc, systems, airborne = true) {
    const groundAlt = Number.isFinite(loc.groundAlt) ? loc.groundAlt : 0;
    const alt = airborne
      ? Math.max(loc.alt ?? groundAlt + 380, groundAlt + 120)
      : groundAlt + 2.4;

    this.state.position = Cesium.Cartesian3.fromDegrees(loc.lon, loc.lat, alt);
    this.state.headingDeg = ((loc.heading ?? 0) % 360 + 360) % 360;
    this.state.pitchDeg = airborne ? 0 : 0.8;
    this.state.rollDeg = 0;
    this.state.pitchRate = 0;
    this.state.rollRate = 0;
    this.state.yawRate = 0;
    this.state.airspeedMs = airborne ? 210 : 0;
    this.state.groundSpeedMs = airborne ? 210 : 0;
    this.state.verticalSpeedMs = 0;
    this.state.aoaDeg = airborne ? 2.1 : 0.8;
    this.state.gForce = 1.0;
    this.state.altM = alt;
    this.state.groundAltM = groundAlt;
    this.state.aglM = Math.max(0, alt - groundAlt);
    this.state.onGround = !airborne;
    this.state.stalling = false;
    this.state.distanceNm = 0;
    this.state.flightDurationSec = 0;
    this.state.maxSpeedKts = airborne ? 408 : 0;
    this.state.maxAltM = alt;
    this.state.maxG = 1.0;
    this.state.latDeg = loc.lat;
    this.state.lonDeg = loc.lon;
    this.state.gearCompression = airborne ? 0 : 0.35;
    this._accumulator = 0;
    this._syncOrientation();

    if (systems) systems.reset(airborne);
  }

  getAirDensity(altM) {
    const h = Math.max(0, Math.min(altM, 30000));
    return SEA_LEVEL_DENSITY * Math.exp(-h / 8500);
  }

  getSpeedOfSound(altM) {
    const t = Math.max(216.65, 288.15 - 0.0065 * Math.min(altM, 11000));
    return Math.sqrt(1.4 * 287.05 * t);
  }

  _syncOrientation() {
    this._hprScratch.heading = (this.state.headingDeg - 90) * DEG2RAD;
    this._hprScratch.pitch = this.state.pitchDeg * DEG2RAD;
    this._hprScratch.roll = this.state.rollDeg * DEG2RAD;
    Cesium.Transforms.headingPitchRollQuaternion(
      this.state.position,
      this._hprScratch,
      undefined,
      undefined,
      this.state.orientation
    );
  }

  step(frameDt, input, systems, weather, groundSampler) {
    this._accumulator += Math.min(frameDt, 0.05);
    let steps = 0;
    while (this._accumulator >= FIXED_DT && steps < 8) {
      this._stepFixed(FIXED_DT, input, systems, weather, groundSampler);
      this._accumulator -= FIXED_DT;
      steps += 1;
    }
  }

  _stepFixed(dt, input, systems, weather, groundSampler) {
    const s = this.state;
    const ac = this.aircraft;
    const totalMass = ac.massKg + systems.fuelKg * 0.65;

    const rho = this.getAirDensity(s.altM);
    const speedOfSound = this.getSpeedOfSound(s.altM);
    s.airDensity = rho;

    const windMs = weather ? weather.windSpeedMs : 0;
    const windDirRad = ((weather ? weather.windDirectionDeg : 0) - s.headingDeg) * DEG2RAD;
    const headwind = windMs * Math.cos(windDirRad);
    const crosswind = windMs * Math.sin(windDirRad);

    const turbStrength = weather ? weather.turbulence : 0;
    const turbPitch = turbStrength > 0 ? Math.sin(s.flightDurationSec * 5.7) * turbStrength * 2.2 : 0;
    const turbRoll = turbStrength > 0 ? Math.cos(s.flightDurationSec * 4.3) * turbStrength * 3.1 : 0;

    if (systems.engineOn && input.throttleDelta !== 0) {
      systems.throttle = Cesium.Math.clamp(systems.throttle + input.throttleDelta * 0.55 * dt, 0, 1);
    } else if (input.throttleDelta !== 0) {
      systems.throttle = Cesium.Math.clamp(systems.throttle + input.throttleDelta * 0.55 * dt, 0, 1);
    }
    systems.afterburner = systems.engineOn && input.afterburner && systems.fuelKg > 1;

    const vAir = Math.max(0, s.airspeedMs);
    const q = 0.5 * rho * vAir * vAir;
    const ctrlAuth = s.onGround
      ? Math.min(1, vAir / 55)
      : Cesium.Math.clamp(0.32 + (vAir / 160) * 0.68, 0.28, 1.15);

    const targetPitchRate = input.pitch * 48 * ctrlAuth + turbPitch;
    const targetRollRate = s.onGround ? 0 : input.roll * 88 * ctrlAuth + turbRoll;
    const groundSteer = s.onGround ? input.yaw * Math.min(1, vAir / 18) * 32 : 0;
    const airYaw = s.onGround ? 0 : input.yaw * 26 * ctrlAuth;
    const bankTurnRate = s.onGround
      ? 0
      : Math.sin(s.rollDeg * DEG2RAD) * Cesium.Math.clamp(vAir / 115, 0.35, 1.4) * 28;

    const inertiaDamp = systems.flightAssist ? 8.5 : 4.2;
    s.pitchRate += (targetPitchRate - s.pitchRate) * Math.min(1, inertiaDamp * dt);
    s.rollRate += (targetRollRate - s.rollRate) * Math.min(1, inertiaDamp * dt);
    s.yawRate += (groundSteer + airYaw + bankTurnRate - s.yawRate) * Math.min(1, 6.5 * dt);

    s.pitchDeg = Cesium.Math.clamp(s.pitchDeg + s.pitchRate * dt, s.onGround ? -1 : -82, 82);
    s.rollDeg = Cesium.Math.clamp(s.rollDeg + s.rollRate * dt, -88, 88);
    s.headingDeg = (s.headingDeg + s.yawRate * dt + 360) % 360;

    if (systems.flightAssist) {
      if (Math.abs(input.roll) < 0.02 && !s.onGround) {
        s.rollDeg *= Math.pow(0.55, dt);
      }
      if (Math.abs(input.pitch) < 0.02 && !s.onGround) {
        s.pitchDeg *= Math.pow(0.88, dt);
      }
    }

    const thrustBase = systems.engineOn
      ? (systems.afterburner ? ac.afterburnerThrustN : ac.maxThrustN * systems.rpm)
      : 0;
    const altitudeThrustFactor = Math.pow(rho / SEA_LEVEL_DENSITY, 0.62);
    const thrustN = thrustBase * altitudeThrustFactor;

    const flapCl = systems.flapsAngle * 0.55;
    const baseAoa = s.onGround
      ? Math.max(0, s.pitchDeg)
      : Cesium.Math.clamp(2.2 + input.pitch * 11.5 + (1 - Math.cos(s.rollDeg * DEG2RAD)) * 4.5, -10, 26);
    s.aoaDeg += (baseAoa - s.aoaDeg) * Math.min(1, 5.2 * dt);

    const stallAngle = 17.5 + systems.flapsAngle * 2.5;
    s.stalling = !s.onGround && vAir > 20 && s.aoaDeg > stallAngle;
    if (s.stalling) {
      s.pitchDeg = Math.max(-45, s.pitchDeg - 22 * dt);
    }

    const cl = s.stalling
      ? 0.55
      : Cesium.Math.clamp(0.095 * s.aoaDeg + flapCl, -0.8, 1.85);
    const liftN = q * ac.wingAreaM2 * cl;

    const cd0 = 0.018 + systems.gearDeploy * 0.024 + systems.flapsAngle * 0.032 + systems.airbrakeDeploy * 0.085;
    const cdInduced = (cl * cl) / (Math.PI * 3.8 * 0.8);
    const dragN = q * ac.wingAreaM2 * (cd0 + cdInduced);

    const gravitySin = GRAVITY * Math.sin(s.pitchDeg * DEG2RAD);
    const wheelBrakeDecel = s.onGround && systems.wheelBrakes ? 14.5 : 0;
    const rollingFriction = s.onGround ? 0.45 : 0;

    let accel = (thrustN - dragN) / totalMass - gravitySin - wheelBrakeDecel - rollingFriction;
    if (s.onGround && thrustN < 4000 && vAir < 2) {
      accel = 0;
      s.airspeedMs = 0;
    }

    s.airspeedMs = Cesium.Math.clamp(s.airspeedMs + accel * dt, 0, ac.maxSpeedMs);
    s.mach = s.airspeedMs / speedOfSound;

    const weightN = totalMass * GRAVITY;
    const rawG = liftN / Math.max(1, weightN);
    s.gForce = s.onGround
      ? 1.0
      : Cesium.Math.clamp(
          Math.max(rawG, 1 / Math.max(0.2, Math.cos(s.rollDeg * DEG2RAD))) + input.pitch * 1.4,
          -3.0,
          9.0
        );

    const gsForward = Math.max(0, s.airspeedMs - headwind * 0.35);
    s.groundSpeedMs = Math.hypot(gsForward, crosswind * 0.25);

    this._hprScratch.heading = (s.headingDeg - 90) * DEG2RAD;
    this._hprScratch.pitch = s.pitchDeg * DEG2RAD;
    this._hprScratch.roll = s.rollDeg * DEG2RAD;
    Cesium.Transforms.headingPitchRollToFixedFrame(
      s.position,
      this._hprScratch,
      undefined,
      undefined,
      this._frameScratch
    );

    Cesium.Matrix4.multiplyByPointAsVector(
      this._frameScratch,
      Cesium.Cartesian3.UNIT_X,
      this._vecScratch
    );
    Cesium.Cartesian3.normalize(this._vecScratch, this._vecScratch);

    const prevAlt = s.altM;
    Cesium.Cartesian3.multiplyByScalar(this._vecScratch, s.groundSpeedMs * dt, this._dispScratch);
    Cesium.Cartesian3.add(s.position, this._dispScratch, s.position);

    if (crosswind !== 0 && !s.onGround) {
      Cesium.Matrix4.multiplyByPointAsVector(
        this._frameScratch,
        Cesium.Cartesian3.UNIT_Y,
        this._vecScratch
      );
      Cesium.Cartesian3.multiplyByScalar(this._vecScratch, crosswind * 0.18 * dt, this._dispScratch);
      Cesium.Cartesian3.add(s.position, this._dispScratch, s.position);
    }

    Cesium.Cartographic.fromCartesian(s.position, undefined, this._cartoScratch);
    s.altM = this._cartoScratch.height;
    s.latDeg = this._cartoScratch.latitude * RAD2DEG;
    s.lonDeg = this._cartoScratch.longitude * RAD2DEG;
    s.groundAltM = groundSampler ? groundSampler(this._cartoScratch) : s.groundAltM;
    s.aglM = Math.max(0, s.altM - s.groundAltM);

    const liftAccel = s.onGround ? 0 : Math.min(0, (liftN - weightN) / totalMass * 0.06);
    if (!s.onGround && liftAccel < -0.05 && s.airspeedMs < 68) {
      this._cartoScratch.height += liftAccel * dt * 8;
      Cesium.Cartesian3.fromRadians(
        this._cartoScratch.longitude,
        this._cartoScratch.latitude,
        this._cartoScratch.height,
        undefined,
        s.position
      );
      s.altM = this._cartoScratch.height;
      s.aglM = Math.max(0, s.altM - s.groundAltM);
    }

    s.verticalSpeedMs = (s.altM - prevAlt) / dt;
    s.flightDurationSec += dt;
    s.distanceNm += (s.groundSpeedMs * dt) / 1852;
    const kts = s.airspeedMs * 1.943844;
    if (kts > s.maxSpeedKts) s.maxSpeedKts = kts;
    if (s.altM > s.maxAltM) s.maxAltM = s.altM;
    if (s.gForce > s.maxG) s.maxG = s.gForce;

    if (s.onGround && s.airspeedMs > 68 && (input.pitch > 0.15 || s.pitchDeg > 6)) {
      s.onGround = false;
      s.gearCompression = 0;
    }

    this._syncOrientation();
  }
}
