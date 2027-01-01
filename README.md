# ✈️ flight Simulator

A browser-based 3D fighter jet simulator built with **CesiumJS**, **HTML/CSS/JavaScript**, and a **FastAPI (Python)** backend. Fly over real-world global satellite imagery—including major Indian landmarks and any searched location on Earth—with **zero paid API keys required**.
                     
                      play game here: https://flight-simulator-ktuf.onrender.com
---

## ✨ Features

- **Real-World Free Satellite Imagery (No API Key Required)**
  - **Esri World Imagery** (default high-resolution global satellite)
  - **Sentinel-2 Cloudless** (EOX)
  - **OpenStreetMap** street map layer
  - Instant layer switching via **`M`** or the **`MAP`** button
  - Optional support for **Google Photorealistic 3D Tiles** via `GOOGLE_MAPS_API_KEY`
- **Unified Airspace Search & Presets**
  - Click the `AIRSPACE` box for instant presets or type **any city, landmark, or airport** worldwide (powered by OpenStreetMap Nominatim via `/api/search`)
  - Built-in **India** presets: **Mumbai Marine Drive** *(default)*, **New Delhi (India Gate)**, **Leh / Ladakh (Himalayas)**, **Bengaluru**, **Goa Coastline**, and **Jaipur (Amber Fort)**
  - Global presets: **San Francisco Bay**, **Manhattan (NYC)**, **Tokyo Bay**, **Dubai Marina**, and **Grand Canyon**
- **3D Fighter Jet Model & Flight Physics**
  - Self-contained Blockbench glTF fighter jet (`frontend/plane model/plane/source/model.gltf`) with auto-scaling and procedural fallback (`frontend/assets/jet.glb`)
  - Spring-damped dynamic chase camera (your plane visibly banks, pitches, and accelerates across the horizon)
  - Three camera modes (**`C`**): `CHASE`, `WIDE`, and `COCKPIT` (reticle & horizon lines appear cleanly in `COCKPIT` mode)
  - Live **G-Force**, **Mach**, **AGL**, **V/S**, **throttle**, and **stall warning** physics
  - Ground/water **crash detection** with expanding fireball, smoke, camera shake, **`⚠ PULL UP`** warning, and **`RESPAWN (R)`**
- **Effects, Weapons & Web Audio Sound**
  - Custom **GPU GLSL shader red afterburner flames** with animated **Mach shock diamonds** (`Space`)
  - **Supersonic Mach 1.0 vapor cone** & sonic boom
  - **Wingtip vapor contrails** during high-G turns, afterburner, or high speed
  - **Countermeasure flares** (`F`) and **twin autocannon tracers** (`G`)
  - **Time-of-day / sky lighting** (`T`): `DAY`, `GOLDEN`, `SUNSET`, and `NIGHT`
  - **Tactical circular radar** with heading-up sweep, North marker, and flight path trail
  - Real-time synthesized **Web Audio** sound engine: turbine whine, exhaust rumble, speed-reactive wind, afterburner roar, flare pop, cannon burst, sonic boom, and crash explosion (`U` to mute/unmute)
- **Aviation HUD & Compass**
  - Scrolling top-center **heading compass tape** (`N`, `NE`, `E`, `SE`, `S`, `SW`, `W`, `NW`) with degree ticks and live readout

---

## 🎮 Controls

| Key | Action |
| --- | --- |
| `W` / `S` or `↑` / `↓` | Pitch nose down / up |
| `A` / `D` or `←` / `→` | Roll left / right (banks into turns) |
| `Q` / `E` | Yaw left / right |
| `Shift` / `Ctrl` | Increase / decrease throttle |
| `Space` | Afterburner (Mach shock-diamond flames + boost) |
| `F` | Deploy countermeasure flares |
| `G` | Fire twin autocannon tracers |
| `T` | Cycle sky / time of day (`DAY` / `GOLDEN` / `SUNSET` / `NIGHT`) |
| `M` | Switch free map layer (`SATELLITE` / `SENTINEL-2` / `STREET`) |
| `C` | Cycle camera (`CHASE` / `WIDE` / `COCKPIT`) |
| `U` | Toggle sound (`SFX: ON / OFF`) |
| `P` | Pause / Resume |
| `R` | Reset / Respawn aircraft |

---

## 🛠️ Tech Stack

- **Backend:** Python 3.10+, FastAPI, Uvicorn, python-dotenv, Requests
- **Frontend:** HTML5, CSS3, Vanilla JavaScript, CesiumJS (CDN), Web Audio API
- **3D Assets:** glTF / GLB (`model.gltf` + procedural `jet.glb` generator)
- **Map & Geocoding:** Esri World Imagery, EOX Sentinel-2 Cloudless, OpenStreetMap, Nominatim
- **Hosting:** Render (configured via `render.yaml`, `Procfile`, and `runtime.txt`)

---

## 📁 Project Structure

```text
flight-simulator/
├── backend/
│   └── main.py                  # FastAPI server (/api/health, /api/config, /api/locations, /api/search)
├── frontend/
│   ├── index.html               # App shell, HUD, compass, radar & CesiumJS CDN
│   ├── styles.css               # Tactical HUD, radar, crash overlay & responsive styles
│   ├── app.js                   # Flight physics, cameras, GLSL afterburners, FX & Web Audio
│   ├── assets/
│   │   └── jet.glb              # Procedural stealth fighter jet fallback model
│   └── plane model/
│       └── plane/source/
│           └── model.gltf       # Primary self-contained fighter jet model
├── scripts/
│   └── generate_jet_glb.py      # Pure-Python generator for frontend/assets/jet.glb
├── .env.example                 # Optional Google Photorealistic 3D Tiles API key template
├── Procfile                     # Process command for cloud hosting
├── render.yaml                  # Render Blueprint deployment config
├── requirements.txt             # Python dependencies
└── runtime.txt                  # Python runtime pin for Render
```

---

## 🚀 Run Locally

1. **Clone the repository**
   ```bash
   git clone https://github.com/imrankhanghori/flight-simulator.git
   cd flight-simulator
   ```

2. **Create a virtual environment and install dependencies**
   ```powershell
   python -m venv venv
   .\venv\Scripts\python.exe -m pip install -r requirements.txt
   ```

3. **Start the server**
   ```powershell
   .\venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
   ```

4. **Open in your browser**
   - Visit **http://127.0.0.1:8000**
   - Click anywhere or press any key to unlock browser audio.

*(No `.env` file is required for free satellite imagery and search.)*

---

## ☁️ Deploy on Render

This repository includes [render.yaml](render.yaml), [Procfile](Procfile), and [runtime.txt](runtime.txt) for 1-click deployment:

1. Sign in to [Render](https://render.com) with GitHub.
2. Click **New → Blueprint** and select **`imrankhanghori/flight-simulator`**.
3. Render automatically configures:
   - **Plan:** Free
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
   - **Health Check:** `/api/health`
4. Click **Apply / Deploy**.

> **Optional Google 3D Tiles:** If you later want Google Photorealistic 3D Tiles, copy `.env.example` to `.env` (locally) or set `GOOGLE_MAPS_API_KEY` in Render’s environment variables.

---

## 🔌 API Endpoints

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | Health check (`{"status": "ok", "service": "SkyStrike"}`) |
| `GET /api/config` | Returns map config, preset locations, and active 3D model URL |
| `GET /api/locations` | Lists preset Indian & global flying locations |
| `GET /api/search?q=<place>` | Free geocoding search proxy via OpenStreetMap Nominatim |

---

## Attribution

- **3D Engine:** [CesiumJS](https://cesium.com/platform/cesiumjs/)
- **Satellite & Map Imagery:** Esri World Imagery (Maxar, Earthstar Geographics), Sentinel-2 cloudless by EOX IT Services GmbH, © OpenStreetMap contributors
- **Geocoding:** OpenStreetMap Nominatim
