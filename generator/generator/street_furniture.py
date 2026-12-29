"""What is beside the road: street lamps, crosswalks, road signs, poles with their cable, bus stops, parked cars, mine headframes.

What is in OpenStreetMap goes in its place. What the map almost never has (a village's street lamps, cars) is distributed sensibly and
always the same way for the same place.
"""

import zlib

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon

from . import street
from .profile import sample_grid
from .road_trace import _s

LAMP_SPACING, SQUARE = 30.0, 5.6


def _rng(*v):
    """0 to 1, fixed for the same place."""
    return zlib.crc32(",".join(f"{x:.1f}" if isinstance(x, float) else str(x) for x in v).encode()) / 2**32


class Streets:
    """Where the nearest roadway is and which way it runs."""

    def __init__(self, edges, elevations):
        self.a, p, y, t, w, d = [], [], [], [], [], []
        for a in edges:
            if a.tunnel or a.id not in elevations or _s(a.points)[-1] < 1:
                continue
            s = _s(a.points)
            x = np.linspace(0, s[-1], max(2, int(s[-1] / 2) + 1))
            q = np.stack([np.interp(x, s, a.points[:, i]) for i in (0, 1)], 1)
            v = np.gradient(q, axis=0)
            p.append(q)
            y.append(np.interp(x, s, elevations[a.id]))
            t.append(v / np.maximum(np.hypot(*v.T), 1e-6)[:, None])
            w.append(np.full(len(x), a.width))
            d.append(np.full(len(x), len(self.a)))
            self.a.append(a)
        if not p:  # all in tunnel: a street very far away and nothing to put next to it
            p, y, t, w, d, self.a = (
                [np.full((1, 2), -1e9)],
                [np.zeros(1)],
                [np.array([[1.0, 0.0]])],
                [np.ones(1)],
                [np.zeros(1, int)],
                [edges[0]],
            )
        self.p, self.y, self.t, self.w, self.total_count = (np.concatenate(v) for v in (p, y, t, w, d))
        self.kdtree = cKDTree(self.p)

    def near(self, q):
        """(distance to centerline, point, elevation, direction, width, edge)."""
        d, i = self.kdtree.query(q)
        return float(d), self.p[i], float(self.y[i]), self.t[i], float(self.w[i]), self.a[self.total_count[i]]


def _heading(v):
    return round(float(np.degrees(np.arctan2(v[0], v[1]))) % 360, 1)


def zebra_crossing(c: Streets, q, sup):
    """Stripes along the direction of travel, spread across the width. Returns quads."""
    d, p, _, t, w, a = c.near(q)
    if d > 3 or a.bridge or a.kind.removesuffix("_link") in ("path", "footway", "track", "cycleway"):
        return []
    n = np.array([t[1], -t[0]])
    out = []
    for x in np.arange(-w / 2 + 0.25, w / 2 - 0.5, 1.0):
        k = np.array([p + n * (x + u) + t * v for u, v in ((0, -2), (0.5, -2), (0.5, 2), (0, 2))])
        if sup.inside(k).all():
            out.append(k)
    return out


def gather(road_trace, osm_elements, to_meters, elevations, z, z_step, sup, houses, sidewalks):
    """elementos: `sources.DETAIL_FILTERS`. casas: footprints. aceras: [(points n x 2, elevation, outward normal, half width,
    where to park)] of what is ridden.

    Returns (cosas, cebras). Each thing: {t: type, p: point, y: elevation, r: heading, …}.
    """
    street_net = [*road_trace.edges, *(a for a in road_trace.others if a.id in elevations)]
    c, things, crosswalks, done_items = Streets(street_net, elevations), [], [], set()
    centerline = cKDTree(road_trace.centerline)
    wall_points = (
        cKDTree(
            np.concatenate([np.concatenate([a + (np.roll(p, -1, 0) - p) * k for k in (0, 0.25, 0.5, 0.75)]) for p in houses for a in (p,)])
        )
        if houses
        else None
    )
    ground = lambda q: float(sample_grid(z, z_step, np.asarray(q)[None])[0])
    blocks = shapely.STRtree([shapely.make_valid(shapely.Polygon(p)) for p in houses if len(p) > 2])
    # True distance to the house, which is 0 inside. Against sampled walls, those in the middle and those of a long wall slipped through.
    ensure_clear = lambda q, m=0.6: (
        not sup.inside(np.asarray(q)[None])[0] and not len(blocks.query(shapely.Point(q), "dwithin", distance=m))
    )
    near = lambda q, m: centerline.query(q)[0] < m

    def base(q, y):
        """The street elevation only holds if the ground is there; on an embankment, the foot is lower down."""
        g = ground(q)
        return y if abs(g - y) < 0.3 else g

    def at_edge(q, outside=0.9):
        """Moves a pole the map puts on the roadway to its side."""
        d, p, y, t, w, _ = c.near(q)
        n = np.array([t[1], -t[0]])
        side = 1.0 if (q - p) @ n >= 0 else -1.0
        return (q if d > w / 2 + 0.4 else p + n * side * (w / 2 + outside)), t * side, n * side, y, d

    street_lamps = []
    for e in osm_elements:
        g, kind = e.get("tags", {}), e["type"]
        if kind == "node":
            q = to_meters([e])[0]
            h = g.get("highway")
            if not near(q, 700):
                continue
            if h == "crossing" and g.get("crossing") not in ("no", "unmarked") and g.get("crossing:markings") != "no":
                if near(q, 400):
                    k = zebra_crossing(c, q, sup)
                    crosswalks += k
                    if k:
                        d, p, y, t, w, _ = c.near(q)
                        n = np.array([t[1], -t[0]])
                        for side in (1, -1):  # the sign, before the crosswalk and on the right of whoever is arriving
                            s = p + n * side * (w / 2 + 0.8) - t * side * 2.8
                            if ensure_clear(s):
                                things.append({"t": "signal", "k": "step", "p": s, "y": base(s, y), "r": _heading(-t * side)})
            elif h == "street_lamp" and near(q, 400):
                s, t, n, y, d = at_edge(q)
                if ensure_clear(s, 0.3):
                    street_lamps.append(s)
                    things.append({"t": "streetLamp", "p": s, "y": base(s, y), "r": _heading(-n)})
            elif h in ("stop", "give_way", "traffic_signals") and near(q, 300):
                d, p, y, t, w, a = c.near(q)
                if d > 4:
                    continue
                toward = g.get("direction") or g.get("traffic_signals:direction")
                if toward == "backward":
                    t = -t
                elif toward != "forward" and np.hypot(*(p - a.points[0])) < np.hypot(*(p - a.points[-1])):
                    t = -t  # you give way where the street ends
                s = p + np.array([t[1], -t[0]]) * (w / 2 + 0.8)
                if ensure_clear(s):
                    things.append(
                        {
                            "t": "trafficLight" if h == "traffic_signals" else "signal",
                            "k": {"stop": "stop", "give_way": "yield"}.get(h, ""),
                            "p": s,
                            "y": base(s, y),
                            "r": _heading(-t),
                        }
                    )
            elif h == "bus_stop" and near(q, 300):
                s, t, n, y, d = at_edge(q, 1.3)
                if ensure_clear(s, 1.0):
                    things.append(
                        {
                            "t": "halt" if g.get("shelter") == "yes" else "signal",
                            "k": "bus",
                            "p": s,
                            "y": base(s, y),
                            "r": _heading(-n if g.get("shelter") == "yes" else -t),
                        }
                    )
            elif g.get("name") and (
                g.get("man_made") in ("mineshaft", "headframe") or g.get("building") == "headframe"
            ):  # unnamed mine shafts almost never keep their headframe
                things.append({"t": "pylon", "p": q, "y": ground(q), "r": 20.0})
            elif g.get("man_made") == "chimney":
                things.append({"t": "smokestack", "p": q, "y": ground(q), "r": 0.0, "h": 28})
            elif (
                g.get("amenity") in ("bench", "waste_basket", "recycling", "fountain", "drinking_water", "telephone")
                and near(q, 80)
                and ensure_clear(q, 0.3)
            ):
                k = {"bench": "bank", "recycling": "bins", "fountain": "source", "drinking_water": "source"}.get(g["amenity"], "litterBin")
                d, p, y, t, w, _ = c.near(q)
                things.append({"t": k, "p": q, "y": ground(q), "r": _heading(p - q)})
        elif kind == "way" and len(e.get("geometry", [])) > 1:
            if g.get("power") in ("line", "minor_line"):
                p = to_meters(e["geometry"])
                raised = g["power"] == "line"
                p = np.array([at_edge(q)[0] if sup.inside(q[None])[0] else q for q in p])  # a pole does not stand in the roadway
                v = [(q, ground(q)) for q in p]
                for i, (q, y) in enumerate(v):
                    if e["nodes"][i] in done_items or not near(q, 1200 if raised else 500):
                        continue
                    done_items.add(e["nodes"][i])
                    t = p[min(i + 1, len(p) - 1)] - p[max(i - 1, 0)]
                    things.append({"t": "tower" if raised else "post", "p": q, "y": y, "r": _heading(t)})
                for (a, already), (b, yb) in zip(v, v[1:]):
                    if near((a + b) / 2, 700 if raised else 350) and np.hypot(*(b - a)) < 900:
                        things.append({"t": "cable", "p": a, "y": already, "r": 0.0, "b": b, "yb": yb, "k": "raised" if raised else ""})
            elif g.get("amenity") == "parking" and g.get("parking", "surface") == "surface":
                _park_cars(to_meters(e["geometry"]), c, things, near, ground, wall_points)
            elif g.get("man_made") == "chimney" or g.get("man_made") in ("mineshaft", "headframe") or g.get("building") == "headframe":
                q = to_meters(e["geometry"]).mean(0)
                things.append(
                    {"t": "smokestack" if g.get("man_made") == "chimney" else "pylon", "p": q, "y": ground(q), "r": 20.0, "h": 28}
                )

    # Street lamps where there is a sidewalk and the map has none.
    kdtree = cKDTree(np.array(street_lamps)) if street_lamps else None
    placed_items: list = []
    steps = cKDTree(np.array([k.mean(0) for k in crosswalks])) if crosswalks else None
    for p, y, n, m, parks in sidewalks:
        for i in range(3, len(p) - 3, 3):  # one space every 6 m
            q = p[i] + n[i] * (m + 1.12)
            if (
                parks[i - 1 : i + 2].all()
                and _rng("a", float(p[i][0]), float(p[i][1])) < 0.72
                and (steps is None or steps.query(q)[0] > 6.5)
                and ensure_clear(q, 1.6)
            ):
                t = np.array([-n[i][1], n[i][0]])
                things.append(
                    {"t": "car", "p": q, "y": float(y[i]), "r": _heading(t), "k": int(_rng("b", float(p[i][0]), float(p[i][1])) * 1000)}
                )
        last = -LAMP_SPACING / 2
        for i, s in enumerate(_s(p)):
            if s - last < LAMP_SPACING:
                continue
            q = p[i] + n[i] * (m + 1.55 + (2.15 if parks[i] else 0))
            if (
                not ensure_clear(q, 0.35)
                or (kdtree is not None and kdtree.query(q)[0] < 24)
                or any(np.hypot(*(q - o)) < 15 for o in placed_items[-60:])
            ):
                continue
            placed_items.append(q)
            last = s
            things.append({"t": "streetLamp", "p": q, "y": base(q, float(y[i])), "r": _heading(-n[i])})
    # Cars at the curb of residential streets that are not ridden.
    own_routes = {a.id for a in road_trace.edges}
    for a in street_net:
        if a.id in own_routes or a.kind not in ("residential", "living_street") or a.bridge or a.width < 4 or wall_points is None:
            continue
        s = _s(a.points)
        for x in np.arange(11, s[-1] - 11, SQUARE + 0.6):
            q = np.array([np.interp(x, s, a.points[:, k]) for k in (0, 1)])
            if not near(q, 260) or centerline.query(q)[0] < 14 or wall_points.query(q)[0] > 14 or _rng(a.track, float(x)) > 0.42:
                continue
            e2 = np.array([np.interp(min(s[-1], x + 1), s, a.points[:, k]) for k in (0, 1)]) - q
            t = e2 / max(np.hypot(*e2), 1e-6)
            side = 1 if a.is_single or _rng(a.track, "l", float(x)) < 0.5 else -1
            o = q + np.array([t[1], -t[0]]) * side * (a.width / 2 + 0.35)
            y = float(sup.elevation(o[None])[0]) - 0.04
            if wall_points.query(o)[0] > 1.5 and abs(ground(o) - y) < 0.45:
                things.append({"t": "car", "p": o, "y": y, "r": _heading(t * side), "k": int(_rng(a.track, "c", float(x)) * 1000)})
    return clear_cars(things), crosswalks


def clear_cars(things):
    """Where there is a traffic light, road sign, street lamp or bus stop there is no car on top."""
    fixed_items = [c["p"] for c in things if c["t"] not in ("car", "cable", "tower")]
    if not fixed_items:
        return things
    kdtree = cKDTree(np.array(fixed_items, float))
    return [c for c in things if c["t"] != "car" or kdtree.query(c["p"])[0] > 2.6 or not _overlaps(c, kdtree)]


def _overlaps(car, kdtree):
    r = np.radians(car["r"])
    for j in kdtree.query_ball_point(car["p"], 2.6):
        dx, dy = kdtree.data[j] - car["p"]
        extent, width = abs(dx * np.sin(r) + dy * np.cos(r)), abs(dx * np.cos(r) - dy * np.sin(r))
        if extent < 2.6 and width < 1.15:
            return True
    return False


def _park_cars(p, c, things, near, ground, wall_points):
    """Cars in perpendicular bays on both sides of a parking lot's aisles; with no aisle on the map, in rows."""
    if len(p) < 4 or not near(p.mean(0), 300):
        return
    pol = Polygon(p)
    if not pol.is_valid or pol.area < 60:
        return
    inside, n0 = pol.buffer(-1.2), len(things)
    rect = np.array(pol.minimum_rotated_rectangle.exterior.coords)
    a, b = rect[1] - rect[0], rect[2] - rect[1]
    u = a if np.hypot(*a) > np.hypot(*b) else b
    u = u / max(np.hypot(*u), 1e-6)
    v = np.array([-u[1], u[0]])
    o = rect[:4].mean(0)
    L, W = max(np.hypot(*a), np.hypot(*b)) / 2, min(np.hypot(*a), np.hypot(*b)) / 2
    row = -W + 2.8
    k = 0
    while row < W - 1.5:
        for x in np.arange(-L + 2, L - 1, 2.6):
            q = o + u * x + v * row
            if (
                inside.contains(Point(q))
                and inside.contains(Point(q + v * 1.8))
                and inside.contains(Point(q - v * 1.8))
                and _rng(float(q[0]), float(q[1])) < 0.55
            ):
                d, _, _, _, w, _ = c.near(q)
                if d > w / 2 + 2.4 and (wall_points is None or wall_points.query(q)[0] > 2.5):
                    things.append(
                        {
                            "t": "car",
                            "p": q,
                            "y": ground(q),
                            "r": _heading(v if k % 2 else -v),
                            "k": int(_rng("c", float(q[0]), float(q[1])) * 1000),
                        }
                    )
        row += 5.2 if k % 2 else 10.5
        k += 1
        if len(things) - n0 > 150:
            break


def walls(osm_elements, to_meters):
    """Points of the walls in the map, every 4 m."""
    out = []
    for e in osm_elements:
        if (
            e["type"] == "way"
            and e.get("tags", {}).get("barrier") in ("wall", "retaining_wall", "city_wall")
            and len(e.get("geometry", [])) > 1
        ):
            l = LineString(to_meters(e["geometry"]))
            out += [l.interpolate(x).coords[0] for x in np.arange(0, l.length, 4)]
    return cKDTree(np.array(out)) if out else None


def _short_text(t, cap=30):
    """Fits on a sign, without splitting words: «Farmacia Santa María»."""
    if len(t) <= cap:
        return t
    p = t[: cap + 1].rsplit(" ", 1)[0].split()
    while len(p) > 1 and p[-1].lower() in ("de", "del", "la", "las", "los", "el", "y", "e", "master", '"'):
        p.pop()
    return " ".join(p)[:cap].rstrip(" ,.-")


SIGN = {
    "bar": "bar",
    "pub": "bar",
    "cafe": "bar",
    "restaurant": "bar",
    "fast_food": "bar",
    "pharmacy": "pharmacy",
    "bank": "bank",
    "post_office": "postOffice",
    "school": "",
    "library": "",
    "townhall": "",
}


def signs(osm_elements, to_meters, centerline, houses, far=45.0):
    """The name of each bar and shop, on the wall of its house that faces the road. casas: those of `buildings.describe`.

    Each one: {txt, k: class, p: center, y: elevation, r: where it faces, w: width, casa: its index in `houses`, g: trade}.
    """
    kdtree = cKDTree(centerline)
    centers = cKDTree(np.array([c["footprint"].mean(0) for c in houses])) if houses else None
    out, occupied = [], {}
    for e in osm_elements:
        t = e.get("tags", {})
        name = _short_text(" ".join(str(t.get("name", "")).split()))
        name = name[:1].upper() + name[1:]
        category = (
            SIGN.get(t.get("amenity"))
            if t.get("amenity") in SIGN
            else "shop"
            if t.get("shop") not in (None, "no", "vacant")
            else "hotel"
            if t.get("tourism") in ("hotel", "hostel", "guest_house")
            else None
        )
        g = [e] if e["type"] == "node" else e.get("geometry") or []
        if not name or category is None or not g or centers is None:
            continue
        q = to_meters(g).mean(0)
        if kdtree.query(q)[0] > far:
            continue
        best = None
        for i in centers.query_ball_point(q, 45):
            c = houses[i]
            p = c["footprint"]
            for j, (a, b) in enumerate(zip(p, np.roll(p, -1, 0))):
                l = float(np.hypot(*(b - a)))
                if c["sides"][j] not in "cl" or l < 2.4:
                    continue
                u = float(np.clip((q - a) @ (b - a) / l**2, 0, 1))
                s = a + (b - a) * u
                n = np.array([(b - a)[1], -(b - a)[0]]) / l
                d, k = kdtree.query((a + b) / 2)
                looks = float((centerline[k] - (a + b) / 2) @ n) / max(d, 1)  # 1: facing the road
                cost = float(np.hypot(*(s - q))) + (0 if c["sides"][j] == "c" else 7) + (1 - looks) * 6
                if best is None or cost < best[0]:
                    best = (cost, i, j, a, b, l, u, n)
        if best is None or best[0] > 24:
            continue
        _, i, j, a, b, l, u, n = best
        w = float(np.clip(len(name) * 0.24 + 0.7, 1.6, min(5.2, l - 0.4)))
        already = occupied.setdefault((i, j), [])
        ensure_clear = next(
            (
                x
                for x in sorted(np.arange(w / 2 + 0.2, l - w / 2 - 0.19, 0.4), key=lambda x: abs(x - u * l))
                if all(abs(x - o) > (w + v) / 2 + 0.3 for o, v in already)
            ),
            None,
        )
        if ensure_clear is None:
            continue
        already.append((ensure_clear, w))
        out.append(
            {
                "txt": name,
                "k": category,
                "p": a + (b - a) * ensure_clear / l + n * 0.13,
                "y": houses[i]["elevation"] + 3.05 * float(np.clip(houses[i].get("q") or 1, 0.8, 1.25)),
                "r": _heading(n),
                "w": round(w, 2),
                "house": i,
                "g": street.trade(t),
            }
        )
    return out
