#!/usr/bin/env python3
"""Prepare Seedream 5.5 map backgrounds for the web app and write maps/*/map.json.

For each map id:
  tools/kie/raw-upscaled/<id>.webp (or raw/<id>.png)  ->  assets/maps/<id>.webp (3840x2160, <=1.9 MB)
  +  assets/maps/thumb/<id>.jpg (640x360)
  + maps/<id>/map.json from tools/kie/maps_meta.py

Run after `tools/kie/generate.py` (or whenever anchors/copy in maps_meta.py change).
Missing raw files are skipped gracefully (manifests are still written).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import io

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
RAW = Path(__file__).resolve().parent / "raw"
RAW_UP = Path(__file__).resolve().parent / "raw-upscaled"
OUT = ROOT / "assets" / "maps"
THUMBS = OUT / "thumb"
MAPS_DIR = ROOT / "maps"

sys.path.insert(0, Path(__file__).resolve().parent)
from maps_meta import CREDITS, MAPS  # noqa: E402

# Logical world size used by manifests and the game (sprites/positions are in
# these units). Background textures are exported at 2x this size (4K) so
# zooming in stays crisp, while staying under a small WebP byte budget.
W, H = 1920, 1080
OUT_W, OUT_H = 3840, 2160
MAX_WEBP_BYTES = 1_900_000


def process_image(mid: str) -> bool:
    up = RAW_UP / f"{mid}.webp"
    raw = RAW / f"{mid}.png"
    src = up if up.exists() else raw
    if not src.exists():
        print(f"  [{mid}] no raw image at {src.relative_to(ROOT)} — skipping image export")
        return False
    im = Image.open(src).convert("RGB")
    # cover-crop to 16:9 then export at 4K (3840x2160)
    tw, th = 16, 9
    sw, sh = im.size
    if sw * th > sh * tw:
        nw = int(round(sh * tw / th))
        x0 = (sw - nw) // 2
        im = im.crop((x0, 0, x0 + nw, sh))
    elif sw * th < sh * tw:
        nh = int(round(sw * th / tw))
        y0 = (sh - nh) // 2
        im = im.crop((0, y0, sw, y0 + nh))
    im = im.resize((OUT_W, OUT_H), Image.LANCZOS)
    # Gentle sharpen after resampling to recover crisp pixel-art edges.
    im = im.filter(ImageFilter.UnsharpMask(radius=1.5, percent=48, threshold=3))
    OUT.mkdir(parents=True, exist_ok=True)
    THUMBS.mkdir(parents=True, exist_ok=True)
    webp = OUT / f"{mid}.webp"
    chosen = None
    for q in (86, 84, 82, 80, 78, 76, 74, 72, 68):
        buf = io.BytesIO()
        im.save(buf, format="WEBP", quality=q, method=6)
        if buf.tell() <= MAX_WEBP_BYTES:
            chosen = (q, buf.getvalue())
            break
    if chosen is None:
        buf = io.BytesIO()
        im.save(buf, format="WEBP", quality=68, method=6)
        chosen = (68, buf.getvalue())
    q, data = chosen
    webp.write_bytes(data)
    thumb = THUMBS / f"{mid}.jpg"
    im.resize((640, 360), Image.LANCZOS).save(thumb, quality=84, optimize=True)
    kind = "upscaled" if up.exists() else "raw"
    print(
        f"  [{mid}] {webp.name}: {len(data) // 1024} KB @q{q} 3840x2160 ({kind}) · "
        f"{thumb.name}: {thumb.stat().st_size // 1024} KB"
    )
    return True


def write_manifest(mid: str, meta: dict) -> None:
    stations = []
    for sid, kind, label, at in meta["stations"]:
        stations.append({"id": sid, "kind": kind, "label": label, "at": [round(at[0], 4), round(at[1], 4)]})
    rest = [[round(x, 4), round(y, 4)] for x, y in meta["rest"]]
    manifest = {
        "schema": 1,
        "id": mid,
        "name": meta["name"],
        "tagline": meta["tagline"],
        "description": meta["description"],
        "mood": meta["mood"],
        "palette": {"accent": meta["accent"], "sky": meta["sky"]},
        "background": f"/assets/maps/{mid}.webp",
        "preview": f"/assets/maps/thumb/{mid}.jpg",
        "width": W,
        "height": H,
        "stations": stations,
        "rest": rest,
        "ambient": meta["ambient"],
        "credits": CREDITS,
        "light": [round(meta["light"][0], 4), round(meta["light"][1], 4)] if meta.get("light") else None,
        "nav": meta.get("nav"),
        "water": meta.get("water"),
    }
    if not manifest["light"]:
        manifest.pop("light")
    if not manifest.get("water"):
        manifest.pop("water", None)
    d = MAPS_DIR / mid
    d.mkdir(parents=True, exist_ok=True)
    (d / "map.json").write_text(json.dumps(manifest, indent=2) + "\n")


def main() -> None:
    print("Finalizing Seedream 5.5 map assets:")
    for mid, meta in MAPS.items():
        process_image(mid)
        write_manifest(mid, meta)
        print(f"  [{mid}] wrote maps/{mid}/map.json ({len(meta['stations'])} stations)")


if __name__ == "__main__":
    main()
