#!/usr/bin/env python3
"""Generate per-role animation sheets with Seedream 5.5 image-to-image on kie.ai.

Each role's existing master sprite (assets/sprites/<role>.png) is uploaded once
as a public reference image, then the model is asked for a regular grid of
frames on a flat magenta background:

  locomotion : 3 rows x 6 cols  (walk down / walk up / walk right)
  actions    : 4 rows x 6 cols  (idle / work / nap / cheer)

`finalize_sheets.py` slices the chroma background into normalized frames and
snaps them to crisp high-res pixel art.

Usage:
    KIE_API_KEY=... python3 tools/kie/generate_sheets.py --role keeper --sheet locomotion
    KIE_API_KEY=... python3 tools/kie/generate_sheets.py --all
    KIE_API_KEY=... python3 tools/kie/generate_sheets.py --all --size 1.5K
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from generate import API, api_key, download, request_json  # noqa: E402

ROOT = HERE.parents[1]
RAW = HERE / "raw-sheets"
TASKS = HERE / "tasks-sheets.json"
REFS = HERE / "sheet_refs.json"
MODEL = "seedream/5-5-image-to-image"
ASPECT = "3:2"

STYLE = (
    "High-resolution pixel art illustration, crisp 1-2 pixel dark brown outlines, clean clusters of pixels, "
    "rich 40-color warm palette, detailed chibi RPG character about 4 heads tall with big expressive eyes, "
    "HD pixel art like a modern indie RPG (not tiny 8-bit blocks, not smooth vector, not anti-aliased blur)."
)
CHROMA_BG = {
    "magenta": ("#FF00FF", "pure flat magenta #FF00FF"),
    "green": ("#00FF00", "pure flat bright chroma-key green #00FF00"),
}
# Roles whose own palette contains magenta/pink/purple get a green chroma screen instead.
ROLE_CHROMA = {
    "painter": "green",
    "starfarer": "green",
}
BG_TAIL = (
    " No grid lines, no boxes, no borders, no text, no numbers, no labels, no shadows or effects on the background, "
    "no other characters, no scenery. Clear {name} gaps separate every frame; every character is fully inside its "
    "cell with head and feet visible, identical size and same ground line across all frames."
)

ROLES: dict[str, str] = {
    "keeper": "warm chibi adventurer with a wide-brimmed straw sun hat with a red ribbon bow, brown bob hair, long open mustard-yellow coat over a white shirt and cream trousers, brown boots, a tiny bell on the hat; holding a rolled parchment scroll in one hand and a sealed cream envelope with red wax in the other hand",
    "artisan": "chibi blacksmith boy with a worn brown newsboy cap, messy dark hair, orange rolled-sleeve shirt under a stained dark-brown leather apron, brown trousers and heavy brown boots, work gloves and a small hammer hanging from the belt",
    "scout": "chibi explorer with a tan pith helmet, messy brown hair, golden-yellow scarf, green belted tunic, cream shorts, tall brown boots, a brown crossbody satchel and a brass magnifying glass at the belt",
    "painter": "chibi artist girl with a pink beret and a rose bun, wavy chestnut-brown hair, paint-splattered pink apron dress over a white blouse, white tights, brown ankle boots; holding a wooden paint palette with bright paint blobs and a paintbrush",
    "inspector": "chibi gentleman detective with a navy bowler hat with a red band, round wire glasses, neat moustache, navy double-breasted coat with brass buttons over a white shirt and dark tie, dark trousers, black boots; holding a clipboard and pencil",
    "warden": "chibi knight with a silver-blue helmet topped by a bright red plume, blue armor tunic with gold trim, brown leather satchel, brown boots, holding a glowing brass lantern in one hand",
    "gardener": "chibi gardener girl with a wide straw sun hat with a pink flower, curly auburn hair, green pinafore dress with a cream apron, white ruffled sleeves, brown boots; holding a teal watering can decorated with pink flowers",
    "scribe": "chibi scholar with a dark green beret and a long white feather plume, brown hair, round glasses and a small beard, green waistcoat over a white rolled-sleeve shirt, long dark-green coat with gold trim, grey trousers, brown boots; holding a white quill pen and a rolled parchment scroll",
    "starfarer": "chibi witch with a big pointed purple wizard hat embroidered with golden stars, long dark purple hair, flowing purple star-and-moon embroidered robe with gold trim, brown lace-up boots; holding a glowing golden star-tipped wand",
    "helper": "chibi mechanic with a teal beanie, messy brown hair, teal hooded tunic with a leather tool belt and pouches, brown trousers, brown boots and brown work gloves; carrying a big silver wrench over one shoulder and a small wrench at the belt",
}

SHEETS: dict[str, dict] = {
    "locomotion": {
        "cols": 6,
        "rows": [
            "walking cycle facing the viewer (front view), stepping toward the camera",
            "walking cycle facing away from the viewer (back view), stepping away",
            "walking cycle in side view facing right",
        ],
        "lead": "Isometric RPG character walking animation sprite sheet.",
    },
    "actions": {
        "cols": 6,
        "rows": [
            "idle standing and breathing gently, facing the viewer",
            "role work action: {work}",
            "sitting down asleep with closed eyes, gentle breathing (napping)",
            "happy celebration: arms raised, cheerful bouncing cheer",
        ],
        "lead": "Isometric RPG character action animation sprite sheet.",
    },
}

WORKS: dict[str, str] = {
    "keeper": "gesturing with the scroll and envelope as if welcoming and handing out tickets",
    "artisan": "hammering on an anvil with the hammer",
    "scout": "peering through the magnifying glass, scanning the distance",
    "painter": "painting with the brush in sweeping strokes",
    "inspector": "writing notes on the clipboard with the pencil, nodding",
    "warden": "raising the lantern and scanning left and right protectively",
    "gardener": "watering plants with the watering can",
    "scribe": "flourishing the quill and writing on the scroll",
    "starfarer": "waving the glowing star wand in circles, casting sparkles",
    "helper": "pumping the big wrench and tightening a bolt",
}


def load_json(path: Path) -> dict:
    if path.exists():
        try:
            return json.loads(path.read_text())
        except Exception:
            return {}
    return {}


def save_json(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, indent=2) + "\n")


def ref_url_for(role: str) -> str:
    refs = load_json(REFS)
    if role in refs and str(refs[role]).startswith("http"):
        return refs[role]
    sprite = ROOT / "assets" / "sprites" / f"{role}.png"
    if not sprite.exists():
        sys.exit(f"missing sprite {sprite}")
    res = subprocess.run(
        [
            "curl",
            "-s",
            "-m",
            "40",
            "-F",
            "reqtype=fileupload",
            "-F",
            f"fileToUpload=@{sprite}",
            "https://catbox.moe/user/api.php",
        ],
        capture_output=True,
        text=True,
    )
    url = res.stdout.strip()
    if not url.startswith("http"):
        sys.exit(f"reference upload failed for {role}: {url or res.stderr[:200]}")
    refs[role] = url
    save_json(REFS, refs)
    return url


def chroma_for(role: str) -> str:
    return ROLE_CHROMA.get(role, "magenta")


def build_bg(role: str) -> str:
    kind = chroma_for(role)
    hexv, name = CHROMA_BG[kind]
    return f"The entire background is a perfectly flat solid {name} chroma-key color." + BG_TAIL.format(name=kind)


def build_prompt(role: str, sheet: str) -> str:
    spec = SHEETS[sheet]
    rows = spec["rows"]
    nrows, cols = len(rows), spec["cols"]
    desc = ROLES.get(role, role)
    row_lines = []
    for i, row in enumerate(rows, 1):
        text = row.format(work=WORKS.get(role, "working cheerfully"))
        row_lines.append(f"Row {i}: {text}.")
    return (
        f"{spec['lead']} The character is a {desc} — keep this exact character, outfit, colors and props in every frame, "
        "using the reference image as the exact design. "
        f"Arrange the sheet as a perfectly regular grid of {nrows} rows and {cols} columns ({nrows * cols} frames), "
        "read left to right, top to bottom. " + " ".join(row_lines) + " "
        f"Each row is a smooth looping {cols}-frame animation. " + STYLE + " " + build_bg(role)
    )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--role", action="append", help="role id (repeatable)")
    ap.add_argument("--sheet", action="append", choices=list(SHEETS), help="sheet kind (repeatable)")
    ap.add_argument("--all", action="store_true", help="all roles x both sheets")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--size", default="1.5K", choices=["1K", "1.5K", "2K", "3K"])
    ap.add_argument("--background", default="transparent", choices=["transparent", "opaque", "auto"])
    ap.add_argument("--create-only", action="store_true")
    ap.add_argument("--no-download", action="store_true")
    args = ap.parse_args()

    key = api_key()
    roles = list(ROLES) if args.all else (args.role or [])
    sheets = list(SHEETS) if args.all else (args.sheet or [])
    if not roles or not sheets:
        ap.error("pass --role and --sheet, or --all")
    for r in roles:
        if r not in ROLES:
            ap.error(f"unknown role {r}")
    RAW.mkdir(parents=True, exist_ok=True)
    tasks = load_json(TASKS)

    jobs: list[tuple[str, str]] = [(r, s) for r in roles for s in sheets]
    # 1. create tasks for missing jobs (in parallel: all created before polling)
    for role, sheet in jobs:
        key_id = f"{role}-{sheet}"
        out = RAW / f"{key_id}.png"
        if out.exists() and not args.force:
            print(f"[{key_id}] already generated: {out.name}")
            continue
        t = tasks.get(key_id)
        if not args.force and t and t.get("state") in ("waiting", "queuing", "generating", "success") and t.get("size") == args.size and t.get("promptHash") == hash_prompt(role, sheet) and t.get("background", "opaque") == args.background:
            print(f"[{key_id}] reusing task {t.get('taskId')} ({t.get('state')})")
            continue
        prompt = build_prompt(role, sheet)
        payload = {
            "model": MODEL,
            "input": {
                "prompt": prompt,
                "image_urls": [ref_url_for(role)],
                "aspect_ratio": ASPECT,
                "size": args.size,
                "output_format": "png",
                "background": args.background,
                "nsfw_checker": False,
            },
        }
        try:
            res = request_json(f"{API}/jobs/createTask", key, payload)
        except Exception as err:
            print(f"[{key_id}] create failed: {err}")
            continue
        if res.get("code") != 200:
            print(f"[{key_id}] create error: {res.get('msg')} {str(res)[:200]}")
            continue
        tasks[key_id] = {
            "taskId": res["data"]["taskId"],
            "role": role,
            "sheet": sheet,
            "size": args.size,
            "state": "waiting",
            "promptHash": hash_prompt(role, sheet),
            "background": args.background,
            "chroma": chroma_for(role),
        }
        save_json(TASKS, tasks)
        print(f"[{key_id}] created task {tasks[key_id]['taskId']}")
    if args.create_only:
        return

    # 2. poll all pending jobs
    deadline = time.time() + 900
    while time.time() < deadline:
        pending = []
        for role, sheet in jobs:
            key_id = f"{role}-{sheet}"
            t = tasks.get(key_id)
            if not t or t.get("state") in ("success", "fail"):
                continue
            out = RAW / f"{key_id}.png"
            if out.exists() and t.get("state") == "success":
                continue
            pending.append(key_id)
        if not pending:
            break
        for key_id in pending:
            t = tasks[key_id]
            try:
                data = request_json(f"{API}/jobs/recordInfo?taskId={t['taskId']}", key)
            except Exception as err:
                print(f"[{key_id}] poll error: {err}")
                continue
            d = data.get("data") or {}
            state = d.get("state")
            t["state"] = state
            if state == "success":
                try:
                    result = json.loads(d.get("resultJson") or "{}")
                except Exception:
                    result = {}
                urls = result.get("resultUrls") or []
                if not urls:
                    print(f"[{key_id}] success but no resultUrls")
                    t["state"] = "fail"
                    save_json(TASKS, tasks)
                    continue
                out = RAW / f"{key_id}.png"
                if not args.no_download:
                    download(urls[0], out)
                t["resultUrl"] = urls[0]
                t["credits"] = d.get("creditsConsumed")
                t["costTime"] = d.get("costTime")
                print(f"[{key_id}] ✓ saved {out.name} ({out.stat().st_size // 1024 if out.exists() else 0} KB, {d.get('creditsConsumed')} credits, {d.get('costTime')}s)")
            elif state == "fail":
                print(f"[{key_id}] ✗ task failed: {d.get('failCode')} {d.get('failMsg')}")
            else:
                print(f"[{key_id}] state={state}")
        save_json(TASKS, tasks)
        # check if any pending remain
        if not any(tasks.get(f"{r}-{s}", {}).get("state") not in ("success", "fail") for r, s in jobs):
            break
        time.sleep(5)
    save_json(TASKS, tasks)


def hash_prompt(role: str, sheet: str) -> int:
    # stable-enough prompt fingerprint for task reuse (python hash is salted per run, so use a manual fold)
    text = build_prompt(role, sheet) + f"|{ASPECT}"
    h = 2166136261
    for ch in text.encode("utf-8"):
        h ^= ch
        h = (h * 16777619) & 0xFFFFFFFF
    return h


if __name__ == "__main__":
    main()
