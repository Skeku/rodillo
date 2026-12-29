"""A single asphalt surface for the whole network: streets, junctions and roundabouts joined, instead of one ribbon per segment."""

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box

CORNER_RADIUS = 3.0  # radius in m where two streets meet
GROUND_FLOOR = 0.04  # the painted roadway goes on top
GAP = 28.0  # m2: a smaller gap between streets is not a traffic island


class Surface:
    """lineas: [(points n x 2, elevations, width)] at ground level; the first `ridden` are the ridden ones. nodos: junctions. rotondas: [(center, radius)]."""

    def __init__(self, polylines, graph_nodes=(), roundabouts=(), ridden=0, supports=()):
        # `supports`: [(points, elevations, width, ridden)], bridge approaches. Not asphalt from here, but without them the elevation of the last meter
        # came from one side only and the roadway made a step several centimeters high.
        own_ones = [i < ridden for i, l in enumerate(polylines) if len(l[0]) > 1]
        self.polylines = [l for l in polylines if len(l[0]) > 1]
        base = shapely.union_all([LineString(p).buffer(w / 2, quad_segs=6) for p, _, w in self.polylines]) if self.polylines else Polygon()
        # Rounded curb, only at junctions: nothing is filled between two parallel streets.
        if len(graph_nodes) and not base.is_empty:
            closed_shut = base.buffer(CORNER_RADIUS, quad_segs=5).buffer(-CORNER_RADIUS, quad_segs=5)
            base = shapely.union_all([base, closed_shut.intersection(MultiPoint(np.asarray(graph_nodes)).buffer(13, quad_segs=5))])
        portions = [g for g in getattr(base, "geoms", [base]) if g.geom_type == "Polygon" and g.area > 1]
        self.islands = []
        cleaned_parts = []
        for g in portions:
            outside = []
            for h in g.interiors:
                q = Polygon(h)
                if q.area < GAP and not any(q.contains(Point(c)) for c, _ in roundabouts):
                    continue
                outside.append(h)
                if any(
                    q.area < 1.3 * np.pi * r * r and (q.contains(Point(c)) or q.centroid.distance(Point(c)) < 0.7 * r)
                    for c, r in roundabouts
                ):
                    self.islands.append(np.asarray(q.simplify(0.05).segmentize(2).exterior.coords)[:-1])
            cleaned_parts.append(Polygon(g.exterior, outside).simplify(0.06))
        self.shape = shapely.union_all(cleaned_parts) if cleaned_parts else Polygon()
        shapely.prepare(self.shape)
        self.p = np.concatenate([p for p, _, _ in self.polylines]) if self.polylines else np.zeros((0, 2))
        self.y = np.concatenate([y for _, y, _ in self.polylines]) if self.polylines else np.zeros(0)
        # Seams the mesh has to pass through: the centerline of what is ridden and its edges. Without them a triangle would run from
        # the edge of one street to that of a higher one, above the cyclist.
        axles = [LineString(p).simplify(0.03) for (p, _, _), m in zip(self.polylines, own_ones) if m]
        strip = (
            shapely.union_all([LineString(p).buffer(w / 2, quad_segs=6) for (p, _, w), m in zip(self.polylines, own_ones) if m])
            if axles
            else Polygon()
        )
        self.seams = shapely.union_all([*axles, strip.simplify(0.06).boundary]) if axles else None
        self.mine = (
            np.concatenate([np.full(len(p), m) for (p, _, _), m in zip(self.polylines, own_ones)]) if self.polylines else np.zeros(0, bool)
        )
        self.middle = np.concatenate([np.full(len(p), w / 2) for p, _, w in self.polylines]) if self.polylines else np.zeros(0)
        streets = cKDTree(self.p) if len(self.p) else None
        for p, y, w, m in supports:
            if streets is not None:  # where the bridge already passes over another street it is no longer this one's approach
                d, k = streets.query(p)
                is_own = ~((d < self.middle[k] + w / 2) & (np.abs(self.y[k] - y) > 1.5))
                p, y = p[is_own], y[is_own]
            self.p, self.y = np.concatenate([self.p, p]), np.concatenate([self.y, y])
            self.mine, self.middle = (
                np.concatenate([self.mine, np.full(len(p), bool(m))]),
                np.concatenate([self.middle, np.full(len(p), w / 2)]),
            )
        self.own = np.arange(len(self.p)) < sum(len(p) for p, _, _ in self.polylines)  # the rest are bridge approaches
        self.kdtree = cKDTree(self.p) if len(self.p) else None

    def elevation(self, xy):
        """Mean of the nearby centerlines: continuous also where three streets meet.

        Inside the ridden roadway it alone rules. And a centerline much higher or lower than a slope allows is another
        street, on a bridge or on top of a wall: it does not count.
        """
        k = min(24, len(self.p))
        d, i = self.kdtree.query(xy, k=k, workers=-1)
        d, i = d.reshape(len(xy), k), i.reshape(len(xy), k)
        mine = self.mine[i]
        exists = mine.any(1)
        # The starting point is always a street from here: a bridge approach only goes with one at its own height.
        own = self.own[i]
        f = np.arange(len(xy))

        def average(which, g):
            """With the centerlines of `which`, around the point `g` of each row."""
            far = np.hypot(*(self.p[i] - self.p[i[f, g]][:, None]).transpose(2, 0, 1))
            usable = np.abs(self.y[i] - self.y[i[f, g]][:, None]) <= 0.12 + 0.16 * far
            # Those that do not count may be much closer than `g`: their exponent blows up, and infinity times zero is not zero.
            w = np.where(which.astype(bool) & usable, np.exp(-np.maximum(d**2 - d[f, g][:, None] ** 2, -50) / (2 * 1.3**2)), 0) + 1e-12 * (
                np.arange(k) == g[:, None]
            )
            return (self.y[i] * w).sum(1) / w.sum(1)

        all = average(np.ones_like(mine), own.argmax(1))
        if not exists.any():
            return all
        j = np.where(exists, np.where((mine & own).any(1), (mine & own).argmax(1), mine.argmax(1)), 0)  # the nearest of those underfoot
        t = np.clip(np.where(exists, d[f, j] - self.middle[i[f, j]], np.inf) / 2.7, 0, 1)
        t = t * t * (3 - 2 * t)  # 0 across the whole ridden roadway, edge included; 1 at 2.7 m from it
        return np.where(exists, (1 - t) * average(mine, j) + t * all, all)

    def inside(self, xy):
        return shapely.contains_xy(self.shape, xy[:, 0], xy[:, 1])

    def chunk(self, x0, y0, side):
        """Triangles inside a square: (vertices n x 3, indices m x 3) with y north, or None."""
        bounds = box(x0, y0, x0 + side, y0 + side)
        g = self.shape.intersection(bounds)
        v, tri, seen_ones = [], [], {}

        def point(q):
            c = (round(q[0], 2), round(q[1], 2))
            if c not in seen_ones:
                seen_ones[c] = len(v)
                v.append(c)
            return seen_ones[c]

        faces = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area >= 0.05]
        if faces and self.seams is not None and self.seams.intersects(g):
            # Both faces of each seam share the same points: no slivers are left.
            street_net = shapely.union_all([*(p.boundary for p in faces), self.seams.intersection(g)], grid_size=0.01)
            street_net = [shapely.segmentize(q, 4) for q in getattr(street_net, "geoms", [street_net]) if q.geom_type == "LineString"]
            zone = shapely.union_all(faces).buffer(0.02)
            shapely.prepare(zone)
            faces = [p for p in shapely.polygonize(street_net).geoms if p.area >= 0.01 and zone.contains(p.representative_point())]
        for p in faces:
            p = p.segmentize(4)  # what is already split has sides of 4 m at most: unchanged
            for t in shapely.constrained_delaunay_triangles(p).geoms:
                a, b, c = (point(q) for q in t.exterior.coords[:3])
                if len({a, b, c}) < 3:
                    continue
                cross_mark = (v[b][0] - v[a][0]) * (v[c][1] - v[a][1]) - (v[b][1] - v[a][1]) * (v[c][0] - v[a][0])
                if abs(cross_mark) > 1e-4:
                    tri.append((a, b, c) if cross_mark > 0 else (a, c, b))
        if not tri:
            return None
        v = np.array(v)
        return np.c_[v, self.elevation(v) - GROUND_FLOOR], np.array(tri)


def sink(z, step, s: Surface, clearance=0.22):
    """The terrain never pokes through the roadway: lowers every node of a cell that touches the asphalt."""
    if s.kdtree is None:
        return z
    f, k = (np.round(s.p[:, i] / step).astype(int) for i in (1, 0))
    m = np.zeros(z.shape, bool)
    for df in range(-3, 4):
        for dk in range(-3, 4):
            a, b = f + df, k + dk
            v = (a >= 0) & (b >= 0) & (a < z.shape[0]) & (b < z.shape[1])
            m[a[v], b[v]] = True
    f, k = np.nonzero(m)
    q = np.stack([k * step, f * step], 1).astype(float)
    near = s.shape.buffer(step * 1.05, quad_segs=2)
    shapely.prepare(near)
    c = shapely.contains_xy(near, q[:, 0], q[:, 1])
    r = z.copy()
    r[f[c], k[c]] = np.minimum(r[f[c], k[c]], (s.elevation(q[c]) - clearance).astype(z.dtype))
    return r


class WaterSheet(Surface):
    """Water with its shore from the map. The elevation comes from the river centerline, which only goes down."""

    def __init__(self, polygon_list, polylines):
        self.polylines, self.islands, self.seams = polylines, [], None
        valid_polygons = [p if p.is_valid else p.buffer(0) for p in polygon_list]
        self.shape = shapely.union_all(valid_polygons).simplify(0.3) if valid_polygons else Polygon()
        shapely.prepare(self.shape)
        self.p = np.concatenate([p for p, _ in polylines]) if polylines else np.zeros((0, 2))
        self.y = np.concatenate([y for _, y in polylines]) if polylines else np.zeros(0)
        self.kdtree = cKDTree(self.p) if len(self.p) else None

    def shorelines(self):
        return [
            np.asarray(g.exterior.coords) for g in getattr(self.shape, "geoms", [self.shape]) if g.geom_type == "Polygon" and not g.is_empty
        ]

    def islets(self):
        return [np.asarray(h.coords) for g in getattr(self.shape, "geoms", [self.shape]) if g.geom_type == "Polygon" for h in g.interiors]

    @property
    def blank(self):
        return self.kdtree is None or self.shape.is_empty

    def elevation(self, xy):
        d, i = self.kdtree.query(xy, k=min(4, len(self.p)), workers=-1)
        d, i = d.reshape(len(xy), -1), i.reshape(len(xy), -1)
        w = 1 / np.maximum(d, 0.5) ** 2
        return (self.y[i] * w).sum(1) / w.sum(1)


def carve_riverbed(z, step, l: WaterSheet, deep=0.7, roads=()):
    """The riverbed stays below its water sheet; the shore is left as it is.

    `roads`: (points, width) of the ones that lie on the ground. The map draws the water right up to the start of a bridge, and
    the embankment that carries the road there is land.
    """
    if l.blank:
        return z
    x0, y0, x1, y1 = l.shape.bounds
    f, k = np.mgrid[
        max(0, int(y0 // step)) : min(z.shape[0], int(y1 // step) + 2), max(0, int(x0 // step)) : min(z.shape[1], int(x1 // step) + 2)
    ]
    q = np.stack([k.ravel() * step, f.ravel() * step], 1).astype(float)
    m = shapely.contains_xy(l.shape, q[:, 0], q[:, 1])
    lines = [shapely.LineString(p[:, :2]).buffer(w / 2 + step * 1.5, cap_style="flat") for p, w in roads if len(p) > 1]
    if lines:
        land = shapely.union_all(lines)
        shapely.prepare(land)
        m &= ~shapely.contains_xy(land, q[:, 0], q[:, 1])
    r = z.copy()
    a, b = f.ravel()[m], k.ravel()[m]
    if len(a):
        r[a, b] = np.minimum(r[a, b], (l.elevation(q[m]) - deep).astype(z.dtype))
    return r
