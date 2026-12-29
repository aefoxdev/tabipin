#!/usr/bin/env python3
"""
download_offline_tiles.py
Downloads high-detail Esri World Street Map raster tiles for all 7 cities:
Tokyo, Kyoto, Osaka (+ Japan corridor), Budapest, Vienna, Paris, and Lyon
into ./public/tiles/{z}/{x}/{y}.jpg and generates ./public/tiles/manifest.json.
"""

import concurrent.futures
import json
import math
import shutil
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TILES_DIR = ROOT / "public" / "tiles"

TILE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"

REGIONS = {
    "japan": {
        "name": "Japonya Koridoru",
        "bounds": (34.45, 135.20, 35.90, 140.05),
        "zooms": [7, 8, 9, 10],
    },
    "tokyo": {
        "name": "Tokyo",
        "bounds": (35.624, 139.685, 35.735, 139.830),
        "zooms": [11, 12, 13, 14, 15],
    },
    "tokyo_tama": {
        "name": "Tokyo (Mitsui Outlet Tama)",
        "bounds": (35.608, 139.368, 35.622, 139.390),
        "zooms": [11, 12, 13, 14, 15],
    },
    "kyoto": {
        "name": "Kyoto",
        "bounds": (34.960, 135.665, 35.048, 135.798),
        "zooms": [11, 12, 13, 14, 15],
    },
    "osaka": {
        "name": "Osaka",
        "bounds": (34.642, 135.472, 34.716, 135.545),
        "zooms": [11, 12, 13, 14, 15],
    },
    "budapest": {
        "name": "Budapeşte",
        "bounds": (47.460, 19.015, 47.522, 19.105),
        "zooms": [9, 10, 11, 12, 13, 14, 15],
    },
    "vienna": {
        "name": "Viyana",
        "bounds": (48.180, 16.335, 48.225, 16.395),
        "zooms": [9, 10, 11, 12, 13, 14, 15],
    },
    "paris": {
        "name": "Paris",
        "bounds": (48.835, 2.280, 48.892, 2.375),
        "zooms": [9, 10, 11, 12, 13, 14, 15],
    },
    "lyon": {
        "name": "Lyon",
        "bounds": (45.728, 4.812, 45.782, 4.862),
        "zooms": [9, 10, 11, 12, 13, 14, 15],
    },
}


def deg2num(lat_deg, lon_deg, zoom):
    lat_rad = math.radians(lat_deg)
    n = 2.0 ** zoom
    xtile = int((lon_deg + 180.0) / 360.0 * n)
    ytile = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return (xtile, ytile)


def build_tile_list():
    per_region = {}
    all_tiles = set()
    for region_id, cfg in REGIONS.items():
        min_lat, min_lng, max_lat, max_lng = cfg["bounds"]
        r_tiles = []
        for z in cfg["zooms"]:
            x1, y1 = deg2num(max_lat, min_lng, z)
            x2, y2 = deg2num(min_lat, max_lng, z)
            for x in range(min(x1, x2), max(x1, x2) + 1):
                for y in range(min(y1, y2), max(y1, y2) + 1):
                    t = (z, x, y)
                    r_tiles.append(t)
                    all_tiles.add(t)
        per_region[region_id] = sorted(set(r_tiles))
    return sorted(all_tiles), per_region


def download_one(tile):
    z, x, y = tile
    dest = TILES_DIR / str(z) / str(x) / f"{y}.jpg"
    if dest.exists() and dest.stat().st_size > 1200:
        return (tile, True, dest.stat().st_size, "cached")

    dest.parent.mkdir(parents=True, exist_ok=True)
    url = TILE_URL.format(z=z, x=x, y=y)
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "TabiPin-Offline-Travel-Guide/3.0"},
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = resp.read()
                if len(data) > 500:
                    dest.write_bytes(data)
                    return (tile, True, len(data), "downloaded")
        except Exception:
            time.sleep(0.4 * (attempt + 1))
    return (tile, False, 0, "failed")


def main():
    if "--clean" in sys.argv and TILES_DIR.exists():
        shutil.rmtree(TILES_DIR)
    TILES_DIR.mkdir(parents=True, exist_ok=True)

    all_tiles, per_region = build_tile_list()
    print(f"Ensuring {len(all_tiles)} street map tiles across 7 cities...")

    ok = 0
    failed = 0
    downloaded = 0
    total_bytes = 0

    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        for tile, success, size, status in pool.map(download_one, all_tiles):
            if success:
                ok += 1
                total_bytes += size
                if status == "downloaded":
                    downloaded += 1
            else:
                failed += 1

    manifest = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "format": "jpg",
        "totalTiles": ok,
        "totalSizeMB": round(total_bytes / (1024 * 1024), 2),
        "maxNativeZoom": 15,
        "regions": {},
    }

    for rid, rlist in per_region.items():
        paths = []
        r_bytes = 0
        for z, x, y in rlist:
            p = TILES_DIR / str(z) / str(x) / f"{y}.jpg"
            if p.exists():
                paths.append(f"tiles/{z}/{x}/{y}.jpg")
                r_bytes += p.stat().st_size
        manifest["regions"][rid] = {
            "name": REGIONS[rid]["name"],
            "tileCount": len(paths),
            "sizeMB": round(r_bytes / (1024 * 1024), 2),
            "tiles": paths,
        }

    manifest_path = TILES_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    print(f"Done! OK={ok} (new={downloaded}), Failed={failed}, Total={manifest['totalSizeMB']} MB")
    for rid, info in manifest["regions"].items():
        print(f"  - {info['name']}: {info['tileCount']} tiles ({info['sizeMB']} MB)")


if __name__ == "__main__":
    main()
