#!/usr/bin/env python3
"""Upscale raw 1.5K Seedream map paintings to ~4K with image-upscaling.net.

The client id is read from UPSCALER_CLIENT_ID (never committed). Free daily
quota is small (about 10 images of 8MPx), so this script is sequential,
skips maps that already have an upscale, and never retries a finished job.

Usage:
    UPSCALER_CLIENT_ID=... python3 tools/kie/upscale_maps.py --all
    UPSCALER_CLIENT_ID=... python3 tools/kie/upscale_maps.py --only garden-square
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RAW = HERE / "raw"
OUT = HERE / "raw-upscaled"
SERVER = "https://image-upscaling.net"
MODEL = "SeedVR2-3b"
SCALE = "-3"  # 8MPx (~3860x2172 for 16:9)

ALL_IDS = [
    "garden-square",
    "lantern-works",
    "tidewater-pier",
    "frostpeak-observatory",
    "moonpetal-market",
    "riverside-market",
    "pinehollow-camp",
    "lagoon-docks",
    "amberfield-farm",
]


def get_json(path: str, cid: str, timeout: int = 30):
    req = urllib.request.Request(f"{SERVER}/{path}", headers={"Cookie": f"client_id={cid}"})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode("utf-8"))


def upload(src: Path, cid: str) -> str:
    cmd = [
        "curl",
        "-s",
        "-m",
        "240",
        "-X",
        "POST",
        f"{SERVER}/upscaling_upload",
        "-H",
        f"Cookie: client_id={cid}",
        "-F",
        f"scale={SCALE}",
        "-F",
        f"model={MODEL}",
        "-F",
        "use_webp=True",
        "-F",
        f"image=@{src};type=image/png",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    name = res.stdout.strip()
    if not name or len(name) > 200 or "<" in name:
        raise RuntimeError(f"upload failed: {name[:200] or res.stderr[:200]}")
    return name


def wait_and_download(original: str, dest: Path, cid: str, timeout_s: int = 420) -> Path:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            files = get_json("upscaling_get_status_v2", cid)
        except Exception as err:
            print(f"    status error: {err}; retrying")
            time.sleep(5)
            continue
        for entry in files or []:
            if entry.get("original_filename") != original:
                continue
            if not entry.get("completed"):
                break
            url = entry.get("image_url")
            print(f"    done: {entry.get('filename')}")
            params = urllib.parse.urlencode({"delete_after_download": ""})
            req = urllib.request.Request(
                f"{url}?{params}",
                headers={"Cookie": f"client_id={cid}", "User-Agent": "agent-garden-upscale/1.0"},
            )
            with urllib.request.urlopen(req, timeout=180) as res:
                data = res.read()
            if len(data) < 10_000:
                raise RuntimeError(f"downloaded file too small ({len(data)} bytes)")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            return dest
        time.sleep(5)
    raise RuntimeError("timed out waiting for upscale")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", action="append", help="map id (repeatable)")
    ap.add_argument("--all", action="store_true")
    args = ap.parse_args()
    cid = os.environ.get("UPSCALER_CLIENT_ID", "").strip()
    if not cid:
        sys.exit("Set UPSCALER_CLIENT_ID in the environment (never commit it).")
    ids = ALL_IDS if args.all or not args.only else args.only
    for mid in ids:
        src = RAW / f"{mid}.png"
        dest = OUT / f"{mid}.webp"
        if not src.exists():
            print(f"[{mid}] missing raw {src}")
            continue
        if dest.exists() and dest.stat().st_size > 10_000:
            print(f"[{mid}] already upscaled: {dest.name} ({dest.stat().st_size // 1024} KB)")
            continue
        try:
            print(f"[{mid}] uploading {src.name} ({src.stat().st_size // 1024} KB) ...")
            original = upload(src, cid)
            print(f"[{mid}] job {original}")
            out = wait_and_download(original, dest, cid)
            print(f"[{mid}] ✓ {out.name} ({out.stat().st_size // 1024} KB)")
        except Exception as err:
            print(f"[{mid}] ✗ {err}")


if __name__ == "__main__":
    main()
