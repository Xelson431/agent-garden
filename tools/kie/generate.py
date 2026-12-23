#!/usr/bin/env python3
"""Generate the builtin map backgrounds (dense full-bleed scenes) with Seedream 5.5 on kie.ai.

Usage:
    KIE_API_KEY=... python3 tools/kie/generate.py --only garden-square
    KIE_API_KEY=... python3 tools/kie/generate.py            # all missing maps
    KIE_API_KEY=... python3 tools/kie/generate.py --force    # regenerate all

The API key is read from the environment and never written to disk.
Raw results land in tools/kie/raw/<id>.png (gitignored); `tools/kie/upscale_maps.py` upscales
them to ~4K, then `tools/kie/finalize.py` encodes and writes the manifests for the web app.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = Path(__file__).resolve().parent / "raw"
TASKS = Path(__file__).resolve().parent / "tasks.json"
API = "https://api.kie.ai/api/v1"
MODEL = "seedream/5-5-text-to-image"
SIZE = "1.5K"

STYLE = (
    "Breathtaking ultra-detailed cozy isometric pixel-art RPG world, viewed from a high 2.5D top-down 3/4 camera, "
    "dense hand-painted 16-bit/32-bit pixel art with crisp pixel clusters and subtle dithering, rich harmonious warm palette, "
    "modern cinematic lighting and soft glow, packed with charming tiny details and little visual stories in every corner, "
    "in a cozy hand-painted isometric pixel-art style, 2:1 isometric perspective, 16:9 widescreen game background. "
    "A FULL-BLEED edge-to-edge world scene that fills the entire frame to all four borders: NO sky, NO clouds, NO horizon line, "
    "NO floating island, NO cutaway cliff edge, NO empty background, NO border, NO frame. Roofs, streets, courtyards, trees, "
    "water and props continue off every edge of the picture. Densely packed landmark-rich world designed to be zoomed into and explored. "
    "No people, no humanoids, no animals, no creatures, no text, no letters, no UI, no logos, no watermark."
)

PROMPTS = {
    "garden-square": (
        "A full-bleed golden-morning village quarter filling the whole frame with buildings, cobblestone streets, gardens and stream. "
        "Top edge: a continuous row of timber-framed houses with terracotta, teal and slate rooftops, chimneys, dormers and flower boxes, centered on a grand stone-and-timber town hall with a clock tower and arched double doors. "
        "Upper left: a red-brick forge with a tall chimney, glowing orange furnace and slate roof, crates of iron and an anvil yard. "
        "Upper right: a timber-framed glasshouse library with a sparkling pale glass roof, a brass telescope and book carts outside. "
        "Left-center: a painter's cottage with terracotta roof, flower boxes and easels on its porch. "
        "Center: a broad sun-dappled cobblestone plaza with a striped red-and-cream awning notice-board kiosk, cafe tables, benches, a bubbling stone fountain, lamp posts, market stalls and a flower cart. "
        "Right: winding cobbled lanes lined with small shops, a print shed with paper notices, barrels, crates and hanging signs. "
        "Lower right: a clear blue stream with a small waterfall, an arched wooden bridge, lily pads and a tiny red rowboat, beside a fenced vegetable and flower garden with sunflowers, cabbages, a scarecrow and a garden shed. "
        "Lower left: clustered cottages, pink cherry blossom trees, round oaks, stone walls, stairways, flower beds and picket fences. "
        "Every corner packed with lanterns, flower pots, cobbles, rooftop clusters, tiny props and warm morning light. " + STYLE
    ),
    "lantern-works": (
        "A full-bleed dusk canal workshop quarter glowing with hundreds of warm lanterns, filling the whole frame. "
        "Top edge: a continuous row of tall gabled guildhouses with blue slate and teal roofs, glowing amber windows, hanging signs and chimneys, centered on a stately clock-tower hall. "
        "Upper left: a timber glasshouse inventors' hall with a sparkling golden glass roof and copper pipes. "
        "Left: a brick forge with tall chimney smoke, bright orange furnace and a big wooden waterwheel turning in the canal. "
        "Upper right: a painter's loft with warm windows and balconies. Right: rows of narrow canal houses with lit shopfronts, bookshops, cafes and crates outside. "
        "A deep stone-lined canal winds from upper center through the middle to the lower-right corner, crossed by three stone and wooden bridges, with moored rowboats, lily pads, reflections of lantern light and glowing quays. "
        "Center: a cobblestone plaza with a striped cream-and-red awning notice-board kiosk, a small market stall, lamp posts and strings of glowing warm bulbs crisscrossing above the streets. "
        "Lower left and lower center: a print shop with a blue roof, a bakery with display window, stairways, barrels and glowing flower beds. "
        "Dark teal grass, potted ferns, crates, power poles, glowing doors and windows, fireflies and drifting embers fill every corner. " + STYLE
    ),
    "tidewater-pier": (
        "A full-bleed golden-sunrise harbor town filling the whole frame with rooftops, boardwalks, docks and sparkling water. "
        "Top edge: rows of timber harbor houses with terracotta, teal and slate roofs, chimney pots, balconies and hanging nets, centered on a clock-tower harbor office with a teal roof. "
        "Upper left: a small stone observatory with a brass telescope dome on a rocky rise, surrounded by pines and stairs. "
        "Left: a boatwright's shed with a copper-teal roof, half-built rowboats, oars and tool racks outside. "
        "Upper right and right: a cluster of fishermen's cottages, a print shop, crates of fish and ropes, with a tall white-and-red striped lighthouse on a stone pier with a glowing lantern room. "
        "Lower left: a beach painter's cottage with terracotta roof, easel and drying canvases, beside colorful striped market stalls and a beach umbrella. "
        "Center: a wide sandy-and-cobblestone plaza with a striped red-and-cream awning notice-board kiosk, benches, flower beds, bunting flags and market tables. "
        "Lower right: a turquoise harbor inlet with long wooden docks, colorful rowboats, buoys, lily pads, reflection glints and a wooden boardwalk. "
        "Every edge packed with roofs, porches, flower boxes, sea grass, crates, barrels, power poles, seagulls' feathers, shells and warm peach sunrise light. " + STYLE
    ),
    "frostpeak-observatory": (
        "A full-bleed snowy mountain village at night under soft aurora glow, filling the whole frame with snow-laden roofs, pine forest and warm windows. "
        "Top edge: a dense ridge of towering snow-covered pines, rocky outcrops and rooftops with glowing windows. "
        "Upper center: a grand stone observatory with a large blue glass dome and long brass telescope glowing warmly from within. "
        "Upper left: a timber glasshouse library with warm glowing glass roof under a layer of snow. "
        "Upper right: a tall stone watchtower with a pointed teal roof, small red flag and spiral stair, beside frosted cliff rocks. "
        "Left-center: a cozy cottages corner with blue-grey snowy roofs, a painter's cottage with easel and snowmen. "
        "Center: a wide snowy cobblestone plaza with a striped red-and-cream awning notice-board kiosk, strings of warm fairy lights between posts, benches, snowdrifts and stacked firewood. "
        "Right-center: a brick forge with orange furnace glow, smoking chimney and dark slate roof, with tools and barrels in the snow. "
        "Lower left: a steaming turquoise hot spring pool beside a frozen pale-blue pond, wooden buckets, stone lanterns and a small footbridge. "
        "Lower center: a print shop cottage with snow-covered roof and a wooden sled. "
        "Lower right: a bubbling ice-cold stream winding between snow-covered rocks and pines. "
        "Snow-covered every surface, glowing lanterns, aurora-tinted sparkles, tiny footprints and warm light in every window. " + STYLE
    ),
    "moonpetal-market": (
        "A full-bleed Japanese-inspired cherry-blossom canal town at blue hour, glowing with paper lanterns and filling the whole frame. "
        "Top edge: a row of multi-tiered teahouses, shops and pagoda roofs with teal tiles, upturned eaves, warm paper windows and hanging lanterns, centered on a charming teahouse clock tower. "
        "Upper left: a tall wooden pagoda watchtower with layered teal roofs and glowing windows. "
        "Upper right: a timber glasshouse library with a warm glowing glass roof and a small footbridge. "
        "Left: rows of red and terracotta roofed shops including a print shop and painter's studio with easels and paper screens. "
        "Right: a brick forge with teal copper roof, tall smoking chimney and glowing furnace. "
        "A clear teal canal winds across the middle and lower frame with floating paper lanterns, lily pads, reflections and small wooden boats, crossed by a graceful red arched wooden bridge and a small stepping-stone crossing. "
        "Center: a pale stone plaza with a striped red-and-cream awning notice-board kiosk, stone lanterns, market stalls and strings of warm lanterns overhead. "
        "Lower corners: abundant pink cherry blossom trees in full bloom, weeping willows, a fenced flower garden with pink petals, mossy rocks and winding flagstone lanes. "
        "Drifting petals everywhere, glowing reflections on the water, tiny tea tables, lantern rows and rich stone details in every corner. " + STYLE
    ),
    "riverside-market": (
        "A full-bleed spring market town on both banks of a winding river, filling the entire frame with rooftops, quays, stalls and blossom trees. "
        "Top edge: a continuous row of timber-framed townhouses and shopfronts with terracotta, teal and slate roofs, bay windows and flower boxes, centered on a handsome stone town hall with a clock gable and arched door. "
        "Upper left: a brick forge workshop with glowing furnace, chimney and anvil yard. Upper right: a cozy timber bookshop with a small glass-roofed conservatory and book carts. "
        "Left: a painter's studio with easels, canvases and porch flower pots. Right: a print shop with red roof and hanging paper notices, plus striped market stalls with produce. "
        "A clear blue river enters at mid-right and curves through the lower right and bottom edge, with a graceful arched stone bridge, a second small wooden footbridge, lily pads, reeds, tiny waterfalls over stones and small wooden rowboats. "
        "Center: a wide sun-dappled cobblestone plaza with a striped red-and-cream awning notice-board kiosk, a bubbling stone fountain, cafe tables, benches, flower carts and produce stalls. "
        "Lower left: a fountain garden with a small round stone fountain, flower beds, stairs and clustered roofs at the edge. "
        "Pink cherry blossoms, fresh green oaks, striped awnings, lantern posts, crates of flowers, barrels and cobblestone patterns in every corner. " + STYLE
    ),
    "pinehollow-camp": (
        "A full-bleed sun-dappled woodland camp and forest village filling the entire frame with pine forest, log buildings and a clear stream. "
        "Top edge and upper corners: dense towering pine and fir trees, mossy boulders, ferns and sunbeams filtering through branches. "
        "Upper left: a large timber log lodge with a stone chimney, wraparound veranda, glowing windows and stacked firewood. "
        "Upper center-right: a canvas-and-timber roofed pavilion with a canvas supply tent, hanging lanterns, crates and barrels. "
        "Right: a sturdy log workshop cabin with an anvil, tool rack, workbench and woodpile. "
        "Left-center: a small open-air painter's cabin with easels, canvas stacks and a lantern post. "
        "Center: a wide packed-earth camp clearing with a stone-ringed campfire, log benches, notice-board kiosk with striped awning, crates, barrels, lantern posts and grass tufts. "
        "Lower left: a split-log fenced vegetable and herb garden with raised beds, flowers, a scarecrow, wheelbarrow and watering cans. "
        "Lower center: a wooden lookout watchtower with ladder, banner and lantern. "
        "Lower right: a clear shallow forest stream with a small waterfall tumbling over mossy boulders, stepping stones, little wooden footbridge and tiny fish shadows, beside a raised timber telescope deck with a brass telescope and potted plants. "
        "Mushrooms, wildflowers, butterflies, lantern strings, rocks, stumps and ferns fill every spare patch of ground. " + STYLE
    ),
    "lagoon-docks": (
        "A full-bleed tropical stilt-village over a turquoise lagoon at bright morning, filling the whole frame with overwater houses, boardwalks, islets and clear shallow water. "
        "Top edge: a dense row of timber stilt houses with thatched and teal tin roofs, balconies overflowing with flowers, hanging nets, lanterns and connecting walkways. "
        "Upper left: a harbor clock house with a teal roof and glowing windows on a wooden deck. Left: a boat shed on stilts with half-built canoes, oars and fishing gear. "
        "Upper center-right: a whitewashed lighthouse with a glass lantern room and red roof on a small rocky islet with palms, wooden stairs and a lookout deck. "
        "Right: an open sail-loft painter's hut with easel, shells, rolled canvas and a deck with potted palms. "
        "Lower left: a sandy tidepool garden with coral, starfish, sea plants, shells and clear shallow water ringed by stones and flowering bushes. "
        "Center: a wide weathered boardwalk plaza on stilts with a striped red-and-cream awning notice-board kiosk, crates, barrels, rope coils, benches, a small market stall with paper notices and potted plants. "
        "Wooden bridges and zigzagging piers connect everything; the clear turquoise water has gentle ripples, coral reefs, lily pads, small wooden rowboats, a red-and-white buoy and sandy shallows. "
        "Palm trees, hibiscus flowers, driftwood, lanterns and dense little details fill every corner. " + STYLE
    ),
    "amberfield-farm": (
        "A full-bleed golden autumn farmstead filling the whole frame with dense barns, workshops, gardens, fields and autumn trees. "
        "Top edge: a ridge of red, orange and gold autumn maples and oaks, rail fences, hay bales, pumpkins and distant roof peaks. "
        "Upper left: a big red timber barn with white trim, cupola, open hayloft and stacked hay bales. Upper center: a white clapboard farmhouse with wraparound porch, flower boxes, pumpkins and glowing windows. "
        "Upper right: a tall wooden windmill with cream canvas sails, beside a timber blacksmith workshop with glowing forge and anvil. "
        "Left-center: a painter's glasshouse studio with easel and potted flowers. Right-center: a cider press shed with stacked barrels, apple crates and hanging paper notices. "
        "Center: a wide straw-and-cobblestone farmyard with a striped red-and-cream awning notice-board kiosk, pumpkins, crates, hay cart, wheelbarrows, benches, lantern posts and string lights between posts. "
        "Lower left: a fenced vegetable and pumpkin garden with sunflowers, raised beds, herb spiral, scarecrow and a tiny wooden cart. "
        "Lower center: a duck pond with a little wooden dock, lily pads, reeds and a wooden footbridge over a small stream waterfall. "
        "Lower right: a stone mill observatory tower with a waterwheel, brass telescope, warm windows and a small stone bridge crossing the stream. "
        "Golden wheat fields, autumn leaf piles, wheelbarrows, flower pots, fence posts, lanterns and rich warm afternoon light fill every edge and corner. " + STYLE
    ),
}


def api_key() -> str:
    key = os.environ.get("KIE_API_KEY", "").strip()
    if not key:
        sys.exit("Set KIE_API_KEY in the environment.")
    return key


def request_json(url: str, key: str, payload: dict | None = None, timeout: int = 40) -> dict:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        method="POST" if payload is not None else "GET",
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", "replace")
        raise RuntimeError(f"HTTP {err.code} from {url}: {body[:400]}") from err


def download(url: str, dest: Path) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "agent-garden-kie/1.0"})
    with urllib.request.urlopen(req, timeout=120) as res:
        data = res.read()
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    tmp.write_bytes(data)
    tmp.replace(dest)


def load_tasks() -> dict:
    if TASKS.exists():
        try:
            return json.loads(TASKS.read_text())
        except Exception:
            return {}
    return {}


def save_tasks(tasks: dict) -> None:
    TASKS.write_text(json.dumps(tasks, indent=2) + "\n")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", action="append", choices=list(PROMPTS), help="generate only the given map id (repeatable)")
    ap.add_argument("--force", action="store_true", help="regenerate even if output exists")
    ap.add_argument("--size", default=SIZE, choices=["1K", "1.5K", "2K", "3K"])
    ap.add_argument("--no-download", action="store_true", help="create tasks only; print task ids")
    args = ap.parse_args()

    key = api_key()
    ids = args.only or list(PROMPTS)
    tasks = load_tasks()

    # 1. create missing tasks
    for mid in ids:
        out = RAW / f"{mid}.png"
        if out.exists() and not args.force:
            print(f"[{mid}] already generated: {out}")
            continue
        if not args.force and tasks.get(mid, {}).get("state") in ("waiting", "queuing", "generating", "success") and tasks[mid].get("size") == args.size:
            print(f"[{mid}] reusing task {tasks[mid]['taskId']} ({tasks[mid]['state']})")
            continue
        payload = {
            "model": MODEL,
            "input": {
                "prompt": PROMPTS[mid],
                "aspect_ratio": "16:9",
                "size": args.size,
                "output_format": "png",
                "background": "opaque",
                "nsfw_checker": False,
            },
        }
        res = request_json(f"{API}/jobs/createTask", key, payload)
        if res.get("code") != 200 or not res.get("data", {}).get("taskId"):
            print(f"[{mid}] createTask failed: code={res.get('code')} msg={res.get('msg')}")
            continue
        tasks[mid] = {
            "taskId": res["data"]["taskId"],
            "size": args.size,
            "createdAt": int(time.time()),
            "state": "waiting",
        }
        save_tasks(tasks)
        print(f"[{mid}] created task {tasks[mid]['taskId']} (size {args.size})")
        time.sleep(1.0)

    if args.no_download:
        return

    # 2. poll until everything reaches a terminal state
    pending = {mid for mid in ids if tasks.get(mid) and not ((RAW / f"{mid}.png").exists() and not args.force)}
    deadline = time.time() + 60 * 12
    while pending and time.time() < deadline:
        for mid in sorted(list(pending)):
            t = tasks[mid]
            try:
                res = request_json(f"{API}/jobs/recordInfo?taskId={urllib.parse.quote(t['taskId'])}", key)
            except Exception as err:  # transient network issue — retry next loop
                print(f"[{mid}] poll error: {err}")
                continue
            if res.get("code") != 200:
                print(f"[{mid}] recordInfo error: code={res.get('code')} msg={res.get('msg')}")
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
                    print(f"[{mid}] success but no resultUrls: {data.get('resultJson')}")
                    t["state"] = "fail"
                    pending.discard(mid)
                    continue
                out = RAW / f"{mid}.png"
                download(urls[0], out)
                t["resultUrl"] = urls[0]
                t["credits"] = data.get("creditsConsumed")
                t["costTime"] = data.get("costTime")
                print(f"[{mid}] ✓ saved {out.name} ({out.stat().st_size // 1024} KB, {data.get('creditsConsumed')} credits, {data.get('costTime')}s)")
                pending.discard(mid)
            elif state == "fail":
                print(f"[{mid}] ✗ task failed: {data.get('failCode')} {data.get('failMsg')}")
                pending.discard(mid)
            else:
                print(f"[{mid}] state={state}")
        save_tasks(tasks)
        if pending:
            time.sleep(4)
    if pending:
        print(f"Timed out waiting for: {sorted(pending)} (tasks saved; re-run to resume polling)")
        sys.exit(1)


if __name__ == "__main__":
    main()
