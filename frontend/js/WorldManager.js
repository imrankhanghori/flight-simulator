export const SKY_MODES = [
  { id: "day", label: "DAY", hour: 12.5, brightness: 1.0 },
  { id: "golden", label: "GOLDEN", hour: 17.6, brightness: 0.92 },
  { id: "sunset", label: "SUNSET", hour: 18.4, brightness: 0.72 },
  { id: "night", label: "NIGHT", hour: 23.0, brightness: 0.35 },
];

export class WorldManager {
  constructor() {
    this.jetModel = null;
    this.isUserGltf = true;
    this.modelYawFix = Cesium.Matrix4.IDENTITY;
    this.skyModeIndex = 0;
    this.afterburnerPrims = [];
    this.vaporConePrim = null;
    this.contrailLeftPts = [];
    this.contrailRightPts = [];
    this.contrailCollection = null;
    this.leftTrailLine = null;
    this.rightTrailLine = null;
    this.fxPoints = null;
    this.flares = [];
    this.tracers = [];
    this.clouds = [];
    this.cloudCollection = null;
    this._flareCooldown = 0;
    this._gunCooldown = 0;
    this._hpr = new Cesium.HeadingPitchRoll();
    this._frame = new Cesium.Matrix4();
    this._localRot = new Cesium.Matrix3();
    this._localScale = new Cesium.Matrix3();
    this._rs = new Cesium.Matrix3();
    this._localMat = new Cesium.Matrix4();
    this._posScratch = new Cesium.Cartesian3();
    this._vecScratch = new Cesium.Cartesian3();
    this._stepScratch = new Cesium.Cartesian3();
  }

  initEffects(viewer) {
    this.contrailCollection = viewer.scene.primitives.add(new Cesium.PolylineCollection());
    this.leftTrailLine = this.contrailCollection.add({
      positions: [],
      width: 3.2,
      material: Cesium.Material.fromType("Color", { color: Cesium.Color.WHITE.withAlpha(0.38) }),
    });
    this.rightTrailLine = this.contrailCollection.add({
      positions: [],
      width: 3.2,
      material: Cesium.Material.fromType("Color", { color: Cesium.Color.WHITE.withAlpha(0.38) }),
    });

    const coneGeom = new Cesium.CylinderGeometry({
      length: 7.4,
      topRadius: 0.25,
      bottomRadius: 6.5,
      slices: 28,
    });
    this.vaporConePrim = viewer.scene.primitives.add(new Cesium.Primitive({
      geometryInstances: new Cesium.GeometryInstance({
        geometry: coneGeom,
        attributes: {
          color: Cesium.ColorGeometryInstanceAttribute.fromColor(Cesium.Color.WHITE.withAlpha(0.28)),
        },
      }),
      appearance: new Cesium.PerInstanceColorAppearance({ translucent: true, flat: true }),
      asynchronous: false,
      show: false,
    }));

    this.fxPoints = viewer.scene.primitives.add(new Cesium.PointPrimitiveCollection());
    this.cloudCollection = viewer.scene.primitives.add(new Cesium.BillboardCollection());
    this._buildCloudTexture();
  }

  _buildCloudTexture() {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(64, 34, 8, 64, 34, 52);
    g.addColorStop(0, "rgba(255,255,255,0.62)");
    g.addColorStop(0.55, "rgba(235,245,255,0.32)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 64);
    this._cloudTex = c;
  }

  populateClouds(centerLat, centerLon, baseAlt, count, weather) {
    if (!this.cloudCollection) return;
    this.cloudCollection.removeAll();
    this.clouds = [];
    const target = Math.floor(count * Math.max(0.25, weather ? weather.cloudCover : 0.25));
    const color = weather && weather.storm
      ? Cesium.Color.fromCssColorString("#7b8896").withAlpha(0.58)
      : Cesium.Color.WHITE.withAlpha(0.52);

    for (let i = 0; i < target; i++) {
      const dLat = (Math.random() - 0.5) * 0.14;
      const dLon = (Math.random() - 0.5) * 0.14;
      const alt = baseAlt + 650 + Math.random() * 900;
      const pos = Cesium.Cartesian3.fromDegrees(centerLon + dLon, centerLat + dLat, alt);
      const b = this.cloudCollection.add({
        position: pos,
        image: this._cloudTex,
        width: 420 + Math.random() * 520,
        height: 150 + Math.random() * 190,
        color,
      });
      this.clouds.push(b);
    }
  }

  applySkyMode(index, viewer, physicsState) {
    this.skyModeIndex = ((index % SKY_MODES.length) + SKY_MODES.length) % SKY_MODES.length;
    const mode = SKY_MODES[this.skyModeIndex];
    if (viewer && physicsState) {
      const utcHour = ((mode.hour - physicsState.lonDeg / 15) % 24 + 24) % 24;
      const hh = Math.floor(utcHour);
      const mm = Math.floor((utcHour - hh) * 60);
      const iso = `2026-06-21T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00Z`;
      viewer.clock.currentTime = Cesium.JulianDate.fromIso8601(iso);
      viewer.scene.globe.enableLighting = mode.id !== "day";
      viewer.scene.skyAtmosphere.brightnessShift = mode.brightness - 1.0;
    }
    return mode;
  }

  cycleSkyMode(viewer, physicsState) {
    return this.applySkyMode(this.skyModeIndex + 1, viewer, physicsState);
  }

  async loadAircraftModel(viewer, aircraftSpec) {
    if (this.jetModel) {
      viewer.scene.primitives.remove(this.jetModel);
      this.jetModel = null;
    }
    const url = aircraftSpec?.url || "/plane%20model/plane/source/model.gltf";
    this.isUserGltf = Boolean(aircraftSpec?.isUserGltf ?? url.includes("model.gltf"));
    this.modelYawFix = this.isUserGltf
      ? Cesium.Matrix4.fromRotationTranslation(Cesium.Matrix3.fromRotationZ(Math.PI))
      : Cesium.Matrix4.IDENTITY;

    this.jetModel = await Cesium.Model.fromGltfAsync({
      url: `${url}?v=9`,
      modelMatrix: Cesium.Matrix4.IDENTITY,
      scale: this.isUserGltf ? 3.8 : 1.0,
      minimumPixelSize: 56,
      maximumScale: 60,
      forwardAxis: Cesium.Axis.Z,
      upAxis: Cesium.Axis.Y,
      shadows: Cesium.ShadowMode.DISABLED,
      imageBasedLighting: new Cesium.ImageBasedLighting({
        imageBasedLightingFactor: new Cesium.Cartesian2(1.25, 1.0),
      }),
    });
    viewer.scene.primitives.add(this.jetModel);

    this.jetModel.readyEvent.addEventListener(() => {
      const radius = this.jetModel.boundingSphere?.radius || 0;
      if (radius > 0.1 && this.isUserGltf) {
        const adjusted = (this.jetModel.scale || 1.0) * (9.5 / radius);
        this.jetModel.scale = Cesium.Math.clamp(adjusted, 0.25, 25);
      }
    });

    try {
      this._createAfterburnerPrimitives(viewer);
    } catch (err) {
      console.warn("Afterburner shader skipped:", err);
    }
  }

  _createAfterburnerMaterial() {
    return new Cesium.Material({
      fabric: {
        type: "RealisticAfterburnerV2",
        uniforms: { time: 0.0, intensity: 1.0 },
        source: `
          czm_material czm_getMaterial(czm_materialInput materialInput) {
            czm_material m = czm_getDefaultMaterial(materialInput);
            vec2 st = materialInput.st;
            float axial = clamp(st.t, 0.0, 1.0);
            float core = 1.0 - axial;
            float wave1 = sin(st.s * 37.699 + time * 20.0) * 0.5 + 0.5;
            float wave2 = sin(st.s * 18.849 - axial * 24.0 - time * 44.0) * 0.5 + 0.5;
            float turb = mix(wave1, wave2, 0.6);
            float diamonds = pow(max(0.0, sin(axial * 28.0 - time * 30.0)), 6.0) * (1.0 - axial * 0.72);
            vec3 colHot = vec3(1.0, 0.96, 0.70);
            vec3 colMid = vec3(1.0, 0.34, 0.04);
            vec3 colRed = vec3(0.95, 0.05, 0.02);
            vec3 flameColor = mix(colRed, colMid, smoothstep(0.05, 0.55, core));
            flameColor = mix(flameColor, colHot, smoothstep(0.60, 0.96, core) + diamonds * 0.65);
            float alpha = pow(core, 0.85) * (0.55 + 0.45 * turb + diamonds * 0.45) * intensity;
            alpha *= smoothstep(0.0, 0.06, axial + 0.04);
            m.diffuse = flameColor;
            m.emission = flameColor * (1.9 + diamonds * 1.5);
            m.alpha = clamp(alpha, 0.0, 0.95);
            return m;
          }
        `,
      },
      translucent: true,
    });
  }

  _createAfterburnerPrimitives(viewer) {
    this.afterburnerPrims.forEach(({ prim }) => viewer.scene.primitives.remove(prim));
    this.afterburnerPrims = [];

    const sides = this.isUserGltf ? [-1.45, 1.45] : [-0.68, 0.68];
    const baseBackX = this.isUserGltf ? -6.9 : -9.4;
    const baseZ = this.isUserGltf ? -0.15 : -0.02;
    const layers = [
      { len: 8.8, radius: 0.72, backExtra: 4.1, intensity: 0.95, speed: 1.0 },
      { len: 5.4, radius: 0.44, backExtra: 2.55, intensity: 1.35, speed: 1.35 },
    ];

    for (const side of sides) {
      for (const layer of layers) {
        const material = this._createAfterburnerMaterial();
        const geom = new Cesium.CylinderGeometry({
          length: layer.len,
          topRadius: 0.06,
          bottomRadius: layer.radius,
          slices: 24,
          vertexFormat: Cesium.MaterialAppearance.MaterialSupport.ALL.vertexFormat,
        });
        const prim = viewer.scene.primitives.add(new Cesium.Primitive({
          geometryInstances: new Cesium.GeometryInstance({ geometry: geom }),
          appearance: new Cesium.MaterialAppearance({
            material,
            translucent: true,
            closed: false,
            faceForward: true,
          }),
          asynchronous: false,
          show: false,
        }));
        this.afterburnerPrims.push({ prim, material, side, baseBackX, baseZ, backExtra: layer.backExtra, speed: layer.speed, intensity: layer.intensity });
      }
    }
  }

  clearTrails() {
    this.contrailLeftPts.length = 0;
    this.contrailRightPts.length = 0;
    if (this.leftTrailLine) this.leftTrailLine.positions = this.contrailLeftPts;
    if (this.rightTrailLine) this.rightTrailLine.positions = this.contrailRightPts;
  }

  deployFlares(physicsState, audio) {
    if (!this.fxPoints || this._flareCooldown > 0) return false;
    this._flareCooldown = 0.85;
    audio?.playFlare();
    this._updateAircraftFrame(physicsState);
    for (const side of [-2.2, 2.2, -1.1, 1.1]) {
      this._posScratch.x = -6.2;
      this._posScratch.y = side;
      this._posScratch.z = -0.6;
      const pos = Cesium.Matrix4.multiplyByPoint(this._frame, this._posScratch, new Cesium.Cartesian3());
      this._vecScratch.x = physicsState.airspeedMs * 0.42;
      this._vecScratch.y = side * 12 + (Math.random() - 0.5) * 8;
      this._vecScratch.z = -14 - Math.random() * 8;
      const vel = Cesium.Matrix4.multiplyByPointAsVector(this._frame, this._vecScratch, new Cesium.Cartesian3());
      const pt = this.fxPoints.add({
        position: pos,
        pixelSize: 11,
        color: Cesium.Color.fromCssColorString("#ffe27a"),
        outlineColor: Cesium.Color.fromCssColorString("#ff6a00"),
        outlineWidth: 3,
      });
      this.flares.push({ pt, pos, vel, life: 2.2, maxLife: 2.2 });
    }
    return true;
  }

  _fireGun(physicsState, audio) {
    if (!this.fxPoints) return;
    this._updateAircraftFrame(physicsState);
    this._posScratch.x = 9.0;
    this._posScratch.y = 0.9;
    this._posScratch.z = -0.15;
    const pos = Cesium.Matrix4.multiplyByPoint(this._frame, this._posScratch, new Cesium.Cartesian3());
    Cesium.Matrix4.multiplyByPointAsVector(this._frame, Cesium.Cartesian3.UNIT_X, this._vecScratch);
    Cesium.Cartesian3.normalize(this._vecScratch, this._vecScratch);
    const vel = Cesium.Cartesian3.multiplyByScalar(this._vecScratch, physicsState.airspeedMs + 950, new Cesium.Cartesian3());
    const pt = this.fxPoints.add({
      position: pos,
      pixelSize: 6,
      color: Cesium.Color.fromCssColorString("#fff2a6"),
    });
    this.tracers.push({ pt, pos, vel, life: 1.2 });
    audio?.playGunShot();
  }

  _updateAircraftFrame(physicsState) {
    this._hpr.heading = (physicsState.headingDeg - 90) * (Math.PI / 180);
    this._hpr.pitch = physicsState.pitchDeg * (Math.PI / 180);
    this._hpr.roll = physicsState.rollDeg * (Math.PI / 180);
    Cesium.Transforms.headingPitchRollToFixedFrame(physicsState.position, this._hpr, undefined, undefined, this._frame);
  }

  update(dt, physicsState, systems, cameraMode, crashed, gunPressed, maxTrailPts, audio) {
    if (!physicsState.position) return;
    this._updateAircraftFrame(physicsState);

    const visibleModel = !crashed && cameraMode !== "COCKPIT" && cameraMode !== "FREE";
    if (this.jetModel) {
      this.jetModel.modelMatrix = Cesium.Matrix4.multiply(this._frame, this.modelYawFix, new Cesium.Matrix4());
      this.jetModel.show = visibleModel;
    }

    const showFlames = visibleModel && systems.afterburner;
    const nowSec = performance.now() / 1000;
    for (let i = 0; i < this.afterburnerPrims.length; i++) {
      const f = this.afterburnerPrims[i];
      f.prim.show = showFlames;
      if (!showFlames) continue;
      f.material.uniforms.time = nowSec * f.speed + i * 0.9;
      f.material.uniforms.intensity = f.intensity * (0.9 + Math.sin(nowSec * 32 + i) * 0.1);
      const flicker = 0.92 + Math.sin(nowSec * 34 * f.speed + i * 1.4) * 0.1 + Math.random() * 0.08;
      const wPulse = 0.95 + Math.sin(nowSec * 44 + i) * 0.06;
      Cesium.Matrix3.fromRotationY(-Math.PI / 2, this._localRot);
      this._vecScratch.x = wPulse;
      this._vecScratch.y = wPulse;
      this._vecScratch.z = flicker;
      Cesium.Matrix3.fromScale(this._vecScratch, this._localScale);
      Cesium.Matrix3.multiply(this._localRot, this._localScale, this._rs);
      this._posScratch.x = f.baseBackX - f.backExtra * flicker;
      this._posScratch.y = f.side;
      this._posScratch.z = f.baseZ;
      Cesium.Matrix4.fromRotationTranslation(this._rs, this._posScratch, this._localMat);
      Cesium.Matrix4.multiply(this._frame, this._localMat, f.prim.modelMatrix);
    }

    if (this.vaporConePrim) {
      const showCone = visibleModel && physicsState.mach >= 0.98 && physicsState.mach <= 1.24;
      this.vaporConePrim.show = showCone;
      if (showCone) {
        Cesium.Matrix3.fromRotationY(Math.PI / 2, this._localRot);
        this._posScratch.x = -0.8;
        this._posScratch.y = 0;
        this._posScratch.z = 0.2;
        Cesium.Matrix4.fromRotationTranslation(this._localRot, this._posScratch, this._localMat);
        Cesium.Matrix4.multiply(this._frame, this._localMat, this.vaporConePrim.modelMatrix);
      }
    }

    const showTrail =
      visibleModel &&
      !physicsState.onGround &&
      (Math.abs(physicsState.rollDeg) > 22 || systems.afterburner || physicsState.mach > 0.85);
    if (showTrail) {
      this._posScratch.x = -2.6;
      this._posScratch.y = 7.6;
      this._posScratch.z = -0.1;
      this.contrailLeftPts.push(Cesium.Matrix4.multiplyByPoint(this._frame, this._posScratch, new Cesium.Cartesian3()));
      this._posScratch.y = -7.6;
      this.contrailRightPts.push(Cesium.Matrix4.multiplyByPoint(this._frame, this._posScratch, new Cesium.Cartesian3()));
      if (this.contrailLeftPts.length > maxTrailPts) this.contrailLeftPts.shift();
      if (this.contrailRightPts.length > maxTrailPts) this.contrailRightPts.shift();
    } else if (this.contrailLeftPts.length > 0) {
      this.contrailLeftPts.shift();
      this.contrailRightPts.shift();
    }
    if (this.leftTrailLine) this.leftTrailLine.positions = this.contrailLeftPts;
    if (this.rightTrailLine) this.rightTrailLine.positions = this.contrailRightPts;

    this._flareCooldown = Math.max(0, this._flareCooldown - dt);
    this._gunCooldown = Math.max(0, this._gunCooldown - dt);
    if (!crashed && gunPressed && this._gunCooldown <= 0) {
      this._fireGun(physicsState, audio);
      this._gunCooldown = 0.085;
    }

    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.fxPoints.remove(f.pt);
        this.flares.splice(i, 1);
        continue;
      }
      Cesium.Cartesian3.multiplyByScalar(f.vel, dt, this._stepScratch);
      Cesium.Cartesian3.add(f.pos, this._stepScratch, f.pos);
      f.pt.position = f.pos;
      const r = f.life / f.maxLife;
      f.pt.pixelSize = 4 + r * 11;
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.fxPoints.remove(t.pt);
        this.tracers.splice(i, 1);
        continue;
      }
      Cesium.Cartesian3.multiplyByScalar(t.vel, dt, this._stepScratch);
      Cesium.Cartesian3.add(t.pos, this._stepScratch, t.pos);
      t.pt.position = t.pos;
    }
  }
}
