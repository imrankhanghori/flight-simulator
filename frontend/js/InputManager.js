export const DEFAULT_BINDINGS = {
  pitchDown: "KeyW",
  pitchUp: "KeyS",
  rollLeft: "KeyA",
  rollRight: "KeyD",
  yawLeft: "KeyQ",
  yawRight: "KeyE",
  throttleUp: "ShiftLeft",
  throttleDown: "ControlLeft",
  afterburner: "Space",
  gear: "KeyL",
  flaps: "KeyV",
  airbrake: "KeyB",
  brakes: "KeyZ",
  engine: "KeyI",
  camera: "KeyC",
  sky: "KeyT",
  weather: "KeyY",
  map: "KeyM",
  sound: "KeyU",
  flare: "KeyF",
  gun: "KeyG",
  pause: "KeyP",
  reset: "KeyR",
  mouseFlight: "KeyX",
  assist: "KeyH",
};

export class InputManager {
  constructor(onAction, savedBindings = null) {
    this.onAction = onAction;
    this.bindings = { ...DEFAULT_BINDINGS, ...(savedBindings || {}) };
    this.keys = new Set();
    this.sensitivity = 1.0;
    this.mouseFlight = false;
    this.mousePitch = 0;
    this.mouseRoll = 0;
    this.touch = {
      pitch: 0,
      roll: 0,
      throttleUp: false,
      throttleDown: false,
      afterburner: false,
    };
    this.state = {
      pitch: 0,
      roll: 0,
      yaw: 0,
      throttleDelta: 0,
      afterburner: false,
      brakes: false,
      gun: false,
    };
    this._bindEvents();
  }

  _isTyping() {
    const el = document.activeElement;
    return el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
  }

  _bindEvents() {
    window.addEventListener("keydown", (e) => {
      if (this._isTyping()) {
        if (e.code === "Escape") this.onAction?.("escapeSearch");
        return;
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
      if (e.repeat) return;

      this.onAction?.("unlockAudio");
      const b = this.bindings;
      if (e.code === b.camera) this.onAction?.("camera");
      else if (e.code === b.map) this.onAction?.("map");
      else if (e.code === b.sky) this.onAction?.("sky");
      else if (e.code === b.weather) this.onAction?.("weather");
      else if (e.code === b.sound) this.onAction?.("sound");
      else if (e.code === b.gear) this.onAction?.("gear");
      else if (e.code === b.flaps) this.onAction?.("flaps");
      else if (e.code === b.airbrake) this.onAction?.("airbrake");
      else if (e.code === b.engine) this.onAction?.("engine");
      else if (e.code === b.flare) this.onAction?.("flare");
      else if (e.code === b.pause) this.onAction?.("pause");
      else if (e.code === b.reset) this.onAction?.("reset");
      else if (e.code === b.assist) this.onAction?.("assist");
      else if (e.code === b.mouseFlight) {
        this.mouseFlight = !this.mouseFlight;
        if (!this.mouseFlight) {
          this.mousePitch = 0;
          this.mouseRoll = 0;
        }
        this.onAction?.("mouseFlight", this.mouseFlight);
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener("mousemove", (e) => {
      if (!this.mouseFlight || this._isTyping()) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      this.mouseRoll = Math.abs(nx) < 0.06 ? 0 : Math.max(-1, Math.min(1, nx));
      this.mousePitch = Math.abs(ny) < 0.06 ? 0 : Math.max(-1, Math.min(1, ny));
    });

    window.addEventListener("pointerdown", () => {
      this.onAction?.("unlockAudio");
    });
  }

  initTouch(zone, knob, btnUp, btnDown, btnAb, btnGear, btnFlr, btnGun) {
    if (!zone || !knob) return;
    let activeId = null;
    const maxR = 38;
    const setKnob = (dx, dy) => {
      knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    };
    const reset = () => {
      activeId = null;
      this.touch.pitch = 0;
      this.touch.roll = 0;
      setKnob(0, 0);
    };
    const update = (e) => {
      const rect = zone.querySelector(".joystick-base").getBoundingClientRect();
      let dx = e.clientX - (rect.left + rect.width / 2);
      let dy = e.clientY - (rect.top + rect.height / 2);
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      setKnob(dx, dy);
      this.touch.roll = dx / maxR;
      this.touch.pitch = dy / maxR;
    };

    zone.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.onAction?.("unlockAudio");
      activeId = e.pointerId;
      zone.setPointerCapture?.(e.pointerId);
      update(e);
    });
    zone.addEventListener("pointermove", (e) => {
      if (e.pointerId !== activeId) return;
      e.preventDefault();
      update(e);
    });
    zone.addEventListener("pointerup", (e) => {
      if (e.pointerId === activeId) reset();
    });
    zone.addEventListener("pointercancel", reset);

    const bindHold = (btn, key) => {
      if (!btn) return;
      const on = (e) => {
        e.preventDefault();
        this.onAction?.("unlockAudio");
        this.touch[key] = true;
        btn.classList.add("active");
      };
      const off = () => {
        this.touch[key] = false;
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

    btnGear?.addEventListener("click", () => this.onAction?.("gear"));
    btnFlr?.addEventListener("click", () => this.onAction?.("flare"));
  }

  sample(dt) {
    const b = this.bindings;
    let rawPitch =
      (this.keys.has(b.pitchUp) || this.keys.has("ArrowDown") ? 1 : 0) -
      (this.keys.has(b.pitchDown) || this.keys.has("ArrowUp") ? 1 : 0);
    let rawRoll =
      (this.keys.has(b.rollRight) || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has(b.rollLeft) || this.keys.has("ArrowLeft") ? 1 : 0);
    let rawYaw =
      (this.keys.has(b.yawRight) ? 1 : 0) - (this.keys.has(b.yawLeft) ? 1 : 0);

    let gpThr = 0;
    let gpAb = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[0];
    if (pad) {
      const dead = (v) => (Math.abs(v) < 0.08 ? 0 : v);
      rawRoll += dead(pad.axes[0] || 0);
      rawPitch += dead(pad.axes[1] || 0);
      rawYaw += dead(pad.axes[2] || 0);
      gpThr = (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0);
      gpAb = Boolean(pad.buttons[0]?.pressed);
    }

    if (this.mouseFlight) {
      rawPitch += this.mousePitch;
      rawRoll += this.mouseRoll;
    }

    rawPitch = Math.max(-1, Math.min(1, (rawPitch + this.touch.pitch) * this.sensitivity));
    rawRoll = Math.max(-1, Math.min(1, (rawRoll + this.touch.roll) * this.sensitivity));
    rawYaw = Math.max(-1, Math.min(1, rawYaw * this.sensitivity));

    const smooth = Math.min(1, dt * 11);
    this.state.pitch += (rawPitch - this.state.pitch) * smooth;
    this.state.roll += (rawRoll - this.state.roll) * smooth;
    this.state.yaw += (rawYaw - this.state.yaw) * smooth;

    const thrUp = this.keys.has(b.throttleUp) || this.keys.has("ShiftRight") || this.touch.throttleUp ? 1 : 0;
    const thrDn = this.keys.has(b.throttleDown) || this.keys.has("ControlRight") || this.touch.throttleDown ? 1 : 0;
    this.state.throttleDelta = thrUp - thrDn + gpThr;
    this.state.afterburner = this.keys.has(b.afterburner) || this.touch.afterburner || gpAb;
    this.state.brakes = this.keys.has(b.brakes);
    this.state.gun = this.keys.has(b.gun) || Boolean(this.touch.gun);
    return this.state;
  }
}
