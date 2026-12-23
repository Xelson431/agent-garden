#!/usr/bin/env python3
"""Trim Seedream character PNGs, normalize height and export assets/sprites/<role>.png."""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW = Path(__file__).resolve().parent / "raw-chars"
OUT = ROOT / "assets" / "sprites"
ROLES = ["keeper", "artisan", "scout", "painter", "inspector", "warden", "gardener", "scribe", "starfarer", "helper"]
HEIGHT = 320
PAD = 4


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    report = []
    for role in ROLES:
        src = RAW / f"{role}.png"
        if not src.exists():
            print(f"  [{role}] missing raw sprite: {src}")
            continue
        im = Image.open(src).convert("RGBA")
        alpha = im.split()[-1]
        bbox = alpha.getbbox()
        if not bbox:
            print(f"  [{role}] empty alpha channel — skipped")
            continue
        crop = im.crop(bbox)
        w, h = crop.size
        new_h = HEIGHT
        new_w = max(1, round(w * new_h / h))
        crop = crop.resize((new_w, new_h), Image.LANCZOS)
        canvas = Image.new("RGBA", (new_w + PAD * 2, HEIGHT + PAD * 2), (0, 0, 0, 0))
        canvas.alpha_composite(crop, (PAD, PAD))
        out = OUT / f"{role}.png"
        canvas.save(out, optimize=True)
        report.append(f"{role}: {canvas.width}x{canvas.height} {out.stat().st_size // 1024} KB")
    print("\n".join(report))


if __name__ == "__main__":
    main()
