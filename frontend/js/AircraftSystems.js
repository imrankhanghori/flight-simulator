export class AircraftSystems {
  constructor() {
    this.reset(true);
  }

  reset(airborne = true) {
    this.engineOn = true;
    this.rpm = airborne ? 0.72 : 0.24;
    this.throttle = airborne ? 0.65 : 0.0;
    this.afterburner = false;
    this.gearDown = !airborne;
    this.gearDeploy = airborne ? 0 : 1;
    this.flapsLevel = airborne ? 0 : 1;
    this.flapsAngle = airborne ? 0 : 0.5;
    this.airbrake = false;
    this.airbrakeDeploy = 0;
    this.wheelBrakes = !airborne;
    this.flightAssist = true;
    this.fuelCapacityKg = 9400;
    this.fuelKg = 9400;
    this.fuelPct = 100;
    this.stallWarning = false;
    this.overspeedWarning = false;
    this.pullUpWarning = false;
    this.gearWarning = false;
    this.lowFuelWarning = false;
    this.engineSoundTrigger = null;
  }

  configureAircraft(spec) {
    if (!spec) return;
    this.fuelCapacityKg = spec.fuelCapacityKg || 9400;
    this.fuelKg = Math.min(this.fuelKg, this.fuelCapacityKg);
    this.fuelPct = (this.fuelKg / this.fuelCapacityKg) * 100;
  }

  toggleEngine() {
    if (this.fuelKg <= 1 && !this.engineOn) return false;
    this.engineOn = !this.engineOn;
    if (!this.engineOn) this.afterburner = false;
    return this.engineOn;
  }

  toggleGear() {
    this.gearDown = !this.gearDown;
    this.engineSoundTrigger = this.gearDown ? "gear_down" : "gear_up";
    return this.gearDown;
  }

  cycleFlaps() {
    this.flapsLevel = (this.flapsLevel + 1) % 3;
    return this.flapsLevel;
  }

  toggleAirbrake() {
    this.airbrake = !this.airbrake;
    return this.airbrake;
  }

  toggleFlightAssist() {
    this.flightAssist = !this.flightAssist;
    return this.flightAssist;
  }

  update(dt, physicsState, weather) {
    if (this.fuelKg <= 0.1) {
      this.fuelKg = 0;
      this.engineOn = false;
      this.afterburner = false;
    }

    const targetRpm = this.engineOn
      ? 0.22 + this.throttle * 0.78 + (this.afterburner ? 0.18 : 0)
      : 0;
    const spoolRate = this.engineOn ? (this.afterburner ? 2.4 : 1.15) : 0.45;
    this.rpm += (targetRpm - this.rpm) * Math.min(1, spoolRate * dt);

    const targetGear = this.gearDown ? 1 : 0;
    this.gearDeploy += (targetGear - this.gearDeploy) * Math.min(1, 2.2 * dt);

    const targetFlap = this.flapsLevel * 0.5;
    this.flapsAngle += (targetFlap - this.flapsAngle) * Math.min(1, 3.0 * dt);

    const targetBrake = this.airbrake ? 1 : 0;
    this.airbrakeDeploy += (targetBrake - this.airbrakeDeploy) * Math.min(1, 4.0 * dt);

    if (this.engineOn && this.fuelKg > 0) {
      const baseFlow = 0.28;
      const throttleFlow = this.throttle * 1.45;
      const abFlow = this.afterburner ? 4.2 : 0;
      this.fuelKg = Math.max(0, this.fuelKg - (baseFlow + throttleFlow + abFlow) * dt);
    }
    this.fuelPct = (this.fuelKg / Math.max(1, this.fuelCapacityKg)) * 100;

    const airspeedKts = physicsState.airspeedMs * 1.943844;
    const agl = physicsState.aglM;
    this.stallWarning = !physicsState.onGround && physicsState.aoaDeg > 16.5 && airspeedKts > 20;
    this.overspeedWarning = !physicsState.onGround && physicsState.mach > 1.85;
    this.pullUpWarning = !physicsState.onGround && agl < 130 && physicsState.verticalSpeedMs < -8;
    this.gearWarning = !physicsState.onGround && agl < 120 && !this.gearDown && physicsState.verticalSpeedMs < -3;
    this.lowFuelWarning = this.fuelPct < 15;
  }

  consumeSoundTrigger() {
    const t = this.engineSoundTrigger;
    this.engineSoundTrigger = null;
    return t;
  }
}
