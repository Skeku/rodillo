"""Takes the GPS track to the OpenStreetMap roads and extracts the unique edges it rides."""

from dataclasses import dataclass, field, replace
from typing import Callable

import numpy as np
from scipy import ndimage as ndi
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

from .ride import RideError, Ride

STEP = 2.0  # m between centerline points
SAMPLE_SPACING = 20.0  # m between points that are fitted
SEARCH_RADIUS, SIGMA, BETA = 35.0, 6.0, 10.0
NO_ROAD_COST = 60.0
OTHER_EDGES = 1_000_000  # numbers of the unridden edges start here
WIDTHS = {
    "motorway": 11,
    "trunk": 9,
    "primary": 7,
    "secondary": 6,
    "tertiary": 6,
    "unclassified": 5,
    "residential": 5,
    "living_street": 5,
    "service": 4,
    "pedestrian": 4,
    "cycleway": 3,
    "path": 3,
    "track": 3,
    "footway": 3,
}


@dataclass
class Edge:
    id: int
    points: np.ndarray  # n x 2, in the map's direction
    kind: str
    name: str = ""
    bridge: bool = False
    tunnel: bool = False
    width: float = 6.0
    track: int = 0  # id in OpenStreetMap
    endpoints: tuple[int, int] = (0, 0)  # map nodes
    is_single: bool = False  # one-way
    roundabout: int = -1  # which of `RoadTrace.roundabouts`


@dataclass
class RoadTrace:
    edges: list[Edge]
    steps: list[tuple[int, bool]]
    centerline: np.ndarray
    axis_type: np.ndarray
    to_route: Callable[[np.ndarray], np.ndarray]
    notices: list[str] = field(default_factory=list)
    others: list[Edge] = field(default_factory=list)  # from the map and not ridden
    roundabouts: list[tuple[np.ndarray, float]] = field(default_factory=list)  # center and radius

    @property
    def extent(self) -> float:
        return float(np.hypot(*np.diff(self.centerline, axis=0).T).sum())


def _s(p):
    return np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]


def _point_at(p, s, x):
    return np.stack([np.interp(x, s, p[:, i]) for i in (0, 1)], -1)


def smooth_line(p, sigma=6.0):
    """Rounds the map vertices without moving the ends: without this every kink would be a jerk of the handlebars."""
    s = _s(p)
    if s[-1] < 1:
        return p
    n = max(2, int(np.ceil(s[-1] / 0.5)) + 1)
    q = _point_at(p, s, np.linspace(0, s[-1], n))
    # Odd reflection: the ends stay pinned and the direction is preserved.
    k = min(n - 1, int(4 * sigma / 0.5))
    ext = np.concatenate([2 * q[0] - q[k:0:-1], q, 2 * q[-1] - q[-2 : -k - 2 : -1]])
    return ndi.gaussian_filter1d(ext, sigma / 0.5, axis=0)[k : k + n]


def _number(t, k):
    try:
        return float(str(t[k]).split(";")[0].replace(",", ".").replace("m", "").strip())
    except (KeyError, ValueError):
        return None


def width_of(t, is_single, radius=None):
    """Meters of roadway: what the map says and, if silent, what is normal for that kind of road."""
    w, n = _number(t, "width"), _number(t, "lanes")
    if w and 2.5 <= w <= 25:
        return w
    if radius is not None:  # the large ones fit two lanes
        return min(max(5.0, (n or (2 if radius > 14 else 1)) * 3.6 + 1), max(4.5, radius * 0.75))
    kind = t["highway"].removesuffix("_link")
    if n and 1 <= n <= 6:
        return max(4.0 if n == 1 else 5.0, n * (3.5 if kind in ("motorway", "trunk", "primary") else 3.1))
    if is_single:
        return 7.5 if kind in ("motorway", "trunk") and not t["highway"].endswith("_link") else min(4.2, WIDTHS.get(kind, 4))
    return float(WIDTHS.get(kind, 5))


def bend_arc(p, centre, radius):
    """A true arc between the few points the map provides. The ends do not move."""
    v = p - centre
    r, a = np.hypot(*v.T), np.unwrap(np.arctan2(v[:, 1], v[:, 0]))
    if np.ptp(r) > 0.15 * radius:  # oval: its shape is respected
        return smooth_line(p, 1.5)
    n = np.maximum(1, np.ceil(np.abs(np.diff(a)) * radius)).astype(int)
    x = np.r_[np.concatenate([i + np.arange(k) / k for i, k in enumerate(n)]), len(n)]
    i = np.arange(len(p))
    r, a = np.interp(x, i, r), np.interp(x, i, a)
    q = centre + np.stack([r * np.cos(a), r * np.sin(a)], 1)
    q[0], q[-1] = p[0], p[-1]
    return q


def _find_roundabouts(tracks_list, to_meters):
    """Roundabout ways that share a node are the same one: {way: index}, [(center, radius)]."""
    blobs = []
    for e in tracks_list:
        if e["tags"].get("junction") not in ("roundabout", "circular"):
            continue
        n, ids = set(e["nodes"]), [e]
        for g in [g for g in blobs if g[0] & n]:
            blobs.remove(g)
            n |= g[0]
            ids += g[1]
        blobs.append((n, ids))
    total_count, out = {}, []
    for _, ids in blobs:
        p = np.concatenate([to_meters(e["geometry"]) for e in ids])
        c = (p.min(0) + p.max(0)) / 2
        # If one arc states its lanes, they apply to the whole ring.
        n = [e["tags"]["lanes"] for e in ids if "lanes" in e["tags"]]
        for e in ids:
            total_count[e["id"]] = len(out)
            if n:
                e["tags"].setdefault("lanes", max(set(n), key=n.count))
        out.append((c, float(np.median(np.hypot(*(p - c).T)))))
    return total_count, out


class RoadNetwork:
    """Map graph. Each edge runs from junction to junction."""

    def __init__(self, osm_elements, to_meters):
        tracks_list = [
            e
            for e in osm_elements
            if e["type"] == "way" and "highway" in e.get("tags", {}) and len(e.get("nodes", [])) > 1 and "geometry" in e
        ]
        usage: dict[int, int] = {}
        for e in tracks_list:
            for i, n in enumerate(e["nodes"]):
                usage[n] = usage.get(n, 0) + (2 if i in (0, len(e["nodes"]) - 1) else 1)
        self.edges: list[Edge] = []
        is_roundabout, self.roundabouts = _find_roundabouts(tracks_list, to_meters)
        for e in tracks_list:
            t, p, g = e["tags"], to_meters(e["geometry"]), is_roundabout.get(e["id"], -1)
            is_single = g >= 0 or t.get("oneway") in ("yes", "1", "-1") or t["highway"] == "motorway"
            width = width_of(t, is_single, self.roundabouts[g][1] if g >= 0 else None)
            graph_nodes = e["nodes"]
            if t.get("oneway") == "-1":  # drawn against the direction of traffic
                p, graph_nodes = p[::-1], graph_nodes[::-1]
            cut = [i for i, n in enumerate(graph_nodes) if usage[n] > 1]
            for a, b in zip(cut, cut[1:]):
                q = p[a : b + 1]
                if _s(q)[-1] < 0.1:
                    continue
                self.edges.append(
                    Edge(
                        len(self.edges),
                        q,
                        t["highway"],
                        t.get("ref") or t.get("name", ""),
                        t.get("bridge", "no") != "no",
                        t.get("tunnel", "no") != "no",
                        width,
                        e["id"],
                        (graph_nodes[a], graph_nodes[b]),
                        is_single,
                        g,
                    )
                )
        if not self.edges:
            raise RideError(
                "OpenStreetMap has no street or path in the area of this ride. Check that the file is from an outdoor ride and, if it is, try again later"
            )
        self.grid_node = {n: i for i, n in enumerate(sorted({x for a in self.edges for x in a.endpoints}))}
        self.s = [_s(a.points) for a in self.edges]
        seg_a, seg_b, total_count, s0 = [], [], [], []
        for a, s in zip(self.edges, self.s):
            seg_a.append(a.points[:-1])
            seg_b.append(a.points[1:])
            total_count.append(np.full(len(s) - 1, a.id))
            s0.append(s[:-1])
        self.a, self.b = np.concatenate(seg_a), np.concatenate(seg_b)
        self.total_count, self.s0 = np.concatenate(total_count), np.concatenate(s0)
        n = len(self.grid_node)
        i = np.array([self.grid_node[a.endpoints[0]] for a in self.edges])
        j = np.array([self.grid_node[a.endpoints[1]] for a in self.edges])
        w = np.array([s[-1] for s in self.s])
        # Of two edges between the same junctions, the short one: coo would add the two together.
        command = np.argsort(w)
        seen_ones, m = {}, np.full(0, 0)
        for k in command:
            seen_ones.setdefault((min(i[k], j[k]), max(i[k], j[k])), k)
        m = np.array(list(seen_ones.values()))
        self.by_pair = seen_ones
        self.graph = coo_matrix((np.r_[w[m], w[m]], (np.r_[i[m], j[m]], np.r_[j[m], i[m]])), (n, n)).tocsr()

    def near(self, q):
        """Best point of each edge within RADIO: (edge, meters along it, distance)."""
        bounds = ((np.minimum(self.a, self.b) < q + SEARCH_RADIUS) & (np.maximum(self.a, self.b) > q - SEARCH_RADIUS)).all(1)
        k = np.flatnonzero(bounds)
        if not len(k):
            return []
        a, v = self.a[k], self.b[k] - self.a[k]
        l2 = np.maximum((v**2).sum(1), 1e-9)
        t = np.clip(((q - a) * v).sum(1) / l2, 0, 1)
        d = np.hypot(*(a + v * t[:, None] - q).T)
        best = {}
        for x in np.argsort(d):
            if d[x] > SEARCH_RADIUS or len(best) >= 10:
                break
            best.setdefault(int(self.total_count[k[x]]), (float(self.s0[k[x]] + t[x] * np.sqrt(l2[x])), float(d[x])))
        return [(e, s, d) for e, (s, d) in best.items()]


def _best_path(street_net: RoadNetwork, dist, pred, a, b, i):
    """Edges between two fitted points: [(edge, from, to)]."""
    (ea, sa, _), (eb, sb, _) = a, b
    if i == "same_one":
        return [(ea, sa, sb)]
    na, nb = i
    A, B = street_net.edges[ea], street_net.edges[eb]
    La, Lb = street_net.s[ea][-1], street_net.s[eb][-1]
    p = [(ea, sa, 0.0 if na == 0 else La)]
    x, y = street_net.grid_node[A.endpoints[na]], street_net.grid_node[B.endpoints[nb]]
    graph_nodes = [y]
    while graph_nodes[-1] != x:
        graph_nodes.append(int(pred[x][graph_nodes[-1]]))
    graph_nodes.reverse()
    for u, v in zip(graph_nodes, graph_nodes[1:]):
        k = int(street_net.by_pair[(min(u, v), max(u, v))])
        is_forward = street_net.grid_node[street_net.edges[k].endpoints[0]] == u
        p.append((k, 0.0, street_net.s[k][-1]) if is_forward else (k, street_net.s[k][-1], 0.0))
    p.append((eb, 0.0 if nb == 0 else Lb, sb))
    return p


def _viterbi(street_net: RoadNetwork, q, d, candidates):
    """Most likely sequence of candidates. Returns the path between each pair, or None where it breaks."""
    n = len(q)
    cost = [np.array([(c[2] / SIGMA) ** 2 / 2 for c in candidates[0]])]
    behind, tracks_list = [None], [None]
    for t in range(1, n):
        L = max(d[t] - d[t - 1], 1.0)
        total_count, a = candidates[t - 1], candidates[t]
        source = sorted({street_net.grid_node[x] for c in total_count for x in street_net.edges[c[0]].endpoints})
        dist, pr = dijkstra(street_net.graph, directed=False, indices=source, return_predecessors=True, limit=6 * L + 200)
        row, pred = {x: i for i, x in enumerate(source)}, {x: pr[i] for i, x in enumerate(source)}
        is_new, who, came_from = np.full(len(a), np.inf), np.full(len(a), -1), [None] * len(a)
        for j, b in enumerate(a):
            for i, x in enumerate(total_count):
                if not np.isfinite(cost[-1][i]):
                    continue
                best, shape = np.inf, None
                if x[0] == b[0]:
                    best, shape = abs(b[1] - x[1]), "same_one"
                for na in (0, 1):
                    ra = x[1] if na == 0 else street_net.s[x[0]][-1] - x[1]
                    for nb in (0, 1):
                        rb = b[1] if nb == 0 else street_net.s[b[0]][-1] - b[1]
                        v = (
                            ra
                            + rb
                            + dist[
                                row[street_net.grid_node[street_net.edges[x[0]].endpoints[na]]],
                                street_net.grid_node[street_net.edges[b[0]].endpoints[nb]],
                            ]
                        )
                        if v < best:
                            best, shape = v, (na, nb)
                if not np.isfinite(best) or best > 4 * L + 150:
                    continue
                c = cost[-1][i] + abs(best - L) / BETA
                if c < is_new[j]:
                    is_new[j], who[j], came_from[j] = c, i, shape
        is_new = is_new + np.array([(c[2] / SIGMA) ** 2 / 2 for c in a])
        cost.append(is_new)
        behind.append(who)
        tracks_list.append((came_from, pred))
        if not np.isfinite(is_new).any():
            return t, None  # it breaks here
    j = int(np.argmin(cost[-1]))
    picked_one, segments = [j], []
    for t in range(n - 1, 0, -1):
        i = int(behind[t][j])
        came_from, pred = tracks_list[t]
        segments.append(_best_path(street_net, None, pred, candidates[t - 1][i], candidates[t][j], came_from[j]))
        j = i
        picked_one.append(j)
    return n, (picked_one[::-1], segments[::-1])


def adjust(s: Ride, osm_elements: list[dict], to_meters=None) -> RoadTrace:
    from .sources import to_utm

    to_meters = to_meters or (lambda g: to_utm([(q["lon"], q["lat"]) for q in g]))
    xy = to_meters([{"lon": a, "lat": b} for a, b in s.lonlat])
    street_net = RoadNetwork(osm_elements, to_meters)
    m = np.linspace(0, s.extent, max(2, int(s.extent / SAMPLE_SPACING) + 1))
    _, u = np.unique(s.d, return_index=True)
    q = _point_at(xy[u], s.d[u], m)
    candidates = [street_net.near(p) for p in q]
    notices: list[str] = []

    # Chunks with a track nearby. A lone point without a track does not cut: it is skipped.
    chunks, i = [], 0
    while i < len(m):
        if not candidates[i]:
            i += 1
            continue
        ks = [i]
        j = i + 1
        while j < len(m) and m[j] - m[ks[-1]] <= NO_ROAD_COST + 1e-6:
            if candidates[j]:
                ks.append(j)
            j += 1
        i = ks[-1] + 1
        while len(ks) > 1:
            n, r = _viterbi(street_net, q[ks], m[ks], [candidates[k] for k in ks])
            if r is None:  # the network does not connect: close here and continue from the next point
                if n > 1:
                    _, r = _viterbi(street_net, q[ks[:n]], m[ks[:n]], [candidates[k] for k in ks[:n]])
                    chunks.append((ks[:n], r))
                ks = ks[n:]
                continue
            chunks.append((ks, r))
            break

    # Joins the fitted chunks with the smoothed track where there is no railway.
    parts = []  # (graph edge or -1, points, m0, m1)
    end_meters, end_point = 0.0, None

    def ensure_clear(a, b, pa, pb):
        k = (m > a) & (m < b)
        p = np.concatenate([[pa] if pa is not None else q[:1], q[k], [pb] if pb is not None else q[-1:]])
        p = smooth_line(p, 8) if _s(p)[-1] > 1 else p
        if b - a > NO_ROAD_COST:
            notices.append(f"No road on the map from km {a / 1000:.1f} at {b / 1000:.1f}: using the GPS track".replace(".", ",", 2))
        parts.append((-1, True, p, a, b))

    for ks, (picked_one, segments) in chunks:
        c0 = candidates[ks[0]][picked_one[0]]
        p0 = _point_at(street_net.edges[c0[0]].points, street_net.s[c0[0]], np.array([c0[1]]))[0]
        if end_point is not None or m[ks[0]] > 0:
            ensure_clear(end_meters, m[ks[0]], end_point, p0)
        # Consecutive positions within each edge: [edge, [(meters along it, meters of the ride)]]
        sub = []
        for k, tr in enumerate(segments):
            for e, a, b in tr:
                if not sub or sub[-1][0] != e:
                    sub.append([e, [(a, m[ks[k]])]])
                sub[-1][1].append((b, m[ks[k + 1]]))
        parts += [(e, b > a, None, a, b, x, y) for e, a, b, x, y in _remove_spikes(sub)]
        end_meters, c1 = m[ks[-1]], candidates[ks[-1]][picked_one[-1]]
        end_point = _point_at(street_net.edges[c1[0]].points, street_net.s[c1[0]], np.array([c1[1]]))[0]
    if end_point is None or end_meters < m[-1] - 1e-6:
        ensure_clear(end_meters, m[-1], end_point, None)
    return _assemble(street_net, parts, q, m, notices)


def _turnarounds(pos, minimum=30.0):
    """Real changes of direction within an edge. Going back less than `minimum` is GPS noise."""
    turn_points, spike, sign_of = [pos[0]], pos[0], 0
    for p in pos[1:]:
        if sign_of == 0:
            if abs(p[0] - turn_points[0][0]) >= minimum:
                sign_of = 1 if p[0] > turn_points[0][0] else -1
                spike = p
        elif (p[0] - spike[0]) * sign_of >= 0:
            spike = p
        elif (spike[0] - p[0]) * sign_of >= minimum:
            turn_points.append(spike)
            spike, sign_of = p, -sign_of
    if pos[-1][0] != turn_points[-1][0] or len(turn_points) == 1:
        turn_points.append(pos[-1])
    return turn_points


def _remove_spikes(sub):
    """Joins what continues along the same edge in the same direction. Going a few meters into a side street and back does not count."""
    out = []
    for e, pos in sub:
        g = _turnarounds(pos)
        for (a, x), (b, y) in zip(g, g[1:]):
            if abs(a - b) < 1e-6:
                continue
            if out and out[-1][0] == e and (out[-1][2] > out[-1][1]) == (b > a):
                out[-1][2], out[-1][4] = b, y
            else:
                out.append([e, a, b, x, y])
    return out


def _drawn_line(street_net, a, id):
    """The edge with its final shape. The same rule for ridden and unridden ones."""
    p = (
        bend_arc(a.points, *street_net.roundabouts[a.roundabout])
        if a.roundabout >= 0
        else smooth_line(a.points, min(6.0, max(1.0, _s(a.points)[-1] / 8)))
    )
    return replace(a, id=id, points=p)


def _assemble(street_net, parts, q, m, notices):
    # Ridden edges, whole and smoothed only once: the way out and the way back read the same points.
    ids, edges, line = {}, [], {}
    for p in parts:
        if p[0] >= 0 and p[0] not in ids:
            a = street_net.edges[p[0]]
            ids[p[0]] = len(edges)
            edges.append(_drawn_line(street_net, a, len(edges)))
            line[p[0]] = _s(edges[-1].points)
    chunk, kind, steps = [], [], []
    for p in parts:
        if p[0] < 0:
            s = _s(p[2])
            x = np.linspace(0, s[-1], max(2, int(np.ceil(s[-1] / STEP)) + 1))
            chunk.append(_point_at(p[2], s, x))
            kind.append(np.full(len(x), -1))
            continue
        k, s = ids[p[0]], line[p[0]]
        f = s[-1] / street_net.s[p[0]][-1]  # smoothing changes the length slightly
        a, b = p[3] * f, p[4] * f
        x = np.linspace(a, b, max(2, int(np.ceil(abs(b - a) / STEP)) + 1))
        chunk.append(_point_at(edges[k].points, s, x))
        kind.append(np.full(len(x), k))
        steps.append((k, bool(b > a)))
    raw, kinds_raw = np.concatenate(chunk), np.concatenate(kind)
    same = np.r_[False, np.hypot(*np.diff(raw, axis=0).T) < 1e-6]
    raw, kinds_raw = raw[~same], kinds_raw[~same]
    s = _s(raw)
    # Entering a roundabout is not a sharp turn: the racing line is rounded, not the road.
    fine = np.linspace(0, s[-1], max(2, int(s[-1] / 0.5) + 1))
    spin = ndi.gaussian_filter1d(_point_at(raw, s, fine), 4, axis=0, mode="nearest")
    spin[0], spin[-1] = raw[0], raw[-1]
    kinds_raw = kinds_raw[np.clip(np.searchsorted(s, fine, "left"), 0, len(kinds_raw) - 1)]
    raw, s = spin, _s(spin)
    n = int(np.ceil(s[-1] / STEP)) + 1
    x = np.linspace(0, s[-1], n)
    centerline = _point_at(raw, s, x)
    axis_type = kinds_raw[np.clip(np.searchsorted(s, x, "left"), 0, len(kinds_raw) - 1)]
    # Matching: each GPS sample advances along the centerline without going back.
    se, pos, i = _s(centerline), np.zeros(len(m)), 0
    for k in range(1, len(m)):
        L = m[k] - m[k - 1]
        a, b = i, min(len(centerline), i + int(3 * L / STEP) + 60)
        d = np.hypot(*(centerline[a:b] - q[k]).T)
        # Between equally close points (out and back on the same road) the expected progress wins.
        i = a + int(np.argmin(d + 0.25 * np.abs(se[a:b] - se[a] - L)))
        pos[k] = se[i]
    pos[-1] = se[-1]
    pos = np.maximum.accumulate(pos)
    return RoadTrace(
        edges,
        steps,
        centerline,
        axis_type,
        lambda v: np.interp(v, m, pos),
        notices,
        [_drawn_line(street_net, a, OTHER_EDGES + a.id) for a in street_net.edges if a.id not in ids],
        street_net.roundabouts,
    )
