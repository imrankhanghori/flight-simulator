# ✈️ flight-simulator — 3D Open-World Fighter Jet Simulator (v2.0)

A modular, browser-based 3D open-world fighter jet simulator built with **CesiumJS**, native **ES Modules**, and **FastAPI (Python)**. Fly over real-world satellite imagery across India and the globe with zero paid API keys required.

---

## ✨ Architecture (`frontend/js/`)

| Module | Responsibility |
| --- | --- |
| `AircraftController.js` | Main fixed-timestep loop, UI wiring, search, save/load |
| `FlightPhysics.js` | 120 Hz fixed-timestep 6DOF quaternion aerodynamics (lift, drag, thrust, gravity, AoA, air density vs altitude, stall/recovery, G-force, fuel burn, wind/turbulence, ground roll/braking) |
| `AircraftSystems.js` | Engine on/off & RPM spool, throttle, afterburner, landing gear, flaps, airbrakes, wheel brakes, fuel, flight assist, warnings |
| `InputManager.js` | Keyboard, mouse-flight toggle (`X`), Gamepad API, mobile touch joystick/buttons, input smoothing & sensitivity |
| `WorldManager.js` | Aircraft glTF/GLB loader, GLSL red Mach-diamond afterburner shader, supersonic vapor cone, contrails, flares, autocannon tracers, clouds & sky lighting |
| `TerrainManager.js` | Esri World Imagery, Sentinel-2 Cloudless, OpenStreetMap, optional Google Photorealistic 3D Tiles, adaptive SSE & ground height sampling |
| `WeatherManager.js` | Clear / Cloudy / Rainy / Stormy presets, rain & lightning canvas overlay, turbulence, wind & live Open-Meteo weather (`/api/weather`) |
| `CollisionManager.js` | Continuous terrain collision check, landing gear clearance, soft/hard/butter landing evaluation, crash fireball, smoke & respawn |
| `CameraManager.js` | 6 smooth damped cameras (`CHASE`, `COCKPIT`, `CINEMATIC`, `WING`, `ORBIT`, `FREE`), speed-dependent FOV, turbulence shake & ground-clip prevention |
| `AudioManager.js` | Web Audio engine/RPM, wind, afterburner, landing gear servo, runway rolling noise, rain, thunder, stall/pull-up beeps, sonic boom, flares, cannon, crash boom & independent volume mixer |
| `MissionManager.js` | Free Flight, Checkpoint Rings, Time Trial, Touchdown Challenge, live waypoint bearing & scoring |
| `HUDManager.js` | Transparent aviation HUD (IAS, GS, MSL, AGL, V/S, Mach, AoA, G-force, Fuel, Throttle, Lat/Lon, Gear/Flaps/Brake/Engine/Assist pills, compass tape, artificial horizon, radar & tutorial) |
| `PerformanceManager.js` | Low / Medium / High (RTX 3050 tuned) / Ultra presets, adaptive screen-space error & optional FPS monitor |
| `SaveManager.js` | `localStorage` + FastAPI persistence for settings, flight state & flight history |

---

## 🎮 Controls

| Key | Action |
| --- | --- |
| `W` / `S` or `↑` / `↓` | Pitch |
| `A` / `D` or `←` / `→` | Roll (coordinated bank turns) |
| `Q` / `E` | Yaw / ground steering |
| `Shift` / `Ctrl` | Throttle up / down |
| `Space` | Afterburner (GLSL Mach-diamond flames) |
| `L` | Landing gear toggle |
| `V` | Cycle flaps (`0 / 1 / FULL`) |
| `B` | Airbrake toggle |
| `Z` | Wheel brakes |
| `I` | Engine startup / shutdown |
| `H` | Flight assist toggle |
| `X` | Mouse flight toggle |
| `F` / `G` | Countermeasure flares / Twin autocannon |
| `T` / `Y` | Cycle sky (`DAY / GOLDEN / SUNSET / NIGHT`) / Weather |
| `M` / `C` / `U` | Map layer / 6 cameras / Mute audio |
| `P` / `R` | Pause / Reset & Respawn |

Mobile & tablet devices automatically display a **virtual touch flight stick** and **`G` / `FLR` / `GUN` / `+` / `−` / `A/B`** thumb buttons.

---

## 🔌 Backend API (`backend/main.py`)

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | Health check |
| `GET /api/config` | Aircraft specs, 15 airports & global presets, map config |
| `GET /api/search?q=<place>` | Cloud-friendly free search (`Photon` → `Open-Meteo` → `Nominatim`) |
| `GET /api/weather?lat=<lat>&lon=<lon>` | Live weather via Open-Meteo with graceful fallback |
| `GET / POST / DELETE /api/history` | Persistent flight log history |
| `GET / POST /api/state` | Save / resume flight position, throttle & fuel |

---

## 📝 Limitations & Fallbacks

- **JSBSim:** Not bundled in browser builds to avoid C++/WASM build complexity on free hosting; replaced with a client-side 120 Hz fixed-timestep 6DOF quaternion aerodynamic model.
- **3D Buildings & High-Res DEM Terrain:** Google Photorealistic 3D Tiles requires a paid API key. Without `GOOGLE_MAPS_API_KEY`, the app uses free Esri World Imagery / Sentinel-2 / OpenStreetMap with safe elevation fallback (`groundAlt`).
- **Live Weather:** Uses free Open-Meteo; falls back silently to local presets if unreachable.

---

## 🚀 Run Locally & Deploy

```powershell
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

Render deploys automatically from `main` via [render.yaml](render.yaml), [Procfile](Procfile), and [runtime.txt](runtime.txt).
