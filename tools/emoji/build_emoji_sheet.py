#!/usr/bin/env python3
"""Generate the single pixel-art emoji sheet used by speech bubbles and FX.

    assets/icons/emoji/emoji-sheet.png   (8 x 7 grid of 96x96 cells = 768x672)
    assets/icons/emoji/emoji-sheet.json  (code -> frame rect, in the same order as EMOJI in sprites.ts)

Every icon is hand-drawn in code at 24x24 logical pixels and nearest-upscaled 4x
(no anti-aliasing, no downloads, no the legacy emoji set). Re-run after editing an icon:

    python3 tools/emoji/build_emoji_sheet.py
    python3 tools/emoji/build_emoji_sheet.py --preview /tmp/emoji-preview

Dependencies: Pillow.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "assets/icons/emoji"

LOGICAL = 24          # drawing grid
CELL = 96             # exported cell size (LOGICAL * SCALE)
SCALE = CELL // LOGICAL
COLS, ROWS = 8, 7

# name -> the legacy emoji set-style code key (the keys used by EMOJI in src/web/game/sprites.ts).
ORDER: list[tuple[str, str]] = [
    ("wrench", "1f527"), ("hammer", "1f528"), ("laptop", "1f4bb"), ("gear", "2699"),
    ("memo", "1f4dd"), ("book", "1f4d6"), ("feather", "1fab6"), ("palette", "1f3a8"),
    ("magnifier", "1f50e"), ("globe", "1f310"), ("envelope", "2709"), ("sparkles", "2728"),
    ("check", "2705"), ("question", "2753"), ("hourglass", "23f3"), ("alert", "2757"),
    ("sleep", "1f4a4"), ("boom", "1f4a5"), ("thinking", "1f914"), ("party", "1f389"),
    ("incoming", "1f4e8"), ("barrier", "1f6a7"), ("satellite", "1f4e1"), ("search", "1f50d"),
    ("testtube", "1f9ea"), ("cards", "1f5c2"), ("pen", "1f58a"), ("herb", "1f33f"),
    ("droplet", "1f4a7"), ("coffee", "2615"), ("bug", "1f41b"), ("compass", "1f9ed"),
    ("shield", "1f6e1"), ("lantern", "1f3ee"), ("telescope", "1f52d"), ("scroll", "1f4dc"),
    ("clipboard", "1f4cb"), ("robot", "1f916"), ("speech", "1f4ac"), ("eyes", "1f440"),
    ("sleepy", "1f634"), ("rocket", "1f680"), ("fire", "1f525"), ("star", "2b50"),
    ("brush", "1f58c"), ("map", "1f5fa"), ("briefcase", "1f4bc"), ("dart", "1f3af"),
    ("tools", "1f6e0"), ("theatre", "1f3ad"),
]

# ---------------------------------------------------------------------------
#  Palette (warm cozy garden: ink, cream, oranges, leaves, sky)
# ---------------------------------------------------------------------------
INK = "#2b2019"
INK_SOFT = "#6b4f3a"
CREAM = "#fff3d6"
PAPER = "#f2ddb6"
TAN = "#e3c48f"
WHITE = "#fffaf0"
ORANGE = "#f6b24a"
GOLD = "#e0a437"
PEACH = "#ef9a5a"
ROSE = "#ef8c7c"
RED = "#dd5848"
DEEP_RED = "#b23a34"
YELLOW = "#ffd95a"
LEMON = "#ffe89a"
TEAL = "#58c7c0"
MINT = "#a8ead8"
SKY = "#9cc4ff"
BLUE = "#6f8ff5"
NAVY = "#3d4f8a"
DUSK = "#34415e"
GREEN = "#7cc46a"
FOREST = "#3f8f4f"
LIME = "#b8e07a"
LILAC = "#b79cf7"
PURPLE = "#7d63c9"
BROWN = "#a06a43"
WOOD = "#c98d55"
DARKWOOD = "#7a4e30"
STEEL = "#c7d2e0"
GREY = "#93a0b2"
SLATE = "#5f6f85"
PINK = "#f7a8c4"
GLASS = "#e6f3ff"
LENS = "#cfe8ff"

W = LOGICAL


def rgb(hex_color: str, alpha: int = 255) -> tuple[int, int, int, int]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)


class Pix:
    """Tiny aliased pixel canvas (24x24) with an ink-outline sticker pass."""

    def __init__(self) -> None:
        self.im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    def _sync(self) -> "Pix":
        self.d = ImageDraw.Draw(self.im)
        return self

    # ----- primitives (PIL rectangles/ellipses are inclusive of both corners) -----
    def rect(self, x0, y0, x1, y1, c) -> "Pix":
        self.d.rectangle([x0, y0, x1, y1], fill=rgb(c))
        return self

    def px(self, x, y, w, h, c) -> "Pix":
        self.d.rectangle([x, y, x + w - 1, y + h - 1], fill=rgb(c))
        return self

    def ell(self, x0, y0, x1, y1, c=None, outline=None, width=1) -> "Pix":
        self.d.ellipse(
            [x0, y0, x1, y1],
            fill=rgb(c) if c else None,
            outline=rgb(outline) if outline else None,
            width=width,
        )
        return self

    def rrect(self, x0, y0, x1, y1, radius, c) -> "Pix":
        self.d.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=rgb(c))
        return self

    def poly(self, pts, c) -> "Pix":
        self.d.polygon(pts, fill=rgb(c))
        return self

    def line(self, pts, c, w=1) -> "Pix":
        self.d.line(pts, fill=rgb(c), width=w)
        return self

    def arc(self, x0, y0, x1, y1, start, end, c, w=1) -> "Pix":
        self.d.arc([x0, y0, x1, y1], start=start, end=end, fill=rgb(c), width=w)
        return self

    # ----- pixel glyph stamps (for '?', '!', 'zZ', dots) -----
    def stamp(self, x, y, art, c) -> "Pix":
        for j, row in enumerate(art):
            for i, ch in enumerate(row):
                if ch != ".":
                    self.px(x + i, y + j, 1, 1, c)
        return self

    # ----- alpha cuts (holes show the bubble / background through) -----
    def _punch(self, mask_fill) -> "Pix":
        mask = Image.new("L", (W, W), 255)
        md = ImageDraw.Draw(mask)
        mask_fill(md)
        self.im.putalpha(ImageChops.multiply(self.im.getchannel("A"), mask))
        return self._sync()

    def cut_poly(self, pts) -> "Pix":
        return self._punch(lambda md: md.polygon(pts, fill=0))

    def cut_rect(self, x0, y0, x1, y1) -> "Pix":
        return self._punch(lambda md: md.rectangle([x0, y0, x1, y1], fill=0))

    def cut_ell(self, x0, y0, x1, y1) -> "Pix":
        return self._punch(lambda md: md.ellipse([x0, y0, x1, y1], fill=0))

    # ----- compositing -----
    def paste(self, other: "Pix") -> "Pix":
        self.im.alpha_composite(other.im)
        return self._sync()

    def paste_clip(self, other: "Pix", x0, y0, x1, y1) -> "Pix":
        crop = other.im.crop((x0, y0, x1 + 1, y1 + 1))
        layer = Pix()
        layer.im.paste(crop, (x0, y0))
        self.im.alpha_composite(layer.im)
        return self._sync()

    def outlined(self, color=INK) -> "Pix":
        """1px ink sticker outline around every opaque pixel of this layer."""
        alpha = self.im.getchannel("A")
        dil = alpha.filter(ImageFilter.MaxFilter(3))
        ink = Image.new("RGBA", (W, W), rgb(color))
        ink.putalpha(dil)
        ink.alpha_composite(self.im)
        out = Pix()
        out.im = ink
        return out._sync()

    def art(self) -> Image.Image:
        return self.im


def star_pts(cx, cy, n, r_out, r_in, rot=-90.0):
    import math

    pts = []
    for k in range(n * 2):
        ang = math.radians(rot + k * 180.0 / n)
        r = r_out if k % 2 == 0 else r_in
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    return pts


def star4(p: Pix, cx, cy, r, c, waist=0.30) -> Pix:
    return p.poly(star_pts(cx, cy, 4, r, r * waist), c)


# ---------------------------------------------------------------------------
#  Icons (each returns a 24x24 RGBA image)
# ---------------------------------------------------------------------------

def ic_wrench():
    p = Pix()
    p.line([(5, 20), (13, 12)], STEEL, w=4)
    p.ell(3, 17, 8, 22, STEEL)
    p.ell(11, 2, 20, 11, STEEL)
    # open jaw notch toward the top-right corner
    p.cut_poly([(15, 5), (22, 0), (23, 6), (19, 10), (15, 9)])
    return p.outlined().art()


def ic_hammer():
    p = Pix()
    p.line([(5, 20), (15, 10)], WOOD, w=3)
    p.ell(2, 17, 7, 22, WOOD)
    p.poly([(10, 5), (14, 1), (22, 9), (18, 13)], STEEL)
    p.line([(13, 4), (19, 10)], GREY, w=1)
    return p.outlined().art()


def ic_laptop():
    p = Pix()
    p.rrect(4, 3, 19, 14, 2, STEEL)
    p.rect(6, 5, 17, 12, DUSK)
    p.px(8, 7, 4, 1, TEAL)
    p.px(8, 9, 7, 1, CREAM)
    p.px(8, 11, 5, 1, ORANGE)
    p.poly([(2, 16), (21, 16), (19, 20), (5, 20)], STEEL)
    p.px(10, 17, 5, 1, GREY)
    return p.outlined().art()


def ic_gear():
    p = Pix()
    p.px(9, 1, 6, 5, GOLD)
    p.px(9, 18, 6, 5, GOLD)
    p.px(1, 9, 5, 6, GOLD)
    p.px(18, 9, 5, 6, GOLD)
    p.px(4, 4, 4, 4, GOLD)
    p.px(16, 4, 4, 4, GOLD)
    p.px(4, 16, 4, 4, GOLD)
    p.px(16, 16, 4, 4, GOLD)
    p.ell(4, 4, 19, 19, GOLD)
    p.ell(5, 5, 18, 12, ORANGE)  # top light
    p.ell(6, 7, 16, 17, GOLD)
    p.cut_ell(9, 9, 14, 14)
    return p.outlined().art()


def ic_memo():
    p = Pix()
    p.rect(5, 4, 19, 21, CREAM)
    p.rect(5, 4, 19, 7, ORANGE)
    for x in (7, 11, 15):
        p.rect(x, 2, x + 1, 4, STEEL)
    for y in (10, 13, 16, 19):
        p.rect(9, y, 17, y, TAN)
    return p.outlined().art()


def ic_book():
    p = Pix()
    p.poly([(2, 7), (11, 8), (11, 21), (2, 20)], RED)
    p.poly([(13, 8), (22, 7), (22, 20), (13, 21)], RED)
    p.poly([(3, 8), (11, 9), (11, 20), (3, 19)], CREAM)
    p.poly([(13, 9), (21, 8), (21, 19), (13, 20)], PAPER)
    for y in (11, 14, 17):
        p.line([(5, y), (9, y + 1)], TAN, 1)
        p.line([(15, y + 1), (19, y)], TAN, 1)
    p.rect(15, 8, 16, 12, TEAL)
    return p.outlined().art()


def ic_feather():
    p = Pix()
    p.poly([(7, 18), (8, 11), (11, 6), (16, 3), (20, 3), (20, 8), (17, 12), (12, 16), (8, 18)], MINT)
    p.poly([(13, 7), (16, 4), (19, 4), (19, 8), (16, 10)], TEAL)
    p.line([(4, 21), (18, 5)], INK, 1)
    p.line([(10, 15), (12, 17)], INK, 1)
    p.line([(13, 11), (15, 13)], INK, 1)
    return p.outlined().art()


def ic_palette():
    p = Pix()
    p.ell(2, 5, 21, 19, PAPER)
    p.cut_ell(14, 13, 18, 17)
    p.ell(4, 9, 7, 12, RED)
    p.ell(8, 5, 11, 8, ORANGE)
    p.ell(12, 4, 15, 7, YELLOW)
    p.ell(16, 8, 19, 11, TEAL)
    p.ell(5, 14, 8, 17, BLUE)
    p.ell(10, 13, 13, 16, GREEN)
    return p.outlined().art()


def ic_magnifier():
    p = Pix()
    p.line([(14, 14), (20, 20)], ROSE, w=4)
    p.ell(3, 3, 16, 16, LENS)
    p.ell(3, 3, 16, 16, outline=INK, width=2)
    p.line([(6, 9), (6, 7), (8, 5)], WHITE, 1)
    p.px(8, 9, 5, 2, RED)
    p.px(9, 7, 2, 6, RED)
    return p.outlined().art()


def ic_globe():
    p = Pix()
    p.ell(3, 3, 20, 20, BLUE)
    p.poly([(6, 7), (10, 5), (12, 8), (10, 11), (7, 11), (5, 9)], GREEN)
    p.poly([(13, 12), (17, 10), (19, 13), (17, 17), (13, 17), (12, 14)], GREEN)
    p.ell(8, 14, 10, 16, GREEN)
    p.line([(5, 9), (7, 6)], LIME, 1)
    return p.outlined().art()


def ic_envelope():
    p = Pix()
    p.rect(3, 6, 20, 18, CREAM)
    p.line([(3, 7), (11, 12), (12, 12), (20, 7)], INK, 1)
    p.line([(4, 17), (10, 13)], TAN, 1)
    p.line([(19, 17), (13, 13)], TAN, 1)
    p.px(11, 12, 2, 2, RED)
    return p.outlined().art()


def ic_sparkles():
    p = Pix()
    star4(p, 7.5, 14.5, 6.5, YELLOW, waist=0.34)
    star4(p, 18, 6, 4, ORANGE, waist=0.34)
    star4(p, 18.5, 17.5, 2.8, CREAM, waist=0.38)
    return p.outlined().art()


def ic_check():
    p = Pix()
    p.poly([(4, 12), (6, 10), (9, 15), (18, 5), (20, 7), (9, 19)], GREEN)
    p.line([(18, 6), (9, 15)], LIME, 1)
    return p.outlined().art()


QUESTION_ART = [
    "..####....",
    ".######...",
    "##....##..",
    "##.....##.",
    ".......##.",
    "......##..",
    ".....##...",
    "....##....",
    "....##....",
    "..........",
    "....##....",
    "....##....",
    "....##....",
]


def ic_question():
    p = Pix()
    p.ell(2, 2, 21, 21, YELLOW)
    p.ell(3, 3, 20, 12, LEMON)
    p.stamp(7, 5, QUESTION_ART, INK)
    return p.outlined().art()


def ic_hourglass():
    p = Pix()
    p.rect(5, 2, 18, 4, WOOD)
    p.rect(5, 19, 18, 21, WOOD)
    p.poly([(6, 5), (17, 5), (13, 11), (17, 18), (6, 18), (10, 11)], GLASS)
    p.poly([(8, 6), (15, 6), (12, 10)], YELLOW)
    p.poly([(7, 18), (16, 18), (12, 13)], YELLOW)
    p.px(11, 11, 1, 4, YELLOW)
    p.line([(7, 18), (16, 18)], GOLD, 1)
    return p.outlined().art()


def ic_alert():
    p = Pix()
    p.poly([(12, 2), (22, 21), (1, 21)], YELLOW)
    p.poly([(12, 5), (19, 19), (5, 19)], ORANGE)
    p.px(10, 8, 4, 8, INK)
    p.px(10, 17, 4, 3, INK)
    return p.outlined().art()


def ic_sleep():
    p = Pix()
    # big Z
    p.rect(9, 8, 20, 11, BLUE)
    p.poly([(17, 12), (21, 12), (13, 17), (9, 17)], BLUE)
    p.rect(8, 18, 19, 21, BLUE)
    # small z
    p.rect(1, 1, 5, 2, TEAL)
    p.poly([(4, 3), (6, 3), (3, 5), (1, 5)], TEAL)
    p.rect(1, 5, 5, 6, TEAL)
    return p.outlined().art()


def ic_boom():
    p = Pix()
    p.poly(star_pts(12, 12, 10, 11, 5.8, rot=-80), RED)
    p.poly(star_pts(12, 12, 10, 8.6, 4.6, rot=-80), ORANGE)
    p.poly(star_pts(12, 12, 8, 6.2, 3.4, rot=-70), YELLOW)
    p.ell(9, 9, 14, 14, CREAM)
    return p.outlined().art()


def ic_thinking():
    p = Pix()
    p.ell(6, 3, 17, 14, CREAM)
    p.ell(2, 5, 10, 13, CREAM)
    p.ell(14, 5, 21, 13, CREAM)
    p.ell(5, 7, 16, 14, CREAM)
    p.px(7, 8, 2, 2, INK)
    p.px(11, 8, 2, 2, INK)
    p.px(15, 8, 2, 2, INK)
    p.ell(4, 15, 7, 18, CREAM)
    p.ell(2, 19, 4, 21, CREAM)
    return p.outlined().art()


def ic_party():
    p = Pix()
    # cone
    p.poly([(3, 20), (7, 10), (15, 15)], ORANGE)
    p.px(7, 16, 2, 1, CREAM)
    p.px(9, 13, 1, 2, TEAL)
    p.px(10, 15, 2, 2, CREAM)
    # streamers + confetti
    p.line([(11, 9), (13, 5), (11, 3)], RED, 2)
    p.line([(16, 10), (19, 8), (21, 10)], TEAL, 2)
    p.px(17, 2, 2, 2, BLUE)
    p.px(20, 4, 2, 2, YELLOW)
    p.px(13, 12, 2, 2, LILAC)
    p.px(19, 14, 2, 2, RED)
    p.px(10, 3, 2, 2, GREEN)
    return p.outlined().art()


def ic_incoming():
    p = Pix()
    p.px(10, 2, 4, 7, ORANGE)
    p.poly([(6, 8), (17, 8), (11.5, 14)], ORANGE)
    p.poly([(2, 13), (8, 13), (10, 16), (13, 16), (15, 13), (21, 13), (21, 20), (2, 20)], STEEL)
    p.line([(3, 18), (20, 18)], GREY, 1)
    return p.outlined().art()


def ic_barrier():
    p = Pix()
    p.rect(2, 6, 21, 12, CREAM)
    stripes = Pix()
    for a in (2, 9, 16):
        stripes.poly([(a, 6), (a + 4, 6), (a, 12), (a - 4, 12)], ORANGE)
    p.paste_clip(stripes, 2, 6, 21, 12)
    p.rect(4, 12, 7, 21, WOOD)
    p.rect(16, 12, 19, 21, WOOD)
    p.rect(3, 19, 8, 21, DARKWOOD)
    p.rect(15, 19, 20, 21, DARKWOOD)
    return p.outlined().art()


def ic_satellite():
    p = Pix()
    # solar panels (grid of cells)
    p.rect(1, 8, 7, 15, BLUE)
    p.rect(16, 8, 22, 15, BLUE)
    for x in (1, 16):
        p.line([(x + 3, 8), (x + 3, 15)], SKY, 1)
        p.line([(x, 11), (x + 6, 11)], SKY, 1)
        p.line([(x, 14), (x + 6, 14)], SKY, 1)
    # struts
    p.rect(7, 11, 8, 12, GREY)
    p.rect(15, 11, 16, 12, GREY)
    # body
    p.rrect(8, 7, 15, 16, 2, STEEL)
    p.rect(10, 9, 13, 12, TEAL)
    p.px(10, 9, 2, 1, MINT)
    p.rect(10, 14, 13, 14, GREY)
    # antenna + beacon
    p.line([(12, 7), (12, 4)], INK, 1)
    p.ell(10, 1, 13, 4, ORANGE)
    # signal wave
    p.arc(13, 0, 22, 9, -90, 0, TEAL, 2)
    return p.outlined().art()


def ic_search():
    p = Pix()
    p.line([(14, 14), (20, 20)], BLUE, w=4)
    p.ell(2, 2, 16, 16, LENS)
    p.ell(2, 2, 16, 16, outline=INK, width=2)
    p.line([(6, 9), (6, 6), (9, 5)], WHITE, 2)
    return p.outlined().art()


def ic_testtube():
    p = Pix()
    p.rect(8, 4, 16, 15, GLASS)
    p.ell(8, 13, 16, 21, GLASS)
    p.rect(7, 2, 17, 4, STEEL)
    # liquid fills the rounded bottom from y=10 down
    p.rect(9, 10, 15, 15, TEAL)
    p.ell(9, 14, 15, 19, TEAL)
    p.px(10, 11, 2, 2, MINT)
    p.px(13, 14, 1, 1, MINT)
    p.px(10, 15, 1, 1, MINT)
    p.px(10, 6, 1, 3, WHITE)
    p.px(14, 6, 1, 1, GREY)
    p.px(14, 8, 1, 1, GREY)
    return p.outlined().art()


def ic_cards():
    back = Pix()
    back.rect(7, 3, 21, 16, LILAC)
    back.rect(9, 1, 13, 4, LILAC)
    back.line([(9, 6), (11, 6)], CREAM, 1)
    p = Pix()
    p.paste(back.outlined())
    front = Pix()
    front.rect(2, 7, 17, 21, CREAM)
    front.rect(4, 4, 8, 7, CREAM)
    front.rect(5, 11, 14, 12, INK_SOFT)
    front.rect(5, 14, 12, 15, TAN)
    front.rect(5, 17, 10, 18, TAN)
    p.paste(front.outlined())
    return p.art()


def ic_pen():
    p = Pix()
    p.poly([(3, 21), (5, 15.5), (8, 18.5)], CREAM)
    p.poly([(5, 15.5), (8, 18.5), (17, 9.5), (14, 6.5)], ORANGE)
    p.poly([(14, 6.5), (17, 9.5), (18, 8.5), (15, 5.5)], STEEL)
    p.poly([(15, 5.5), (18, 8.5), (21, 5.5), (18, 2.5)], PINK)
    p.line([(8, 14), (15, 7)], LEMON, 1)
    p.px(3, 20, 2, 2, INK)
    return p.outlined().art()


def ic_herb():
    p = Pix()
    p.ell(9, 2, 15, 8, GREEN)
    p.ell(2, 8, 10, 12, GREEN)
    p.ell(14, 6, 22, 10, GREEN)
    p.ell(3, 13, 11, 17, GREEN)
    p.ell(13, 12, 21, 16, GREEN)
    p.ell(4, 18, 10, 21, GREEN)
    p.ell(14, 17, 20, 20, GREEN)
    p.line([(12, 21), (12, 7)], FOREST, 1)
    p.line([(12, 11), (8, 10)], FOREST, 1)
    p.line([(12, 10), (16, 8)], FOREST, 1)
    p.line([(12, 15), (9, 15)], FOREST, 1)
    p.line([(12, 15), (15, 14)], FOREST, 1)
    return p.outlined().art()


def ic_droplet():
    p = Pix()
    p.ell(5, 9, 19, 22, BLUE)
    p.poly([(12, 2), (16, 9), (7, 9)], BLUE)
    p.ell(8, 12, 11, 15, WHITE)
    p.px(7, 17, 1, 2, WHITE)
    p.ell(4, 16, 20, 22, BLUE)
    p.ell(8, 13, 11, 16, WHITE)
    return p.outlined().art()


def ic_coffee():
    p = Pix()
    p.ell(3, 18, 21, 22, STEEL)  # saucer
    p.ell(14, 10, 21, 16, outline=BROWN, width=2)  # handle
    p.poly([(5, 9), (17, 9), (16, 19), (6, 19)], CREAM)
    p.ell(5, 7, 17, 11, BROWN)
    p.ell(7, 8, 15, 10, DARKWOOD)
    p.line([(8, 6), (7, 4), (8, 2)], GREY, 1)
    p.line([(12, 6), (11, 4), (12, 2)], GREY, 1)
    return p.outlined().art()


def ic_bug():
    p = Pix()
    p.line([(9, 5), (6, 2)], INK, 1)
    p.line([(15, 5), (18, 2)], INK, 1)
    p.line([(5, 11), (1, 9)], INK, 2)
    p.line([(5, 15), (1, 15)], INK, 2)
    p.line([(5, 18), (2, 21)], INK, 2)
    p.line([(19, 11), (23, 9)], INK, 2)
    p.line([(19, 15), (23, 15)], INK, 2)
    p.line([(19, 18), (22, 21)], INK, 2)
    p.ell(5, 9, 19, 21, RED)
    p.ell(9, 4, 15, 9, INK)
    p.line([(12, 10), (12, 20)], INK, 1)
    p.px(7, 12, 2, 2, INK)
    p.px(15, 12, 2, 2, INK)
    p.px(7, 16, 2, 2, INK)
    p.px(15, 16, 2, 2, INK)
    return p.outlined().art()


def ic_compass():
    p = Pix()
    p.ell(2, 2, 21, 21, GOLD)
    p.ell(4, 4, 19, 19, CREAM)
    p.px(11, 5, 2, 2, INK)
    p.px(11, 17, 2, 2, INK)
    p.px(5, 11, 2, 2, INK)
    p.px(17, 11, 2, 2, INK)
    p.poly([(11.5, 19), (15, 12), (8, 12)], STEEL)
    p.poly([(11.5, 4), (15, 12), (8, 12)], RED)
    p.px(11, 11, 2, 2, INK)
    return p.outlined().art()


def ic_shield():
    p = Pix()
    p.poly([(12, 2), (21, 5), (21, 12), (18, 17), (12, 22), (6, 17), (3, 12), (3, 5)], BLUE)
    p.poly([(12, 5), (18, 7), (18, 12), (16, 15.5), (12, 19), (8, 15.5), (6, 12), (6, 7)], SKY)
    star4(p, 12, 12, 5, CREAM, waist=0.38)
    return p.outlined().art()


def ic_lantern():
    p = Pix()
    p.px(10, 1, 4, 2, INK)
    p.rect(9, 2, 14, 4, DARKWOOD)
    p.ell(3, 4, 20, 19, ORANGE)
    p.ell(8, 7, 15, 16, YELLOW)
    p.line([(5, 8), (18, 8)], PEACH, 1)
    p.line([(4, 11.5), (19, 11.5)], PEACH, 1)
    p.line([(5, 15), (18, 15)], PEACH, 1)
    p.rect(9, 18, 14, 20, DARKWOOD)
    p.rect(11, 20, 12, 22, RED)
    p.px(8, 2, 1, 1, INK)
    p.px(15, 2, 1, 1, INK)
    return p.outlined().art()


def ic_telescope():
    p = Pix()
    p.line([(12, 13), (5, 22)], BROWN, 2)
    p.line([(12, 13), (19, 22)], BROWN, 2)
    p.line([(12, 13), (12, 22)], DARKWOOD, 2)
    p.poly([(3, 11), (6, 15), (21, 7), (18, 3)], GOLD)
    p.poly([(15, 5), (18, 3), (21, 7), (19, 8)], TEAL)
    p.rect(2, 12, 4, 15, STEEL)
    p.line([(6, 11), (17, 5)], LEMON, 1)
    return p.outlined().art()


def ic_scroll():
    p = Pix()
    p.rect(6, 6, 18, 19, CREAM)
    p.rect(4, 3, 20, 6, TAN)
    p.rect(4, 18, 20, 21, TAN)
    p.ell(2, 2, 5, 7, WOOD)
    p.ell(19, 2, 22, 7, WOOD)
    p.ell(2, 17, 5, 22, WOOD)
    p.ell(19, 17, 22, 22, WOOD)
    for y in (9, 12, 15):
        p.rect(8, y, 16, y, INK_SOFT if y == 9 else TAN)
    return p.outlined().art()


def ic_clipboard():
    p = Pix()
    p.rrect(4, 3, 20, 22, 2, WOOD)
    p.rect(6, 7, 18, 20, CREAM)
    p.rect(8, 1, 16, 5, STEEL)
    p.px(11, 2, 2, 2, GREY)
    for y in (9, 12, 15, 18):
        p.px(7, y, 1, 2, GREEN)
        p.px(8, y + 1, 2, 1, GREEN)
        p.rect(11, y + 1, 16, y + 1, INK_SOFT if y == 9 else TAN)
    return p.outlined().art()


def ic_robot():
    p = Pix()
    p.rect(11, 3, 12, 5, STEEL)
    p.ell(10, 1, 13, 3, RED)
    p.rect(2, 10, 4, 14, ORANGE)
    p.rect(19, 10, 21, 14, ORANGE)
    p.rrect(4, 5, 19, 18, 2, STEEL)
    p.rect(6, 8, 17, 15, DUSK)
    p.rect(8, 9, 10, 12, TEAL)
    p.rect(13, 9, 15, 12, TEAL)
    p.rect(9, 13, 14, 14, CREAM)
    p.px(8, 10, 1, 1, WHITE)
    p.px(13, 10, 1, 1, WHITE)
    return p.outlined().art()


def ic_speech():
    p = Pix()
    p.poly([(7, 15), (7, 22), (12, 15)], CREAM)
    p.rrect(3, 4, 20, 17, 4, CREAM)
    p.px(7, 9, 2, 2, INK)
    p.px(11, 9, 2, 2, INK)
    p.px(15, 9, 2, 2, INK)
    return p.outlined().art()


def ic_eyes():
    p = Pix()
    p.ell(2, 6, 11, 19, WHITE)
    p.ell(12, 6, 21, 19, WHITE)
    p.ell(2, 6, 11, 19, outline=INK, width=1)
    p.ell(12, 6, 21, 19, outline=INK, width=1)
    p.ell(7, 10, 10, 15, DUSK)
    p.ell(14, 10, 17, 15, DUSK)
    p.px(7, 11, 1, 2, WHITE)
    p.px(14, 11, 1, 2, WHITE)
    return p.outlined().art()


def ic_sleepy():
    p = Pix()
    p.ell(2, 4, 19, 21, YELLOW)
    p.ell(3, 5, 16, 11, LEMON)
    # closed eyes
    p.px(5, 12, 1, 1, INK)
    p.px(6, 13, 2, 1, INK)
    p.px(8, 12, 1, 1, INK)
    p.px(12, 12, 1, 1, INK)
    p.px(13, 13, 2, 1, INK)
    p.px(15, 12, 1, 1, INK)
    # open sleepy mouth
    p.ell(8, 16, 12, 19, INK)
    p.ell(9, 17, 11, 18, ROSE)
    # drifting z's
    p.px(18, 2, 4, 1, BLUE)
    p.px(20, 3, 1, 1, BLUE)
    p.px(19, 4, 1, 1, BLUE)
    p.px(18, 5, 4, 1, BLUE)
    p.px(21, 0, 2, 1, TEAL)
    p.px(22, 1, 1, 1, TEAL)
    p.px(21, 2, 2, 1, TEAL)
    return p.outlined().art()


def ic_rocket():
    p = Pix()
    # fins
    p.poly([(6, 15), (2, 12), (3, 18), (7, 17)], RED)
    p.poly([(10, 18), (14, 22), (8, 21), (8, 18)], RED)
    # flame
    p.poly([(8, 17), (8, 22), (11, 19), (10, 18)], ORANGE)
    p.poly([(8.5, 18), (8.5, 20.5), (10, 19)], YELLOW)
    # body
    p.poly([(6, 15), (14, 7), (20, 4), (17, 10), (9, 18)], CREAM)
    # nose cone
    p.poly([(15, 6), (20, 4), (17, 10), (16, 9)], RED)
    # window
    p.ell(9, 10, 14, 15, SKY)
    p.ell(9, 10, 14, 15, outline=INK, width=1)
    p.px(10, 11, 2, 1, WHITE)
    return p.outlined().art()


def ic_fire():
    p = Pix()
    p.poly([(12, 2), (16, 6), (18, 9), (20, 13), (19, 17), (16, 20), (12, 22), (8, 20), (5, 17), (4, 13), (6, 10), (8, 8), (9, 11), (10, 6)], "#e8603c")
    p.poly([(12, 8), (15, 11), (16, 15), (15, 18), (12, 20), (9, 18), (8, 15), (9, 12), (10, 10)], ORANGE)
    p.poly([(12, 12), (14, 15), (13, 19), (11, 19), (10, 15)], YELLOW)
    p.px(11, 16, 2, 2, CREAM)
    return p.outlined().art()


def ic_star():
    p = Pix()
    p.poly(star_pts(12, 12.5, 5, 10.5, 4.6), YELLOW)
    p.poly(star_pts(12, 12.5, 5, 6, 2.6), LEMON)
    p.px(9, 8, 2, 1, WHITE)
    return p.outlined().art()


def ic_brush():
    p = Pix()
    p.line([(4, 20), (11, 13)], WOOD, w=3)
    p.ell(2, 18, 5, 22, WOOD)
    p.poly([(10, 9), (13, 12), (15, 10), (12, 7)], STEEL)
    p.poly([(12, 7), (15, 10), (21, 4), (18, 1)], TEAL)
    p.poly([(18, 1), (21, 4), (22, 3), (19, 0)], TEAL)
    p.line([(13, 6), (18, 2)], MINT, 1)
    return p.outlined().art()


def ic_map():
    p = Pix()
    p.poly([(2, 6), (8, 4), (8, 19), (2, 21)], CREAM)
    p.poly([(8, 4), (15, 6), (15, 21), (8, 19)], PAPER)
    p.poly([(15, 6), (21, 4), (21, 19), (15, 21)], CREAM)
    p.line([(8, 4), (8, 19)], TAN, 1)
    p.line([(15, 6), (15, 21)], TAN, 1)
    p.line([(4, 16), (8, 12), (12, 14), (15, 11)], RED, 1)
    p.line([(15, 11), (17, 9)], RED, 1)
    p.ell(14, 5, 19, 10, RED)
    p.poly([(15, 8), (16, 12), (18, 8)], RED)
    p.px(16, 7, 2, 2, CREAM)
    return p.outlined().art()


def ic_briefcase():
    p = Pix()
    p.rect(8, 4, 15, 9, BROWN)
    p.cut_rect(10, 5, 13, 8)
    p.rrect(2, 9, 21, 20, 2, BROWN)
    p.line([(3, 13), (20, 13)], DARKWOOD, 1)
    p.rect(5, 11, 7, 14, GOLD)
    p.rect(16, 11, 18, 14, GOLD)
    p.px(12, 10, 2, 2, TAN)
    return p.outlined().art()


def ic_dart():
    p = Pix()
    p.ell(2, 5, 19, 22, RED)
    p.ell(4.5, 7.5, 16.5, 19.5, CREAM)
    p.ell(7, 10, 14, 17, TEAL)
    p.ell(9, 12, 12, 15, YELLOW)
    p.line([(20, 4), (11, 13)], INK, 2)
    p.poly([(16, 2), (22, 2), (22, 8), (19, 6), (18, 4)], TEAL)
    p.px(10, 12, 2, 2, YELLOW)
    return p.outlined().art()


def ic_tools():
    p = Pix()
    sd = Pix()
    sd.poly([(3, 6), (6, 3), (11, 8), (8, 11)], ORANGE)
    sd.line([(8, 9), (19, 20)], STEEL, w=2)
    sd.px(19, 19, 2, 2, STEEL)
    p.paste(sd.outlined())
    wr = Pix()
    wr.line([(5, 19), (14, 10)], STEEL, w=4)
    wr.ell(3, 17, 8, 22, STEEL)
    wr.ell(12, 2, 21, 11, STEEL)
    wr.cut_poly([(16, 5), (23, 0), (24, 6), (20, 10), (16, 9)])
    p.paste(wr.outlined())
    return p.art()


def ic_theatre():
    p = Pix()
    sad = Pix()
    sad.ell(12, 4, 21, 19, SKY)
    sad.px(14, 9, 2, 2, INK)
    sad.px(18, 9, 2, 2, INK)
    sad.line([(15, 15), (16, 14), (17, 14), (18, 15)], INK, 1)
    p.paste(sad.outlined())
    happy = Pix()
    happy.ell(3, 7, 13, 22, CREAM)
    happy.px(6, 12, 2, 1, INK)
    happy.px(10, 12, 2, 1, INK)
    happy.line([(6, 17), (7, 18), (8, 19), (9, 19), (10, 18), (11, 17)], INK, 1)
    happy.px(5, 14, 1, 2, ROSE)
    happy.px(11, 14, 1, 2, ROSE)
    p.paste(happy.outlined())
    return p.art()


ICONS = {
    "wrench": ic_wrench, "hammer": ic_hammer, "laptop": ic_laptop, "gear": ic_gear,
    "memo": ic_memo, "book": ic_book, "feather": ic_feather, "palette": ic_palette,
    "magnifier": ic_magnifier, "globe": ic_globe, "envelope": ic_envelope, "sparkles": ic_sparkles,
    "check": ic_check, "question": ic_question, "hourglass": ic_hourglass, "alert": ic_alert,
    "sleep": ic_sleep, "boom": ic_boom, "thinking": ic_thinking, "party": ic_party,
    "incoming": ic_incoming, "barrier": ic_barrier, "satellite": ic_satellite, "search": ic_search,
    "testtube": ic_testtube, "cards": ic_cards, "pen": ic_pen, "herb": ic_herb,
    "droplet": ic_droplet, "coffee": ic_coffee, "bug": ic_bug, "compass": ic_compass,
    "shield": ic_shield, "lantern": ic_lantern, "telescope": ic_telescope, "scroll": ic_scroll,
    "clipboard": ic_clipboard, "robot": ic_robot, "speech": ic_speech, "eyes": ic_eyes,
    "sleepy": ic_sleepy, "rocket": ic_rocket, "fire": ic_fire, "star": ic_star,
    "brush": ic_brush, "map": ic_map, "briefcase": ic_briefcase, "dart": ic_dart,
    "tools": ic_tools, "theatre": ic_theatre,
}


def build_sheet() -> tuple[Image.Image, list[list[str]], list[tuple[str, str]]]:
    assert len(ORDER) == len(ICONS) == 50
    assert len(ORDER) <= COLS * ROWS
    sheet = Image.new("RGBA", (COLS * CELL, ROWS * CELL), (0, 0, 0, 0))
    cells: list[list[str]] = [[""] * COLS for _ in range(ROWS)]
    for idx, (name, code) in enumerate(ORDER):
        col, row = idx % COLS, idx // COLS
        cell = ICONS[name]().resize((CELL, CELL), Image.NEAREST)
        sheet.paste(cell, (col * CELL, row * CELL))
        cells[row][col] = name
    return sheet, cells, ORDER


def write_preview(sheet: Image.Image, cells, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    font = ImageFont.load_default()
    pad, label_h = 10, 14
    grid = Image.new("RGBA", (COLS * CELL, ROWS * (CELL + label_h)), (255, 255, 255, 0))
    for r in range(ROWS):
        for c in range(COLS):
            name = cells[r][c]
            x, y = c * CELL, r * (CELL + label_h)
            bg = (244, 232, 208, 255) if (r + c) % 2 == 0 else (236, 222, 194, 255)
            if name:
                cell = sheet.crop((c * CELL, r * CELL, (c + 1) * CELL, (r + 1) * CELL))
                ImageDraw.Draw(grid).rectangle([x, y, x + CELL - 1, y + CELL - 1], fill=bg)
                grid.alpha_composite(cell, (x, y))
                ImageDraw.Draw(grid).text((x + 4, y + CELL + 1), name, fill=(43, 32, 25, 255), font=font)
            else:
                ImageDraw.Draw(grid).rectangle([x, y, x + CELL - 1, y + CELL - 1], fill=(220, 208, 184, 255))
    grid.convert("RGB").save(out_dir / "sheet-grid.png")

    # actual-size strips: 38px (bubble), 26px (fx), 20px (tiny) on paper + lilac + dark
    sizes = [38, 26, 20]
    bgs = [(255, 253, 246, 255), (247, 243, 255, 255), (43, 32, 25, 255)]
    width = 50 * 42 + 16
    strip = Image.new("RGBA", (width, len(sizes) * len(bgs) * 46 + 8), (255, 255, 255, 255))
    y = 4
    for sz in sizes:
        for bg in bgs:
            ImageDraw.Draw(strip).rectangle([0, y, width, y + 44], fill=bg)
            for i, (name, _code) in enumerate(ORDER):
                icon = ICONS[name]()
                full = icon.resize((CELL, CELL), Image.NEAREST)
                # box-filter downscale approximates GPU mipmapped sampling
                sm = full.resize((sz, sz), Image.LANCZOS)
                strip.alpha_composite(sm, (8 + i * 42, y + (44 - sz) // 2))
            y += 46
    strip.convert("RGB").save(out_dir / "strips.png")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", metavar="DIR", help="also write contact-sheet previews to DIR")
    args = ap.parse_args()

    sheet, cells, order = build_sheet()
    OUT.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT / "emoji-sheet.png", optimize=True)

    frames = {}
    for idx, (_name, code) in enumerate(order):
        col, row = idx % COLS, idx // COLS
        assert code not in frames, f"duplicate code {code}"
        frames[code] = {"x": col * CELL, "y": row * CELL, "w": CELL, "h": CELL}
    meta = {
        "image": "emoji-sheet.png",
        "cell": CELL,
        "cols": COLS,
        "rows": ROWS,
        "logical": LOGICAL,
        "order": [name for name, _code in order],
        "frames": frames,
    }
    (OUT / "emoji-sheet.json").write_text(json.dumps(meta, indent=2) + "\n")
    print(f"wrote {OUT/'emoji-sheet.png'} ({sheet.width}x{sheet.height}) and emoji-sheet.json ({len(frames)} frames)")
    if args.preview:
        write_preview(sheet, cells, Path(args.preview))
        print(f"previews in {args.preview}")


if __name__ == "__main__":
    main()
