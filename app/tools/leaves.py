"""Draws the app's leaf sheet (`public/tex/leaves.webp`): one branch per species, with the shape and size of its leaf.

Everything comes from code, with no photos or licenses. Usage: uv run app/tools/hojas.py [vista.jpg]
"""

# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow", "numpy", "scipy"]
# ///
import math
import random
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

OUTPUT_DIR = Path(__file__).resolve().parents[1] / "public/tex/leaves.webp"
C, G = 512, 2  # side of each cell and how much larger it is drawn


# ---------- a leaf ----------
def outline_shape(shape):
    """Half width of the leaf along the midrib, from 0 (stalk) to 1 (tip), and how toothed the edges are."""
    t = np.linspace(0, 1, 90)
    if shape == "chestnut":  # long, pointed, serrated
        return t, 0.15 * np.sin(np.pi * t**0.85) ** 0.75 * (1 + 0.13 * ((t * 17) % 1))
    if shape == "oak":  # rounded lobes, wider toward the tip
        return t, 0.27 * np.sin(np.pi * t**1.35) ** 0.8 * (0.76 + 0.30 * np.abs(np.sin(t * np.pi * 4.6)))
    if shape == "birch":  # small rhombus
        return t, 0.36 * np.minimum(t / 0.3, ((1 - t) / 0.7) ** 1.1) * (1 + 0.12 * ((t * 11) % 1))
    if shape == "beech":  # smooth oval
        return t, 0.31 * np.sin(np.pi * t**0.92) ** 0.8
    if shape == "riparian":  # alder: round and blunt
        return t, 0.40 * np.sin(np.pi * np.minimum(1, t**1.1 * 0.97)) ** 0.6 * (1 + 0.06 * ((t * 13) % 1))
    if shape == "hazel":
        return t, 0.42 * np.sin(np.pi * t**0.85) ** 0.62 * (1 + 0.10 * ((t * 12) % 1))
    if shape == "eucalyptus":  # sickle
        return t, 0.075 * np.sin(np.pi * t**0.8) ** 0.8
    if shape == "bramble":
        return t, 0.33 * np.sin(np.pi * t**0.9) ** 0.75 * (1 + 0.14 * ((t * 12) % 1))
    raise ValueError(shape)


def sheet(shape, extent, rgb, rnd):
    """A leaf with the tip up: midrib, half the blade darker and an irregular edge."""
    g, L = 3, max(6, int(extent)) * 3
    if shape == "plane_tree":  # open hand with five lobes
        a = np.linspace(-2.75, 2.75, 160)
        r = 0.24 + 0.26 * np.abs(np.cos(a * 1.35)) ** 1.6 + 0.025 * np.abs(np.sin(a * 9))
        x, y = np.sin(a) * r * L, L * 0.62 - np.cos(a) * r * L * 1.1
        W = int(L * 1.1)
        pts = [(W / 2 + u, v) for u, v in zip(x, y)] + [(W / 2, L * 0.7)]
    else:
        t, w = outline_shape(shape)
        sickle = 0.10 * L * np.sin(np.pi * t) if shape == "eucalyptus" else 0 * t
        W = int(L * 0.95)
        pts = [(W / 2 + h - q * L, L * (1 - s)) for s, q, h in zip(t, w, sickle)] + [
            (W / 2 + h + q * L, L * (1 - s)) for s, q, h in zip(t[::-1], w[::-1], np.asarray(sickle)[::-1])
        ]
    im = Image.new("RGBA", (W, L), (*rgb, 0))
    d = ImageDraw.Draw(im)
    d.polygon(pts, fill=(*rgb, 255))
    dark_layer = Image.new("L", (W, L), 0)
    q = ImageDraw.Draw(dark_layer)
    q.rectangle([0, 0, W // 2, L], fill=46)
    for k in range(3, 10):
        y = L * (1 - k / 11)
        for s in (-1, 1):
            q.line([W / 2, y, W / 2 + s * L * 0.4, y - L * 0.16], fill=70, width=max(1, L // 90))
    black = Image.new("RGBA", (W, L), (*(int(v * 0.45) for v in rgb), 255))
    black.putalpha(Image.fromarray(np.minimum(np.asarray(dark_layer), np.asarray(im.getchannel("A")))))
    im.alpha_composite(black)
    light_tone = tuple(min(255, int(v * 1.25 + 14)) for v in rgb)
    ImageDraw.Draw(im).line(
        [W / 2, L * 0.98, W / 2, L * 0.08], fill=(*light_tone, 255), width=max(1, L // 45)
    ) if shape != "plane_tree" else None
    trim = im.getbbox()
    im = im.crop(trim)
    return im.resize((max(3, im.width * G // g), max(4, im.height * G // g)), Image.LANCZOS)


# ---------- branches ----------
def centerline(rnd, x, y, ang, extent, steps, curve, falls=0.0):
    p = [(x, y, ang)]
    for _ in range(steps):
        ang += rnd.uniform(-curve, curve) + falls * math.cos(ang)
        x, y = x + math.cos(ang) * extent / steps, y + math.sin(ang) * extent / steps
        p.append((x, y, ang))
    return p


def skeleton(rnd, falls=0.0, spread_factor=0.95, sides=8, extent=0.92, width=0.42):
    """A branch with twigs on both sides, getting shorter toward the tip."""
    L = C * G
    leader = centerline(rnd, L / 2, L * 0.99, -math.pi / 2 + rnd.uniform(-0.05, 0.05), L * extent, 24, 0.07)
    branches = [leader]
    for k in range(sides * 2):
        t = 0.10 + 0.82 * (k + rnd.random() * 0.6) / (sides * 2)
        x, y, a = leader[int(t * 24)]
        s = 1 if k % 2 else -1
        l = L * width * (math.sin(math.pi * min(1, 0.22 + t * 0.80)) ** 0.7) * rnd.uniform(0.8, 1.12)
        r = centerline(rnd, x, y, a + s * spread_factor * rnd.uniform(0.8, 1.15), l, 14, 0.08, falls)
        branches.append(r)
        for q in (5, 9):
            x, y, a = r[q]
            branches.append(centerline(rnd, x, y, a + rnd.choice((-1, 1)) * rnd.uniform(0.5, 0.9), l * 0.38, 7, 0.1, falls))
    return branches


def paint_branches(d, branches, rgb):
    for i, r in enumerate(branches):
        g = 9 if i == 0 else 4
        for k in range(len(r) - 1):
            d.line([r[k][0], r[k][1], r[k + 1][0], r[k + 1][1]], fill=(*rgb, 255), width=max(2, round(g * (1 - 0.8 * k / len(r)))))


def branch(seed, shape, n, extent, tones, wood=(74, 62, 48), droop=0.0, **k):
    """`tones`: (color, weight). The leaves at the back are painted first and darker: that gives the card volume."""
    rnd = random.Random(seed)
    im = Image.new("RGBA", (C * G, C * G))
    branches = skeleton(rnd, **k)
    paint_branches(ImageDraw.Draw(im), branches, wood)
    tips = [p for i, r in enumerate(branches) for p in (r[10:] if i == 0 else r[3:])]
    leaf_set = [[sheet(shape, extent * e, c, rnd) for e in (0.7, 0.85, 1.0, 1.12)] for c, _ in tones]
    for i in range(n):
        x, y, a = rnd.choice(tips)
        f = i / n
        h = rnd.choice(rnd.choices(leaf_set, [p for _, p in tones])[0])
        width = rnd.uniform(0.6, 1)  # seen more or less edge-on
        h = h.resize((max(3, int(h.width * width)), h.height), Image.BILINEAR)
        q = np.asarray(h).astype(float)
        q[..., :3] = np.clip(q[..., :3] * (0.42 + 0.66 * f + rnd.uniform(-0.09, 0.09)), 0, 255)
        ang = a + rnd.choice((-1, 1)) * rnd.uniform(0.15, 1.05)
        ang = ang + (math.pi / 2 - ang) * droop * rnd.uniform(0.6, 1)
        # the leaf grows from the twig: its base goes on the point, not its center
        L = h.height
        h = Image.fromarray(q.astype("uint8"), "RGBA").rotate(-math.degrees(ang) - 90, expand=True, resample=Image.BICUBIC)
        cx, cy = x + math.cos(ang) * L / 2, y + math.sin(ang) * L / 2
        px, py = int(cx - h.width / 2), int(cy - h.height / 2)
        if px < 2 or py < 2 or px + h.width > C * G - 2 or py + h.height > C * G - 2:
            continue
        im.alpha_composite(h, (px, py))
    return im.resize((C, C), Image.LANCZOS)


def pine(seed):
    """Branches with tufts of long needles, denser at the tip."""
    rnd = random.Random(seed)
    im = Image.new("RGBA", (C * G, C * G))
    d = ImageDraw.Draw(im)
    branches = skeleton(rnd, falls=-0.05, spread_factor=0.85, sides=7, width=0.40)
    paint_branches(d, branches, (92, 68, 50))
    tips = [p for i, r in enumerate(branches) for p in (r[8:] if i == 0 else r[4:])]
    n = 1500
    for i in range(n):
        x, y, a = rnd.choice(tips)
        light = 0.42 + 0.68 * i / n
        base = rnd.choice(((58, 82, 44), (66, 92, 50), (50, 74, 44), (86, 104, 56)))
        for _ in range(7):
            q, l = a + rnd.uniform(-0.95, 0.95), rnd.uniform(38, 74)
            v = light * rnd.uniform(0.8, 1.2)
            d.line([x, y, x + math.cos(q) * l, y + math.sin(q) * l], fill=(*(min(255, int(k * v)) for k in base), 255), width=3)
    return im.resize((C, C), Image.LANCZOS)


def gorse(seed):
    """Gorse and broom: stiff, prickly green stems, with the odd yellow flower."""
    rnd = random.Random(seed)
    L = C * G
    im = Image.new("RGBA", (L, L))
    d = ImageDraw.Draw(im)
    for i in range(170):
        f = i / 170
        x0 = L * (0.5 + rnd.gauss(0, 0.10))
        a = -math.pi / 2 + (x0 / L - 0.5) * 2.6 + rnd.gauss(0, 0.26)
        r = centerline(rnd, x0, L * 0.995, a, L * rnd.uniform(0.45, 0.90) * (1 - 0.35 * abs(a + math.pi / 2)), 26, 0.05)
        base = rnd.choice(((92, 112, 54), (106, 124, 62), (82, 102, 52), (128, 118, 72)))
        for k in range(26):
            t, light = k / 26, (0.38 + 0.7 * f)
            c = tuple(int(v * light * (0.55 + 0.6 * t)) for v in base)
            d.line([*r[k][:2], *r[k + 1][:2]], fill=(*c, 255), width=5 if k < 12 else 4)
            if k > 5:
                for _ in range(3):
                    q, l = r[k][2] + rnd.choice((-1, 1)) * rnd.uniform(0.4, 1.0), rnd.uniform(16, 34)
                    d.line([*r[k][:2], r[k][0] + math.cos(q) * l, r[k][1] + math.sin(q) * l], fill=(*c, 255), width=3)
                if f > 0.5 and t > 0.55 and rnd.random() < 0.10:
                    u, v = r[k][0] + rnd.uniform(-10, 10), r[k][1] + rnd.uniform(-10, 10)
                    d.ellipse([u - 7, v - 6, u + 7, v + 6], fill=(214, 172, 34, 255))
    return im.resize((C, C), Image.LANCZOS)


def tuft(seed, n, base, tip, high, curve):
    """Grass clump: curved blades with a dark root."""
    rnd = random.Random(seed)
    im = Image.new("RGBA", (C * G, C * G))
    d = ImageDraw.Draw(im)
    for i in range(n):
        f = i / n
        x = C * G * (0.5 + rnd.gauss(0, 0.17))
        h = C * G * high * rnd.uniform(0.45, 1) * (1 - 0.7 * abs(x / (C * G) - 0.5))
        side, w = rnd.uniform(-1, 1) * curve * h + (x - C * G / 2) * 0.35, rnd.uniform(4, 8) * G / 2
        tint, before = rnd.uniform(0.75, 1.2), None
        for s in range(13):
            t = s / 12
            px, py = x + side * t**2, C * G * 0.995 - h * t * (1 - 0.12 * t)
            c = [int(min(255, (b + (q - b) * t) * tint * (0.55 + 0.55 * f))) for b, q in zip(base, tip)]
            if before:
                d.line([*before, px, py], fill=(*c, 255), width=max(1, int(w * (1 - t) + 1)))
            before = (px, py)
    return im.resize((C, C), Image.LANCZOS)


def fern(seed, dried):
    """Bracken: triangular fronds that arch open. In autumn, almost all copper colored."""
    rnd = random.Random(seed)
    L = C * G
    im = Image.new("RGBA", (L, L))
    d = ImageDraw.Draw(im)
    for k in range(9):
        f = k / 9
        a = -math.pi / 2 + (rnd.random() - 0.5) * 1.7
        extent, light = L * rnd.uniform(0.50, 0.80), 0.55 + 0.55 * f
        base = (
            rnd.choice(((124, 92, 54), (104, 74, 42), (146, 116, 72)))
            if rnd.random() < dried
            else rnd.choice(((74, 100, 40), (92, 112, 46), (120, 118, 50)))
        )
        r = centerline(rnd, L / 2, L * 0.99, a, extent, 40, 0.02, 0.028)
        if a <= -math.pi / 2:  # the arc droops toward its own side
            r = [(L - x, y, math.pi - q) for x, y, q in centerline(rnd, L / 2, L * 0.99, -math.pi - a, extent, 40, 0.02, 0.028)]
        for s in range(40):
            t, (x, y, q) = s / 40, r[s]
            c = tuple(int(v * light * (0.7 + 0.45 * t)) for v in base)
            d.line([x, y, *r[s + 1][:2]], fill=(*(int(v * 0.65) for v in c), 255), width=4)
            if t < 0.26 or s % 2:
                continue
            pinna = extent * 0.24 * (1 - (t - 0.26) / 0.74) ** 0.9 + 6
            for side in (-1, 1):
                b = q + side * 1.15
                for j in range(1, 9):  # each pinna carries its own leaflets
                    u, w = x + math.cos(b) * pinna * j / 9, y + math.sin(b) * pinna * j / 9
                    l = pinna * 0.13 * (1 - j / 10) + 5
                    for m in (-1, 1):
                        d.line([u, w, u + math.cos(b + m * 1.0) * l, w + math.sin(b + m * 1.0) * l], fill=(*c, 255), width=5)
                d.line([x, y, x + math.cos(b) * pinna, y + math.sin(b) * pinna], fill=(*c, 255), width=3)
    return im.resize((C, C), Image.LANCZOS)


def bleed_edges(im):
    """Fills the color under the alpha with the neighbor's: without this the leaves come out with a halo."""
    a = np.asarray(im).astype(float)
    full = a[..., 3] > 128
    i = ndi.distance_transform_edt(~full, return_distances=False, return_indices=True)
    rgb = a[..., :3][tuple(i)]
    gentle = np.stack([ndi.gaussian_filter(rgb[..., k], 6) for k in range(3)], 2)
    rgb = np.where(full[..., None], rgb, gentle)
    r = Image.fromarray(np.clip(rgb, 0, 255).astype("uint8"))
    r.putalpha(im.getchannel("A"))
    return r


# Left to right and top to bottom, like `CELL` in src/valle/vegetacion.ts. Late October colors.
CELLS = [
    (
        branch,
        dict(
            seed=1,
            shape="chestnut",
            n=520,
            extent=62,
            tones=[((112, 124, 44), 4), ((158, 134, 44), 4), ((176, 116, 40), 2), ((128, 82, 34), 1)],
        ),
    ),
    (branch, dict(seed=2, shape="oak", n=760, extent=44, tones=[((88, 100, 42), 5), ((122, 108, 46), 4), ((138, 92, 42), 3)], sides=7)),
    (
        branch,
        dict(
            seed=3,
            shape="birch",
            n=900,
            extent=24,
            tones=[((176, 152, 44), 5), ((148, 142, 50), 4), ((196, 164, 58), 2)],
            wood=(70, 52, 48),
            droop=0.55,
            falls=0.10,
            spread_factor=0.75,
        ),
    ),
    (
        branch,
        dict(
            seed=4,
            shape="beech",
            n=900,
            extent=34,
            tones=[((150, 98, 46), 5), ((166, 120, 56), 4), ((122, 80, 42), 3), ((134, 124, 52), 4)],
        ),
    ),
    (branch, dict(seed=5, shape="riparian", n=720, extent=38, tones=[((64, 88, 38), 5), ((82, 102, 44), 4), ((112, 114, 48), 2)])),
    (pine, dict(seed=6)),
    (
        branch,
        dict(
            seed=7,
            shape="eucalyptus",
            n=620,
            extent=72,
            tones=[((84, 104, 74), 5), ((104, 120, 84), 3), ((72, 94, 70), 3), ((126, 92, 62), 1)],
            wood=(120, 92, 74),
            droop=0.75,
            falls=0.08,
        ),
    ),
    (branch, dict(seed=8, shape="hazel", n=820, extent=36, tones=[((86, 106, 44), 6), ((112, 120, 48), 4), ((146, 134, 50), 1.5)])),
    (tuft, dict(seed=9, n=330, base=(38, 52, 20), tip=(138, 158, 72), high=0.92, curve=0.35)),
    (tuft, dict(seed=10, n=260, base=(70, 58, 34), tip=(188, 165, 108), high=0.98, curve=0.45)),
    (fern, dict(seed=11, dried=0.25)),
    (
        branch,
        dict(
            seed=12,
            shape="bramble",
            n=700,
            extent=30,
            tones=[((52, 76, 32), 6), ((70, 88, 36), 4), ((104, 66, 40), 0.4), ((116, 104, 46), 0.8)],
            wood=(96, 58, 50),
            falls=0.16,
            spread_factor=1.1,
            width=0.46,
        ),
    ),
    (fern, dict(seed=13, dried=0.95)),
    (gorse, dict(seed=14)),
    (
        branch,
        dict(
            seed=15,
            shape="plane_tree",
            n=420,
            extent=58,
            tones=[((132, 126, 50), 4), ((164, 134, 54), 4), ((150, 104, 50), 3), ((96, 108, 44), 2)],
        ),
    ),
    (
        branch,
        dict(seed=16, shape="beech", n=720, extent=40, tones=[((44, 66, 32), 6), ((58, 80, 38), 4), ((74, 94, 44), 2)]),
    ),  # laurel and holly: green all year
]


def _cell(i):
    f, k = CELLS[i]
    cell = Image.new("RGBA", (C, C))
    cell.paste(f(**k).resize((C - 28, C - 14), Image.LANCZOS), (14, 14))  # margin: without it the neighbor bleeds into the mips
    return bleed_edges(cell)


def main():
    atlas = Image.new("RGBA", (C * 4, C * 4))
    with ProcessPoolExecutor(6) as p:
        for i, c in enumerate(p.map(_cell, range(len(CELLS)))):
            atlas.paste(c, (i % 4 * C, i // 4 * C))
    atlas.paste((128, 128, 128, 255), (0, 0, 13, 13))  # the point where the wood takes its texture from: opaque and gray
    atlas.save(OUTPUT_DIR, quality=84, method=6, exact=True)
    print(f"{OUTPUT_DIR.stat().st_size / 1e6:.2f} MB")
    if len(sys.argv) > 1:
        v = Image.new("RGB", atlas.size, (150, 170, 200))
        v.paste(atlas, (0, 0), atlas)
        v.save(sys.argv[1], quality=88)


if __name__ == "__main__":
    main()
