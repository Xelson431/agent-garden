#!/usr/bin/env python3
"""Slice AI-generated role animation sheets into crisp high-res pixel-art frames.

Reads tools/kie/raw-sheets/<role>-locomotion.png and <role>-actions.png
(produced by generate_sheets.py on a flat chroma-key background), removes the
background and baked shadows, segments each row into frames with projection
profiles, anchors every frame to a shared feet baseline, downsamples to a
136x144 pixel-art frame (character ~124 px tall), quantizes to one shared
48-color palette and writes:

  assets/sprites/sheets/<role>.png        combined sheet (rows = animations)
  assets/sprites/sheets/<role>.json       row layout + fps/loop metadata
  tools/kie/previews/sheets/<role>.jpg    labelled contact-sheet preview

Usage:
    python3 tools/kie/finalize_sheets.py --role keeper
    python3 tools/kie/finalize_sheets.py --all
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RAW = HERE / "raw-sheets"
OUT = ROOT / "assets" / "sprites" / "sheets"
PREV = HERE / "previews" / "sheets"
TASKS = HERE / "tasks-sheets.json"

FRAME_W, FRAME_H = 136, 144
GROUND_Y = 138
CENTER_X = 68
TARGET_H = 124  # standing character height in output pixels
PALETTE_COLORS = 48

SHEET_ROWS = [
    ("locomotion", ["walk_down", "walk_up", "walk_right"]),
    ("actions", ["idle", "work", "nap", "cheer"]),
]
ROW_FPS = {
    "walk_down": 10,
    "walk_up": 10,
    "walk_right": 10,
    "idle": 5,
    "work": 9,
    "nap": 5,
    "cheer": 10,
}
GREEN_ROLES = {"painter", "starfarer"}


def is_bg(p, chroma: str) -> bool:
    r, g, b = p
    if chroma == "green":
        return g > 185 and r < 125 and b < 125 and (g - r) > 80 and (g - b) > 80
    # magenta
    return r > 185 and b > 160 and g < 140 and (r - g) > 80 and (b - g) > 55


def is_shadow(p, chroma: str) -> bool:
    r, g, b = p
    if chroma == "green":
        return g > 85 and g < 215 and r < 130 and b < 130 and (g - r) > 45 and (g - b) > 45
    # magenta shadows: purple / dark pink
    return r > 80 and r < 238 and b > 70 and b < 238 and g < 125 and (r - g) > 45 and (b - g) > 35


def build_alpha(rgb: Image.Image, chroma: str) -> Image.Image:
    w, h = rgb.size
    pixels = list(rgb.getdata())
    n = w * h
    alpha = bytearray(b"\x01") * n
    for i, p in enumerate(pixels):
        if is_bg(p, chroma):
            alpha[i] = 0

    def shadow_neighbors(i: int):
        x = i % w
        if x > 0:
            yield i - 1
        if x < w - 1:
            yield i + 1
        if i >= w:
            yield i - w
        if i < n - w:
            yield i + w

    dq: deque[int] = deque()
    for i, p in enumerate(pixels):
        if alpha[i] == 1 and is_shadow(p, chroma):
            if any(alpha[j] == 0 for j in shadow_neighbors(i)):
                alpha[i] = 0
                dq.append(i)
    while dq:
        i = dq.popleft()
        for j in shadow_neighbors(i):
            if alpha[j] == 1 and is_shadow(pixels[j], chroma):
                alpha[j] = 0
                dq.append(j)

    lut = bytes([0, 255] + [255] * 254)
    return Image.frombytes("L", (w, h), alpha.translate(lut))


def runs_from_profile(values: list[int], threshold: int, min_gap: int, min_len: int) -> list[tuple[int, int]]:
    runs: list[tuple[int, int]] = []
    start: int | None = None
    last_on = -10_000
    for i, v in enumerate(values):
        on = v >= threshold
        if on:
            if start is None:
                start = i
            last_on = i
        elif start is not None and i - last_on > min_gap:
            if last_on - start + 1 >= min_len:
                runs.append((start, last_on + 1))
            start = None
    if start is not None and last_on - start + 1 >= min_len:
        runs.append((start, last_on + 1))
    return runs


def segment_sheet(alpha_img: Image.Image, expected_rows: int, log: list[str]) -> list[list[tuple[int, int, int, int]]]:
    """Return rows -> list of frame bboxes (global coords) sorted left to right."""
    w, h = alpha_img.size
    col_proj = list(alpha_img.resize((w, 1), Image.Resampling.BOX).getdata())
    cols = runs_from_profile(col_proj, 10, min_gap=10, min_len=36)
    if len(cols) != 6:
        log.append(f"col runs={len(cols)} -> fallback equal grid")
        cols = [(round(i * w / 6), round((i + 1) * w / 6)) for i in range(6)]
    rows_out: list[list[tuple[int, int, int, int]]] = []
    for r in range(expected_rows):
        row_frames: list[tuple[int, int, int, int]] = []
        for c, (x0, x1) in enumerate(cols):
            band = alpha_img.crop((x0, 0, x1, h))
            row_proj = list(band.resize((1, h), Image.Resampling.BOX).getdata())
            rr = runs_from_profile(row_proj, 10, min_gap=8, min_len=28)
            if len(rr) != expected_rows:
                # fallback: equal vertical slices
                rr = [(round(i * h / expected_rows), round((i + 1) * h / expected_rows)) for i in range(expected_rows)]
            y0, y1 = rr[r]
            cell = band.crop((0, y0, x1 - x0, y1))
            bbox = cell.getbbox()
            if bbox:
                gx0, gy0, gx1, gy1 = bbox
                row_frames.append((x0 + gx0, y0 + gy0, x0 + gx1, y0 + gy1))
        rows_out.append(row_frames)
    return rows_out


def edge_extend(rgb: Image.Image, alpha_img: Image.Image, passes: int = 2) -> Image.Image:
    """Fill transparent pixels' RGB from opaque neighbors to avoid resize halos."""
    w, h = rgb.size
    px = list(rgb.getdata())
    al = list(alpha_img.getdata())
    for _ in range(passes):
        new_px = px[:]
        new_al = al[:]
        for y in range(h):
            row = y * w
            for x in range(w):
                i = row + x
                if al[i] > 0:
                    continue
                rs = gs = bs = cnt = 0
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        j = ny * w + nx
                        if al[j] > 0:
                            r, g, b = px[j]
                            rs += r
                            gs += g
                            bs += b
                            cnt += 1
                if cnt:
                    new_px[i] = (rs // cnt, gs // cnt, bs // cnt)
                    new_al[i] = 1
        px, al = new_px, new_al
    return Image.frombytes("RGB", (w, h), bytes(c for p in px for c in p))


def frame_feet_cx(alpha_img: Image.Image, bbox: tuple[int, int, int, int]) -> float:
    x0, y0, x1, y1 = bbox
    h = y1 - y0
    strip = max(6, round(h * 0.025))
    crop = alpha_img.crop((x0, max(y0, y1 - strip), x1, y1))
    cw, ch = crop.size
    pxs = list(crop.getdata())
    sx = 0.0
    sw = 0
    for y in range(ch):
        for x in range(cw):
            v = pxs[y * cw + x]
            if v > 200:
                sx += x
                sw += 1
    if sw == 0:
        return (x0 + x1) / 2
    return x0 + sx / sw


def finalize_role(role: str, chroma: str, raw_dir: Path = RAW, out_dir: Path = OUT, preview_dir: Path = PREV) -> dict | None:
    log: list[str] = []
    sheets: list[tuple[str, list[str]]] = []
    for kind, rows in SHEET_ROWS:
        if (raw_dir / f"{role}-{kind}.png").exists():
            sheets.append((kind, rows))
    if not sheets:
        print(f"[{role}] no raw sheets found")
        return None

    placed_rows: list[tuple[str, Image.Image, int]] = []  # row name, composed RGBA frame-row canvas, frames count
    for kind, row_names in sheets:
        raw = Image.open(raw_dir / f"{role}-{kind}.png").convert("RGB")
        alpha_img = build_alpha(raw, chroma)
        rows = segment_sheet(alpha_img, len(row_names), log)

        # Standing reference height from the first row's median bbox height.
        first_heights = sorted(b[3] - b[1] for b in rows[0])
        if not first_heights:
            print(f"[{role}-{kind}] empty sheet after keying")
            continue
        stand_h = first_heights[len(first_heights) // 2]
        scale = TARGET_H / max(1.0, float(stand_h))

        for ri, name in enumerate(row_names):
            frames = rows[ri]
            if not frames:
                log.append(f"{name}: no frames")
                continue
            row_ground = max(b[3] for b in frames)
            row_canvas = Image.new("RGBA", (len(frames) * FRAME_W, FRAME_H), (0, 0, 0, 0))
            for ci, bbox in enumerate(frames):
                x0, y0, x1, y1 = bbox
                crop_rgb = raw.crop((x0, y0, x1, y1))
                crop_a = alpha_img.crop((x0, y0, x1, y1))
                ext = edge_extend(crop_rgb, crop_a, passes=2)
                a_l = crop_a.point(lambda v: 255 if v > 200 else 0)
                rgba = Image.merge("RGBA", (*ext.split(), a_l))
                tw = max(1, round((x1 - x0) * scale))
                th = max(1, round((y1 - y0) * scale))
                resized = rgba.resize((tw, th), Image.Resampling.LANCZOS)
                feet = frame_feet_cx(alpha_img, bbox)
                left = round(CENTER_X - (feet - x0) * scale)
                ground_offset = (row_ground - y1) * scale
                top = round(GROUND_Y - ground_offset - th)
                # keep the frame inside its cell (overflow only for extreme poses)
                left = max(0, min(FRAME_W - tw, left)) if tw <= FRAME_W else (FRAME_W - tw) // 2
                top = max(0, min(FRAME_H - th, top)) if th <= FRAME_H else (FRAME_H - th) // 2
                row_canvas.alpha_composite(resized, (ci * FRAME_W + left, top))
            placed_rows.append((name, row_canvas, len(frames)))

    if not placed_rows:
        print(f"[{role}] nothing placed")
        return None

    max_frames = max(c for _, _, c in placed_rows)
    sheet_w = max_frames * FRAME_W
    sheet_h = len(placed_rows) * FRAME_H
    sheet = Image.new("RGBA", (sheet_w, sheet_h), (0, 0, 0, 0))
    manifest_rows: dict[str, dict] = {}
    for ri, (name, row_canvas, count) in enumerate(placed_rows):
        sheet.alpha_composite(row_canvas, (0, ri * FRAME_H))
        manifest_rows[name] = {
            "row": ri,
            "frames": count,
            "fps": ROW_FPS.get(name, 8),
            "loop": True,
        }

    # Hard alpha + shared palette quantization.
    r, g, b, a = sheet.split()
    mask = a.point(lambda v: 255 if v >= 128 else 0)
    rgb = Image.merge("RGB", (r, g, b))
    quant = rgb.quantize(colors=PALETTE_COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
    final = Image.merge("RGBA", (*quant.split(), mask))

    out_dir.mkdir(parents=True, exist_ok=True)
    final.save(out_dir / f"{role}.png", optimize=True)
    manifest = {
        "role": role,
        "frameW": FRAME_W,
        "frameH": FRAME_H,
        "baselineY": GROUND_Y,
        "centerX": CENTER_X,
        "characterHeight": TARGET_H,
        "rows": manifest_rows,
    }
    (out_dir / f"{role}.json").write_text(json.dumps(manifest, indent=2) + "\n")

    # Preview (labelled, on a neutral dark background, 1.5×).
    preview_dir.mkdir(parents=True, exist_ok=True)
    z = 1.5
    scale_z = lambda v: round(v * z)  # noqa: E731
    label_h = 22
    prev = Image.new("RGB", (scale_z(sheet_w), len(placed_rows) * (scale_z(FRAME_H) + label_h)), (42, 50, 46))
    big = final.resize((scale_z(sheet_w), scale_z(sheet_h)), Image.Resampling.NEAREST)
    bg = Image.new("RGBA", big.size, (42, 50, 46, 255))
    bg.alpha_composite(big)
    draw = ImageDraw.Draw(bg)
    for ri, (name, _, count) in enumerate(placed_rows):
        oy = ri * (scale_z(FRAME_H) + label_h)
        # paste row shifted down by label band
        row_img = bg.crop((0, ri * scale_z(FRAME_H), scale_z(sheet_w), (ri + 1) * scale_z(FRAME_H)))
        prev.paste(row_img.convert("RGB"), (0, oy + label_h))
        draw_p = ImageDraw.Draw(prev)
        draw_p.text((6, oy + 4), f"{role} · {name} · {count}f @ {ROW_FPS.get(name, 8)}fps", fill=(255, 225, 150))
        for ci in range(1, 6):
            x = scale_z(ci * FRAME_W)
            draw_p.line([(x, oy + label_h), (x, oy + label_h + scale_z(FRAME_H))], fill=(70, 80, 74), width=1)
    prev.save(preview_dir / f"{role}.jpg", quality=90)
    print(f"[{role}] wrote {sheet_w}x{sheet_h} ({len(placed_rows)} rows, palette {PALETTE_COLORS}) rows={[n for n, _, _ in placed_rows]}")
    if log:
        print(f"[{role}] notes: " + "; ".join(log[:8]))
    return manifest


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--role", action="append")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--raw-dir", default=str(RAW))
    ap.add_argument("--out-dir", default=str(OUT))
    ap.add_argument("--preview-dir", default=str(PREV))
    args = ap.parse_args()
    tasks = {}
    if TASKS.exists():
        try:
            tasks = json.loads(TASKS.read_text())
        except Exception:
            tasks = {}
    raw_dir = Path(args.raw_dir)
    roles = args.role or []
    if args.all or not roles:
        roles = sorted({p.name.split("-")[0] for p in raw_dir.glob("*.png")})
    out_dir = Path(args.out_dir)
    for role in roles:
        task_chroma = tasks.get(f"{role}-locomotion", {}).get("chroma") or tasks.get(f"{role}-actions", {}).get("chroma")
        chroma = task_chroma or ("green" if role in GREEN_ROLES else "magenta")
        finalize_role(role, chroma, raw_dir=raw_dir, out_dir=out_dir, preview_dir=Path(args.preview_dir))
    # Rebuild the index of all finalized role sheets.
    index: dict[str, dict] = {}
    if out_dir.exists():
        for mf in sorted(out_dir.glob("*.json")):
            if mf.name == "index.json":
                continue
            try:
                data = json.loads(mf.read_text())
                if data.get("role") and data.get("rows"):
                    index[data["role"]] = data
            except Exception:
                pass
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "index.json").write_text(json.dumps({"roles": index}, indent=2) + "\n")
    print(f"[index] {len(index)} role sheet(s): {', '.join(sorted(index))}")


if __name__ == "__main__":
    main()
