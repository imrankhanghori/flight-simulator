import os
import asyncio
import json
import secrets
import time
from pathlib import Path
from typing import Dict
import requests
from dotenv import load_dotenv
from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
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


DEFAULT_SESSION_ID = f"FS-{secrets.randbelow(9000) + 1000}"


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
        "defaultSessionId": DEFAULT_SESSION_ID,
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


# Single global multiplayer server: all players share the same room
GLOBAL_ROOM_ID = "GLOBAL"
ROOMS: Dict[str, Dict[str, dict]] = {GLOBAL_ROOM_ID: {}}
SPAWN_SLOT_COUNTER = 0


async def _broadcast_room(session_id: str, message: dict, exclude_id: str = ""):
    room = ROOMS.get(session_id)
    if not room:
        return
    payload = json.dumps(message, separators=(",", ":"))
    targets = [(pid, info["ws"]) for pid, info in list(room.items()) if pid != exclude_id]
    if not targets:
        return

    async def _send_one(pid, ws):
        try:
            await asyncio.wait_for(ws.send_text(payload), timeout=0.5)
            return None
        except Exception:
            return pid

    results = await asyncio.gather(*(_send_one(pid, ws) for pid, ws in targets))
    for pid in results:
        if pid is not None:
            room.pop(pid, None)


STALE_PLAYER_SEC = 6.0


def _prune_stale_players(room_id: str) -> list:
    room = ROOMS.get(room_id)
    if not room:
        return []
    now = time.monotonic()
    stale = [pid for pid, info in list(room.items()) if now - info.get("last_seen", now) > STALE_PLAYER_SEC]
    for pid in stale:
        room.pop(pid, None)
    return stale


@app.websocket("/ws")
async def websocket_global(websocket: WebSocket):
    await websocket_multiplayer(websocket, GLOBAL_ROOM_ID)


@app.websocket("/ws/{session_id}")
async def websocket_multiplayer(websocket: WebSocket, session_id: str):
    await websocket.accept()
    room_id = GLOBAL_ROOM_ID
    room = ROOMS.setdefault(room_id, {})
    player_id = None

    try:
        while True:
            try:
                raw = await asyncio.wait_for(websocket.receive_text(), timeout=STALE_PLAYER_SEC)
            except asyncio.TimeoutError:
                break

            msg = json.loads(raw)
            mtype = msg.get("type")

            if player_id and player_id in room:
                room[player_id]["last_seen"] = time.monotonic()

            if mtype == "join":
                global SPAWN_SLOT_COUNTER
                _prune_stale_players(room_id)
                player_id = str(msg.get("id") or id(websocket))[:24]
                name = str(msg.get("name") or "PILOT").strip()[:16] or "PILOT"
                slot = SPAWN_SLOT_COUNTER
                SPAWN_SLOT_COUNTER += 1
                room[player_id] = {"ws": websocket, "name": name, "state": None, "slot": slot, "last_seen": time.monotonic()}
                existing = [
                    {"id": pid, "name": p["name"], "state": p["state"]}
                    for pid, p in room.items()
                    if pid != player_id
                ]
                await websocket.send_text(json.dumps({
                    "type": "welcome",
                    "sessionId": room_id,
                    "id": player_id,
                    "slot": slot,
                    "count": len(room),
                    "players": existing,
                }))
                await _broadcast_room(
                    room_id,
                    {"type": "player_joined", "id": player_id, "name": name, "count": len(room)},
                    exclude_id=player_id,
                )

            elif mtype == "state" and player_id and player_id in room:
                st = msg.get("state")
                room[player_id]["state"] = st
                await _broadcast_room(
                    room_id,
                    {"type": "state", "id": player_id, "name": room[player_id]["name"], "state": st},
                    exclude_id=player_id,
                )

            elif mtype == "fire" and player_id:
                await _broadcast_room(
                    room_id,
                    {
                        "type": "fire",
                        "id": player_id,
                        "name": room.get(player_id, {}).get("name", "PILOT"),
                        "pos": msg.get("pos"),
                        "vel": msg.get("vel"),
                    },
                    exclude_id=player_id,
                )

            elif mtype == "hit" and player_id:
                target_id = msg.get("targetId")
                target = room.get(target_id)
                if target:
                    try:
                        await target["ws"].send_text(json.dumps({
                            "type": "damaged",
                            "by": room.get(player_id, {}).get("name", "PILOT"),
                            "damage": int(msg.get("damage", 1)),
                        }))
                    except Exception:
                        pass

            elif mtype == "defeated" and player_id:
                await _broadcast_room(
                    room_id,
                    {
                        "type": "defeated",
                        "by": str(msg.get("by") or "PILOT")[:16],
                        "victim": room.get(player_id, {}).get("name", "PILOT"),
                    },
                )

            elif mtype == "collided" and player_id:
                target_id = msg.get("targetId")
                target = room.get(target_id)
                me_name = room.get(player_id, {}).get("name", "PILOT")
                if target:
                    try:
                        await target["ws"].send_text(json.dumps({
                            "type": "midair_crash",
                            "with": me_name,
                        }))
                    except Exception:
                        pass

            elif mtype == "respawn" and player_id:
                await _broadcast_room(
                    room_id,
                    {"type": "respawn", "id": player_id},
                    exclude_id=player_id,
                )

    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        if player_id and room_id in ROOMS and player_id in ROOMS[room_id]:
            ROOMS[room_id].pop(player_id, None)
            await _broadcast_room(
                room_id,
                {"type": "player_left", "id": player_id, "count": len(ROOMS[room_id])},
            )
            if not ROOMS[room_id]:
                ROOMS.pop(room_id, None)


app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("backend.main:app", host="0.0.0.0", port=port)
