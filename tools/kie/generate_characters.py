#!/usr/bin/env python3
"""Generate the ten role characters with Seedream 5.5 (transparent PNGs) via kie.ai.

Usage:
    KIE_API_KEY=... python3 tools/kie/generate_characters.py
    KIE_API_KEY=... python3 tools/kie/generate_characters.py --only keeper --only scribe
Raw PNGs land in tools/kie/raw-chars/<role>.png (gitignored).
Run tools/kie/finalize_chars.py afterwards to trim and export assets/sprites/*.png.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from generate import API, MODEL, api_key, download, load_tasks, request_json, save_tasks  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RAW = Path(__file__).resolve().parent / "raw-chars"
TASKS_FILE = Path(__file__).resolve().parent / "tasks-chars.json"
SIZE = "1K"

STYLE = (
    "A single charming chibi game character, full body visible from head to boots, standing in a relaxed idle pose, "
    "three-quarter front view facing slightly to the right, centered with generous margin. "
    "High-definition hand-painted pixel-art RPG character sprite: crisp dark outline, rich cel shading with soft warm highlights, "
    "detailed fabric, leather and metal, adorable big head and small body proportions (like Fields of Mistria and Witchbrook characters), "
    "cozy fantasy village aesthetic, matching a lush HD isometric pixel-art village scene. "
    "Isolated on a fully transparent background, no shadow, no ground, no props around, no text, no UI, no frame, no border, "
    "only one character, PNG with alpha transparency."
)

PROMPTS = {
    "keeper": "The village Keeper and job dispatcher: a friendly young adult wearing a warm mustard-yellow long coat with cream trim, a wide straw hat with a red ribbon, a tiny brass bell on a cord, holding a rolled parchment scroll and a small envelope, brown boots.",
    "artisan": "The Artisan: a sturdy blacksmith-engineer wearing a rust-orange tunic, a worn brown leather apron, a dark leather flat cap, heavy brown boots, leather gloves tucked in a pocket, a small blacksmith hammer hanging from the belt, soot smudges on the cheek.",
    "scout": "The Scout: an eager explorer-scholar wearing a moss-green tunic, a khaki pith helmet, a golden-yellow scarf fluttering at the neck, a small leather satchel, brown boots, a brass magnifying glass hanging from the belt.",
    "painter": "The Painter: a creative artist wearing a cream-white tunic, a rose-pink beret, a paint-splattered pastel apron, brown ankle boots, holding a wooden paint brush with a dab of pink paint and a small wooden palette, colourful paint smudges.",
    "inspector": "The Inspector: a meticulous reviewer wearing a slate-blue tailored coat with gold buttons, a navy bowler hat, round brass glasses, a neat white shirt, dark boots, holding a wooden clipboard with a checklist and a pencil tucked behind one ear.",
    "warden": "The Warden: a brave village guard wearing a navy-blue tunic, a steel helmet with a small red feather plume, golden shoulder trim, a brown leather satchel, sturdy boots, holding a small glowing brass lantern.",
    "gardener": "The Gardener: a cheerful groundskeeper wearing a leafy-green tunic, a wide straw sun hat decorated with a tiny pink flower, a canvas garden apron with pockets, brown boots, holding a little green watering can with a few water droplets.",
    "scribe": "The Scribe: a bookish writer wearing a cream-white shirt, a dark green waistcoat, a green cap with a long white feather, round spectacles, brown shoes, holding a large white quill pen and a rolled parchment scroll tucked under one arm.",
    "starfarer": "The Starfarer: a dreamy mage-astronomer wearing a deep violet robe with tiny golden stars embroidered along the hem, a tall pointed wizard hat with a gold star on it, a soft gold-trimmed collar, dark boots, holding a short wand topped with a glowing golden star.",
    "helper": "The Helper: a cheerful handyman wearing a teal hooded work tunic, a teal beanie hat with a rolled brim, sturdy brown work boots, a leather tool belt with a wrench, holding a large silver wrench over one shoulder.",
}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", action="append", choices=list(PROMPTS))
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--size", default=SIZE, choices=["1K", "1.5K", "2K"])
    args = ap.parse_args()
    key = api_key()
    ids = args.only or list(PROMPTS)
    tasks = load_tasks()  # type: ignore[assignment]
    # load_tasks/save_tasks point at tasks.json by default; keep a separate store file
    if TASKS_FILE.exists():
        try:
            tasks = json.loads(TASKS_FILE.read_text())
        except Exception:
            tasks = {}

    def save() -> None:
        TASKS_FILE.write_text(json.dumps(tasks, indent=2) + "\n")

    for mid in ids:
        out = RAW / f"{mid}.png"
        if out.exists() and not args.force:
            print(f"[{mid}] already generated")
            continue
        if not args.force and tasks.get(mid, {}).get("state") in ("waiting", "queuing", "generating"):
            print(f"[{mid}] reusing task {tasks[mid]['taskId']}")
            continue
        payload = {
            "model": MODEL,
            "input": {
                "prompt": f"{PROMPTS[mid]} {STYLE}",
                "aspect_ratio": "1:1",
                "size": args.size,
                "output_format": "png",
                "background": "transparent",
                "nsfw_checker": False,
            },
        }
        res = request_json(f"{API}/jobs/createTask", key, payload)
        if res.get("code") != 200 or not res.get("data", {}).get("taskId"):
            print(f"[{mid}] createTask failed: code={res.get('code')} msg={res.get('msg')}")
            continue
        tasks[mid] = {"taskId": res["data"]["taskId"], "size": args.size, "state": "waiting"}
        save()
        print(f"[{mid}] created task {tasks[mid]['taskId']}")
        time.sleep(1.0)

    pending = {mid for mid in ids if not ((RAW / f"{mid}.png").exists() and not args.force)}
    deadline = time.time() + 60 * 15
    while pending and time.time() < deadline:
        for mid in sorted(list(pending)):
            t = tasks.get(mid) or {}
            if not t.get("taskId"):
                pending.discard(mid)
                continue
            try:
                res = request_json(f"{API}/jobs/recordInfo?taskId={urllib.parse.quote(t['taskId'])}", key)
            except Exception as err:
                print(f"[{mid}] poll error: {err}")
                continue
            if res.get("code") != 200:
                print(f"[{mid}] recordInfo error: {res.get('code')} {res.get('msg')}")
                continue
            data = res.get("data") or {}
            state = data.get("state")
            t["state"] = state
            if state == "success":
                try:
                    result = json.loads(data.get("resultJson") or "{}")
                except Exception:
                    result = {}
                urls = result.get("resultUrls") or []
                if not urls:
                    print(f"[{mid}] success without urls")
                    pending.discard(mid)
                    continue
                out = RAW / f"{mid}.png"
                download(urls[0], out)
                t["credits"] = data.get("creditsConsumed")
                t["costTime"] = data.get("costTime")
                print(f"[{mid}] ✓ {out.name} ({out.stat().st_size // 1024} KB, {data.get('creditsConsumed')} credits, {data.get('costTime')}s)")
                pending.discard(mid)
            elif state == "fail":
                print(f"[{mid}] ✗ failed: {data.get('failCode')} {data.get('failMsg')}")
                pending.discard(mid)
        save()
        if pending:
            time.sleep(4)
    if pending:
        print(f"Timed out waiting for: {sorted(pending)}")
        sys.exit(1)


if __name__ == "__main__":
    main()
