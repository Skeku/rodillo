"""Prepares each house for the iPad: which side faces the street, which is a party wall, what elevation it sits at and what color its roof is."""

import zlib

import numpy as np
import shapely
from scipy.spatial import cKDTree

from .profile import sample_grid

CHURCH_TAGS = {"church", "chapel", "cathedral", "monastery"}
OSM_USE = {
    **{k: "industrial" for k in ("industrial", "warehouse", "hangar", "manufacture")},
    **{k: "agricultural" for k in ("barn", "farm_auxiliary", "shed", "stable", "granary")},
    **{k: "commerce" for k in ("retail", "commercial", "supermarket")},
    **{k: "civic" for k in ("school", "public", "train_station", "civic", "hospital", "university", "sports_centre")},
    "garage": "garage",
    "garages": "garage",
    "roof": "roofing",
    "carport": "roofing",
}


MAX_FLOORS = 60  # an absurd value in the map cannot hang the app


def area(p):
    q = np.roll(p, -1, 0)
    return float((p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum() / 2)


def inside(pl, q):
    """Which points of q (n x 2) fall inside the polygon."""
    a, b, s = pl, np.roll(pl, -1, 0), np.zeros(len(q), bool)
    for (x0, y0), (x1, y1) in zip(a, b):
        if y0 != y1:
            s ^= ((y0 > q[:, 1]) != (y1 > q[:, 1])) & (q[:, 0] < (x1 - x0) * (q[:, 1] - y0) / (y1 - y0) + x0)
    return s


def clean_up(p, tol=0.12):
    """No repeated or collinear points, and counterclockwise (north up)."""
    p = p[np.hypot(*(p - np.roll(p, 1, 0)).T) > 0.05]
    while len(p) > 3:
        a, b = np.roll(p, 1, 0), np.roll(p, -1, 0)
        d = b - a
        h = np.abs(d[:, 0] * (p - a)[:, 1] - d[:, 1] * (p - a)[:, 0]) / np.maximum(np.hypot(*d.T), 1e-6)
        i = int(h.argmin())
        if h[i] > tol:
            break
        p = np.delete(p, i, 0)
    return p if len(p) < 3 or area(p) > 0 else p[::-1]


class Neighbors:
    """Which building is at a point. If two overlap, the last one."""

    def __init__(self, plants):
        self.kdtree = shapely.STRtree([shapely.Polygon(p) for p in plants])

    def en(self, q, minus_sign=-1):
        out = np.full(len(q), -1)
        point, house = self.kdtree.query(shapely.points(q), predicate="within")
        valid = house != minus_sign
        np.maximum.at(out, point[valid], house[valid])
        return out


def merge_houses(portions, osm_elements, to_meters):
    """Catastro wins; OpenStreetMap supplies what is missing (churches, stations) and says what is a church."""
    houses = [{**p, "footprint": q} for p in portions if len(q := clean_up(p["footprint"])) > 2 and area(q) > 5]
    v = Neighbors([c["footprint"] for c in houses])
    for e in osm_elements:
        t = e.get("tags", {})
        if e["type"] != "way" or t.get("building", "no") == "no" or len(e.get("geometry", [])) < 4:
            continue
        p = clean_up(to_meters(e["geometry"])[:-1])
        if len(p) < 3 or area(p) < 5:
            continue
        kind, n = t["building"], t.get("building:levels", "")
        q = np.concatenate([p * k + p.mean(0) * (1 - k) for k in (0.15, 0.45, 0.8)])
        en = v.en(q)
        if (en >= 0).mean() > 0.25:
            if kind in CHURCH_TAGS or t.get("amenity") == "place_of_worship":
                for i in set(en[en >= 0]):
                    houses[i]["usage"] = "church"
            continue
        a = area(p)
        # No floor count in any map: derived from the size.
        floors = (
            int(min(MAX_FLOORS, max(1, round(float(n)))))
            if n.replace(".", "", 1).isdigit()
            else 1
            if a < 45 or a > 600
            else 3
            if a > 180
            else 2
        )
        usage = (
            "church"
            if kind in CHURCH_TAGS or t.get("amenity") == "place_of_worship"
            else OSM_USE.get(kind, "industrial" if a > 900 and not n else "dwelling")
        )
        houses.append({"id": f"building-{e['id']}", "house": e["id"] % (1 << 28), "footprint": p, "n": floors, "usage": usage, "year": 0})
    return houses


def _roof_color(photo, p):
    """Mean roof color in the orthophoto, `p` in pixels and row 0 to the south. Corners are left out: there is street or shadow there."""
    c = p.mean(0)
    x0, y0 = np.floor(p.min(0)).astype(int)
    x1, y1 = np.ceil(p.max(0)).astype(int)
    if x0 < 0 or y0 < 0 or x1 >= photo.shape[1] or y1 >= photo.shape[0]:
        return None
    y, x = np.mgrid[y0 : y1 + 1, x0 : x1 + 1]
    q = np.stack([x.ravel() + 0.5, y.ravel() + 0.5], 1)
    m = inside(c + (p - c) * 0.85, q)
    if m.sum() < 4:
        return None
    a = photo[y0 : y1 + 1, x0 : x1 + 1].reshape(-1, 3)[m].astype(float)
    light = a.sum(1)
    a = a[light >= np.quantile(light, 0.4)]  # half in the sun
    return "%02x%02x%02x" % tuple(int(round(v)) for v in np.median(a, 0))


def describe(houses, streets: cKDTree | None, z, z_step):
    """Adds to each house: `sides`, one code per wall, and `elevation` of the ground floor.

    Codes: c faces the street, l free, m party wall with another house, and 1 to 9 or z the floor up to which another volume of the same one covers it.
    """
    v = Neighbors([c["footprint"] for c in houses])
    group = list(range(len(houses)))

    def find_root(i):
        while group[i] != i:
            group[i] = i = group[group[i]]
        return i

    for i, c in enumerate(houses):
        p, points, sides = c["footprint"], [], []
        for a, b in zip(p, np.roll(p, -1, 0)):
            d = b - a
            extent = float(np.hypot(*d))
            n = np.array([d[1], -d[0]]) / extent  # outward, counterclockwise
            k = max(1, int(round(extent / 0.8)))
            t = (np.arange(k) + 0.5) / k
            q = a + d * t[:, None]
            other = v.en(q + n * 0.45, i)
            code = []
            for j, o in enumerate(other):
                if o < 0:
                    code.append("l")
                elif houses[o]["house"] == c["house"]:
                    group[find_root(i)] = find_root(int(o))
                    code.append(str(min(9, houses[o]["n"])) if houses[o]["n"] < 10 else "z")
                else:
                    code.append("m")
            # Consecutive segments; those under 1.2 m are drawing noise and merge with the neighbor.
            tr = []
            for j, x in enumerate(code):
                if tr and tr[-1][0] == x:
                    tr[-1][2] = j + 1
                else:
                    tr.append([x, j, j + 1])
            while (
                len(tr) > 1
                and (short := min(range(len(tr)), key=lambda j: tr[j][2] - tr[j][1])) is not None
                and (tr[short][2] - tr[short][1]) * extent / k < 1.2
            ):
                neighbor = (
                    short - 1
                    if short and (short == len(tr) - 1 or tr[short - 1][2] - tr[short - 1][1] >= tr[short + 1][2] - tr[short + 1][1])
                    else short + 1
                )
                tr[neighbor][1], tr[neighbor][2] = min(tr[neighbor][1], tr[short][1]), max(tr[neighbor][2], tr[short][2])
                del tr[short]
            for x, j0, j1 in tr:
                if x == "l" and streets is not None and extent > 2:
                    m = a + d * (j0 + j1) / 2 / k
                    if streets.query(m + n * 7)[0] < 7.5:
                        x = "c"
                points.append(a + d * j0 / k)
                sides.append(x)
        c["footprint"], c["sides"] = np.array(points), "".join(sides)
    # A Catastro reference may join a house and a barn up the hillside: they are only the same if they touch.
    name = {}
    for i, c in enumerate(houses):
        name[find_root(i)] = min(c["id"], name.get(find_root(i), c["id"]))
    # The measured height stretches the whole house evenly: volume by volume, gaps would open between them.
    measurements = {}
    for i, c in enumerate(houses):
        if c.get("h"):
            a, warehouse = area(c["footprint"]), c["usage"] == "industrial" and area(c["footprint"]) > 110
            s = measurements.setdefault(find_root(i), [0.0, 0.0])
            s[0] += a * c["h"]
            s[1] += a * (6.7 + 3.4 * (c["n"] - 1) if warehouse else 1.15 + 2.9 * c["n"])
    for i, c in enumerate(houses):
        if find_root(i) in measurements and c["usage"] != "church":
            s = measurements[find_root(i)]
            c["q"] = round(min(1.25, max(0.8, s[0] / s[1])), 3)
    for i, c in enumerate(houses):
        c["house"] = zlib.crc32(name[find_root(i)].encode()) >> 4
    # All volumes of a house share the ground: that of the street facade or, failing that, of the upper part.
    elevations = {}
    for i, c in enumerate(houses):
        q = c["footprint"]
        h = sample_grid(z, z_step, (q + np.roll(q, -1, 0)) / 2)
        elevations.setdefault(find_root(i), []).extend(
            (x == "c", float(y), float(np.hypot(*s))) for x, y, s in zip(c["sides"], h, np.roll(q, -1, 0) - q)
        )
    for i, c in enumerate(houses):
        m = elevations[find_root(i)]
        street = [(y, w) for x, y, w in m if x]
        c["elevation"] = (
            sum(y * w for y, w in street) / sum(w for _, w in street) if street else float(np.quantile([y for _, y, _ in m], 0.8))
        )
    return houses


def roofs(houses, photo, source_color):
    """`roof`: color of each roof. The photo, at 1 m per pixel."""
    for c in houses:
        c["roof"] = _roof_color(photo, c["footprint"] - source_color)


def measure(houses, heights, source_color, step=2.5):
    """Real height of each volume, and matching floors. `h`, in meters; without it there is no reliable measurement (new construction, demolition, tiny volume)."""
    from PIL import Image, ImageDraw

    n = 0
    for c in houses:
        c.pop("h", None)
        q = (c["footprint"] - source_color) / step
        x0, y0 = np.floor(q.min(0)).astype(int)
        x1, y1 = np.ceil(q.max(0)).astype(int) + 1
        if x0 < 0 or y0 < 0 or y1 > heights.shape[0] or x1 > heights.shape[1]:
            continue
        # Four samples per cell: only cells with half inside count.
        im = Image.new("L", ((x1 - x0) * 4, (y1 - y0) * 4))
        ImageDraw.Draw(im).polygon([((x - x0) * 4, (y - y0) * 4) for x, y in q], fill=1)
        inside = np.asarray(im, float).reshape(y1 - y0, 4, x1 - x0, 4).mean((1, 3)) > 0.5
        v = heights[y0:y1, x0:x1][inside]
        if len(v) < 3 or (v > 1).mean() < 0.6:
            continue
        h = float(np.median(v[v > 1]))
        if c["usage"] == "church":  # the bell tower is whatever rises above the nave
            high = np.where(inside & (heights[y0:y1, x0:x1] > h + 3.5))
            if 1 <= len(high[0]) <= 0.45 * inside.sum():
                d = np.roll(c["footprint"], -1, 0) - c["footprint"]
                j = int(np.hypot(*d.T).argmax())
                c["tower"] = (
                    float((high[1].mean() + x0 + 0.5) * step + source_color[0]),
                    float((high[0].mean() + y0 + 0.5) * step + source_color[1]),
                    float(np.clip(np.sqrt(len(high[0])) * step, 3, 6.5)),
                    float(heights[y0:y1, x0:x1][high].max()),
                )
                c["spin"] = round(float(np.degrees(np.arctan2(d[j, 0], d[j, 1]))) % 90, 1)
            continue
        high = 6.2 + 3.4 * (c["n"] - 1) if c["usage"] == "industrial" and area(c["footprint"]) > 110 else 3.6 + 2.9 * (c["n"] - 1)
        if not 2 <= h <= 90:
            continue
        if c["usage"] != "industrial" and abs(h - high) > 2.6:
            c["n"] = int(min(MAX_FLOORS, max(1, round((h - 0.9) / 2.95))))
            n += 1
        c["h"] = round(h, 1)
    return n
