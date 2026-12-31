import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

import requests
from dotenv import load_dotenv
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT_DIR / "frontend"
DATA_DIR = ROOT_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
HISTORY_FILE = DATA_DIR / "flight_history.json"
STATE_FILE = DATA_DIR / "saved_flight.json"

load_dotenv(ROOT_DIR / ".env")

app = FastAPI(title="flight-simulator API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)

LOCATIONS = [
    {
        "id": "mumbai",
        "name": "Mumbai Marine Drive, India",
        "airport": "VABB (Chhatrapati Shivaji Maharaj Intl)",
        "lon": 72.8235,
        "lat": 18.9438,
        "alt": 420,
        "heading": 190,
        "groundAlt": 12,
        "isAirport": False,
    },
    {
        "id": "vabb",
        "name": "Mumbai Airport (VABB), India",
        "airport": "RWY 27 · 3,448m",
        "lon": 72.8856,
        "lat": 19.0896,
        "alt": 18,
        "heading": 272,
        "groundAlt": 12,
        "isAirport": True,
        "runwayHeading": 272,
        "runwayLength": 3448,
    },
    {
        "id": "vidp",
        "name": "Delhi Airport (VIDP), India",
        "airport": "RWY 28 · 3,810m",
        "lon": 77.1255,
        "lat": 28.5562,
        "alt": 244,
        "heading": 282,
        "groundAlt": 237,
        "isAirport": True,
        "runwayHeading": 282,
        "runwayLength": 3810,
    },
    {
        "id": "delhi",
        "name": "New Delhi (India Gate), India",
        "lon": 77.2295,
        "lat": 28.6129,
        "alt": 520,
        "heading": 270,
        "groundAlt": 216,
    },
    {
        "id": "leh-ladakh",
        "name": "Leh / Ladakh (Himalayas), India",
        "lon": 77.5771,
        "lat": 34.1526,
        "alt": 4200,
        "heading": 90,
        "groundAlt": 3256,
    },
    {
        "id": "vobl",
        "name": "Bengaluru Airport (VOBL), India",
        "airport": "RWY 27 · 4,000m",
        "lon": 77.7282,
        "lat": 13.1986,
        "alt": 920,
        "heading": 270,
        "groundAlt": 914,
        "isAirport": True,
        "runwayHeading": 270,
        "runwayLength": 4000,
    },
    {
        "id": "bengaluru",
        "name": "Bengaluru, India",
        "lon": 77.5946,
        "lat": 12.9716,
        "alt": 1320,
        "heading": 45,
        "groundAlt": 920,
    },
    {
        "id": "goa",
        "name": "Goa Coastline, India",
        "lon": 73.7684,
        "lat": 15.5180,
        "alt": 380,
        "heading": 165,
        "groundAlt": 5,
    },
    {
        "id": "jaipur",
        "name": "Jaipur (Amber Fort), India",
        "lon": 75.8513,
        "lat": 26.9855,
        "alt": 880,
        "heading": 210,
        "groundAlt": 431,
    },
    {
        "id": "san-francisco",
        "name": "San Francisco Bay",
        "lon": -122.4783,
        "lat": 37.8199,
        "alt": 450,
        "heading": 165,
        "groundAlt": 0,
    },
    {
        "id": "ksfo",
        "name": "San Francisco Intl (KSFO)",
        "airport": "RWY 28L · 3,470m",
        "lon": -122.3568,
        "lat": 37.6140,
        "alt": 10,
        "heading": 284,
        "groundAlt": 4,
        "isAirport": True,
        "runwayHeading": 284,
        "runwayLength": 3470,
    },
    {
        "id": "nyc",
        "name": "Manhattan, NYC",
        "lon": -74.0141,
        "lat": 40.7033,
        "alt": 480,
        "heading": 20,
        "groundAlt": 10,
    },
    {
        "id": "tokyo",
        "name": "Tokyo Bay",
        "lon": 139.7745,
        "lat": 35.6275,
        "alt": 420,
        "heading": 330,
        "groundAlt": 0,
    },
    {
        "id": "dubai",
        "name": "Dubai Marina",
        "lon": 55.1380,
        "lat": 25.0805,
        "alt": 440,
        "heading": 45,
        "groundAlt": 5,
    },
    {
        "id": "grand-canyon",
        "name": "Grand Canyon",
        "lon": -112.1129,
        "lat": 36.1069,
        "alt": 1850,
        "heading": 75,
        "groundAlt": 1200,
    },
]


class FlightRecord(BaseModel):
    location: str = "Unknown"
    aircraft: str = "Su-30 / F-15"
    durationSec: float = 0
    distanceNm: float = 0
    maxSpeedKts: float = 0
    maxAltM: float = 0
    maxG: float = 1.0
    landings: int = 0
    crashes: int = 0
    score: int = 0
    mode: str = "free"
    timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class SavedStatePayload(BaseModel):
    data: Dict[str, Any]


def _read_json(path: Path, default: Any) -> Any:
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


def _write_json(path: Path, payload: Any) -> bool:
    try:
        path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        return True
    except Exception:
        return False


def _available_aircraft() -> List[Dict[str, Any]]:
    aircraft: List[Dict[str, Any]] = []
    user_gltf = FRONTEND_DIR / "plane model" / "plane" / "source" / "model.gltf"
    custom_glb = FRONTEND_DIR / "assets" / "jet.glb"
    if user_gltf.exists():
        aircraft.append({
            "id": "su30",
            "name": "Strike Fighter (Custom glTF)",
            "url": "/plane%20model/plane/source/model.gltf",
            "isUserGltf": True,
            "massKg": 18400,
            "wingAreaM2": 62.0,
            "maxThrustN": 175000,
            "afterburnerThrustN": 265000,
            "fuelCapacityKg": 9400,
            "maxSpeedMs": 620,
        })
    if custom_glb.exists():
        aircraft.append({
            "id": "stealth",
            "name": "Stealth Interceptor (GLB)",
            "url": "/assets/jet.glb",
            "isUserGltf": False,
            "massKg": 19700,
            "wingAreaM2": 78.0,
            "maxThrustN": 210000,
            "afterburnerThrustN": 310000,
            "fuelCapacityKg": 8200,
            "maxSpeedMs": 680,
        })
    return aircraft


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "flight-simulator", "version": "2.0.0"}


@app.get("/api/config")
def get_config():
    raw_key = os.getenv("GOOGLE_MAPS_API_KEY", "").strip()
    is_placeholder = raw_key.lower() in {"", "your_google_maps_api_key_here"}
    api_key = "" if is_placeholder else raw_key
    aircraft = _available_aircraft()
    model_url = aircraft[0]["url"] if aircraft else None

    return {
        "googleMapsApiKey": api_key,
        "hasApiKey": bool(api_key),
        "defaultLocation": LOCATIONS[0],
        "locations": LOCATIONS,
        "aircraft": aircraft,
        "modelUrl": model_url,
    }


@app.get("/api/locations")
def get_locations():
    return {"locations": LOCATIONS}


@app.get("/api/weather")
def get_live_weather(lat: float = Query(..., ge=-90, le=90), lon: float = Query(..., ge=-180, le=180)):
    try:
        resp = requests.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": round(lat, 4),
                "longitude": round(lon, 4),
                "current": "temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,visibility",
            },
            headers={"User-Agent": "SkyStrikeFlightSimulator/2.0 (https://github.com/imrankhanghori/flight-simulator)"},
            timeout=6,
        )
        resp.raise_for_status()
        current = (resp.json() or {}).get("current") or {}
        code = int(current.get("weather_code") or 0)
        if code in {95, 96, 99}:
            condition = "stormy"
        elif code in {51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82}:
            condition = "rainy"
        elif code in {2, 3, 45, 48} or float(current.get("cloud_cover") or 0) > 45:
            condition = "cloudy"
        else:
            condition = "clear"

        wind_kmh = float(current.get("wind_speed_10m") or 0)
        return {
            "available": True,
            "condition": condition,
            "temperatureC": float(current.get("temperature_2m") or 22),
            "cloudCover": float(current.get("cloud_cover") or 0),
            "precipitationMm": float(current.get("precipitation") or 0),
            "windSpeedMs": round(wind_kmh / 3.6, 2),
            "windDirectionDeg": float(current.get("wind_direction_10m") or 0),
            "visibilityM": float(current.get("visibility") or 18000),
            "weatherCode": code,
        }
    except Exception as exc:
        return {"available": False, "condition": "clear", "error": str(exc)}


@app.get("/api/history")
def get_history():
    records = _read_json(HISTORY_FILE, [])
    if not isinstance(records, list):
        records = []
    return {"history": records[:50]}


@app.post("/api/history")
def save_history(record: FlightRecord):
    records = _read_json(HISTORY_FILE, [])
    if not isinstance(records, list):
        records = []
    records.insert(0, record.model_dump())
    records = records[:50]
    ok = _write_json(HISTORY_FILE, records)
    return {"ok": ok, "count": len(records)}


@app.delete("/api/history")
def clear_history():
    ok = _write_json(HISTORY_FILE, [])
    return {"ok": ok}


@app.get("/api/state")
def get_saved_state():
    data = _read_json(STATE_FILE, None)
    return {"saved": data is not None, "data": data}


@app.post("/api/state")
def save_flight_state(payload: SavedStatePayload):
    ok = _write_json(STATE_FILE, payload.data)
    return {"ok": ok}


@app.get("/api/search")
def search_places(q: str = Query(..., min_length=2, max_length=120)):
    """Search any real-world city, town, village, or landmark using free geocoding APIs."""
    query = q.strip()
    if len(query) < 2:
        return {"results": []}

    headers = {"User-Agent": "SkyStrikeFlightSimulator/1.0 (https://github.com/imrankhanghori/flight-simulator)"}
    errors = []

    # 1. Photon (Komoot) — fast OSM-based autocomplete, cloud-friendly
    try:
        resp = requests.get(
            "https://photon.komoot.io/api/",
            params={"q": query, "limit": 6},
            headers=headers,
            timeout=6,
        )
        resp.raise_for_status()
        data = resp.json()
        features = data.get("features") or []
        results = []
        for idx, feat in enumerate(features):
            coords = (feat.get("geometry") or {}).get("coordinates") or []
            if len(coords) < 2:
                continue
            lon, lat = float(coords[0]), float(coords[1])
            props = feat.get("properties") or {}
            name = props.get("name") or query
            parts = [p for p in [name, props.get("county"), props.get("state"), props.get("country")] if p]
            display_name = ", ".join(dict.fromkeys(parts))
            results.append({
                "id": f"photon-{props.get('osm_id', idx)}",
                "name": name,
                "displayName": display_name,
                "lat": lat,
                "lon": lon,
                "alt": 550,
                "heading": 0,
            })
        if results:
            return {"results": results, "source": "photon"}
    except Exception as exc:
        errors.append(f"photon: {exc}")

    # 2. Open-Meteo Geocoding — ultra-fast global city/town/village fallback
    try:
        resp = requests.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={"name": query, "count": 6, "format": "json"},
            headers=headers,
            timeout=6,
        )
        resp.raise_for_status()
        data = resp.json()
        items = data.get("results") or []
        results = []
        for idx, item in enumerate(items):
            name = item.get("name") or query
            parts = [p for p in [name, item.get("admin2"), item.get("admin1"), item.get("country")] if p]
            display_name = ", ".join(dict.fromkeys(parts))
            elev = float(item.get("elevation") or 0)
            results.append({
                "id": f"meteo-{item.get('id', idx)}",
                "name": name,
                "displayName": display_name,
                "lat": float(item["latitude"]),
                "lon": float(item["longitude"]),
                "alt": max(550, int(elev + 420)),
                "heading": 0,
            })
        if results:
            return {"results": results, "source": "open-meteo"}
    except Exception as exc:
        errors.append(f"open-meteo: {exc}")

    # 3. Nominatim fallback (may rate-limit shared cloud IPs)
    try:
        resp = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": query, "format": "jsonv2", "limit": 6, "addressdetails": 0},
            headers=headers,
            timeout=6,
        )
        resp.raise_for_status()
        items = resp.json()
        if isinstance(items, list):
            results = []
            for idx, item in enumerate(items):
                try:
                    lat = float(item["lat"])
                    lon = float(item["lon"])
                except (KeyError, ValueError, TypeError):
                    continue
                display_name = item.get("display_name", query)
                short_name = item.get("name") or display_name.split(",")[0].strip()
                results.append({
                    "id": f"osm-{item.get('place_id', idx)}",
                    "name": short_name,
                    "displayName": display_name,
                    "lat": lat,
                    "lon": lon,
                    "alt": 550,
                    "heading": 0,
                })
            if results:
                return {"results": results, "source": "nominatim"}
    except Exception as exc:
        errors.append(f"nominatim: {exc}")

    return {"results": [], "error": "; ".join(errors) if errors else None}


app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("backend.main:app", host="0.0.0.0", port=port)
