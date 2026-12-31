import os
from pathlib import Path
import requests
from dotenv import load_dotenv
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT_DIR / "frontend"

load_dotenv(ROOT_DIR / ".env")

app = FastAPI(title="SkyStrike Flight Simulator API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)

LOCATIONS = [
    {
        "id": "mumbai",
        "name": "Mumbai Marine Drive, India",
        "lon": 72.8235,
        "lat": 18.9438,
        "alt": 380,
        "heading": 190,
    },
    {
        "id": "delhi",
        "name": "New Delhi (India Gate), India",
        "lon": 77.2295,
        "lat": 28.6129,
        "alt": 420,
        "heading": 270,
    },
    {
        "id": "leh-ladakh",
        "name": "Leh / Ladakh (Himalayas), India",
        "lon": 77.5771,
        "lat": 34.1526,
        "alt": 4200,
        "heading": 90,
    },
    {
        "id": "bengaluru",
        "name": "Bengaluru, India",
        "lon": 77.5946,
        "lat": 12.9716,
        "alt": 1250,
        "heading": 45,
    },
    {
        "id": "goa",
        "name": "Goa Coastline, India",
        "lon": 73.7684,
        "lat": 15.5180,
        "alt": 360,
        "heading": 165,
    },
    {
        "id": "jaipur",
        "name": "Jaipur (Amber Fort), India",
        "lon": 75.8513,
        "lat": 26.9855,
        "alt": 820,
        "heading": 210,
    },
    {
        "id": "san-francisco",
        "name": "San Francisco Bay",
        "lon": -122.4783,
        "lat": 37.8199,
        "alt": 420,
        "heading": 165,
    },
    {
        "id": "nyc",
        "name": "Manhattan, NYC",
        "lon": -74.0141,
        "lat": 40.7033,
        "alt": 450,
        "heading": 20,
    },
    {
        "id": "tokyo",
        "name": "Tokyo Bay",
        "lon": 139.7745,
        "lat": 35.6275,
        "alt": 400,
        "heading": 330,
    },
    {
        "id": "dubai",
        "name": "Dubai Marina",
        "lon": 55.1380,
        "lat": 25.0805,
        "alt": 420,
        "heading": 45,
    },
    {
        "id": "grand-canyon",
        "name": "Grand Canyon",
        "lon": -112.1129,
        "lat": 36.1069,
        "alt": 1650,
        "heading": 75,
    },
]


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "SkyStrike"}


@app.get("/api/config")
def get_config():
    raw_key = os.getenv("GOOGLE_MAPS_API_KEY", "").strip()
    is_placeholder = raw_key.lower() in {"", "your_google_maps_api_key_here"}
    api_key = "" if is_placeholder else raw_key

    # Prefer user-supplied model in frontend/plane model/plane/source/model.gltf, else fallback to jet.glb
    user_gltf = FRONTEND_DIR / "plane model" / "plane" / "source" / "model.gltf"
    custom_glb = FRONTEND_DIR / "assets" / "jet.glb"
    if user_gltf.exists():
        model_url = "/plane%20model/plane/source/model.gltf"
    elif custom_glb.exists():
        model_url = "/assets/jet.glb"
    else:
        model_url = None

    return {
        "googleMapsApiKey": api_key,
        "hasApiKey": bool(api_key),
        "defaultLocation": LOCATIONS[0],
        "locations": LOCATIONS,
        "modelUrl": model_url,
    }


@app.get("/api/locations")
def get_locations():
    return {"locations": LOCATIONS}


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
