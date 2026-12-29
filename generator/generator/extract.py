"""OpenStreetMap from a regional Geofabrik extract, for when the query server does not respond.

The region file is downloaded once (tens of MB) and answers the same queries on the Mac in the same shape. That way we do not keep hammering a
free service that throttles heavy users. Data © OpenStreetMap contributors, ODbL.
"""

import json
import pickle
import re
from pathlib import Path

import numpy as np

INDEX_URL = "https://download.geofabrik.de/index-v1.json"
_FILTER = re.compile(r'(node|way|relation|nwr)((?:\["[^"]+"(?:[~=]"[^"]*")?\])+)\(')
_TAG = re.compile(r'\["([^"]+)"(?:([~=])"([^"]*)")?\]')
_opened: dict = {}


def parse_filters(query_text):
    """[(types, [(key, test)])] of a query like those in `sources.FILTERS`."""
    out = []
    for kind, tag_clauses in _FILTER.findall(query_text):
        tag_checks = [
            (k, None if not op else re.compile(v) if op == "~" else re.compile(f"^{re.escape(v)}$"))
            for k, op, v in _TAG.findall(tag_clauses)
        ]
        out.append((("node", "way", "relation") if kind == "nwr" else (kind,), tag_checks))
    return out


def valid(kind, tags, items):
    return any(
        kind in element_types and all(k in tags and (p is None or p.search(tags[k])) for k, p in tag_checks)
        for element_types, tag_checks in items
    )


def region_list(bounds, download):
    """[(id, address)] of the smallest regions that together cover the rectangle (south, west, north, east).

    An area on the boundary of two autonomous communities fits in neither: both are requested, not the whole country, which is 100 GB of memory.
    """
    from shapely.geometry import box, shape

    s, o, n, e = bounds
    missing, out = box(o, s, e, n), []
    for _, _, g, p in sorted(
        (g.area, i, g, f["properties"])
        for i, f in enumerate(json.loads(download(INDEX_URL, extension="json", valid=lambda b: b[:1] == b"{"))["features"])
        if (g := shape(f["geometry"])).intersects(missing)
    ):
        if g.intersection(missing).area > 0:
            out.append((p["id"].replace("/", "-"), p["urls"]["pbf"]))
            missing = missing.difference(g)
        if missing.is_empty:
            return out
    return []


def read(pbf: Path):
    """Elements with tags, in Overpass shape (`out body geom`), and their rectangles (south, west, north, east)."""
    import duckdb

    c = duckdb.connect()
    c.execute("install spatial; load spatial; set preserve_insertion_order=false")
    c.execute(
        "create table t as select kind::varchar k, id, map_keys(tags) tk, map_values(tags) tv, refs, lat, lon, ref_roles::varchar[] roles, ref_types::varchar[] member_types from st_readosm(?)",
        [str(pbf)],
    )
    xy = c.execute("select id, lat, lon from t where k = 'node' order by id").fetchnumpy()
    nid, nlat, nlon = (np.asarray(xy[k]) for k in ("id", "lat", "lon"))

    def points(refs):
        refs = np.asarray(refs)
        i = np.clip(np.searchsorted(nid, refs), 0, len(nid) - 1)
        return [{"lat": float(nlat[j]), "lon": float(nlon[j])} for j, r in zip(i, refs) if nid[j] == r]

    out, track = [], {}
    for i, tk, tv, la, lo in c.execute("select id, tk, tv, lat, lon from t where k = 'node' and len(tk) > 0").fetchall():
        out.append({"type": "node", "id": i, "lat": la, "lon": lo, "tags": dict(zip(tk, tv))})
    relations = c.execute("select id, tk, tv, refs, roles, member_types from t where k = 'relation' and len(tk) > 0").fetchall()
    member_ids = {r for *_, refs, _, element_types in relations for r, t in zip(refs or [], element_types or []) if t == "way"}
    for i, tk, tv, refs in c.execute("select id, tk, tv, refs from t where k = 'way'").fetchall():
        if not tk and i not in member_ids:
            continue
        g = points(refs or [])
        if i in member_ids:
            track[i] = g
        if tk and g:
            out.append({"type": "way", "id": i, "nodes": list(refs), "geometry": g, "tags": dict(zip(tk, tv))})
    for i, tk, tv, refs, roles, element_types in relations:
        m = [
            {"type": t, "ref": r, "role": x or "", **({"geometry": track[r]} if t == "way" and r in track else {})}
            for r, x, t in zip(refs or [], roles or [], element_types or [])
        ]
        if any("geometry" in q for q in m):
            out.append({"type": "relation", "id": i, "members": m, "tags": dict(zip(tk, tv))})

    def bounds(e):
        g = (
            [e]
            if e["type"] == "node"
            else e["geometry"]
            if e["type"] == "way"
            else [p for m in e["members"] for p in m.get("geometry", [])]
        )
        la, lo = [p["lat"] for p in g], [p["lon"] for p in g]
        return min(la), min(lo), max(la), max(lo)

    return out, np.array([bounds(e) for e in out], float).reshape(-1, 4)


SIDE = 0.5  # degrees of each stored grid square


def _grid_square(name, url, i, j, folder: Path, download):
    """The region's elements that touch a grid square. The whole region is only opened the first time."""
    key_name = (name, i, j)
    if key_name not in _opened:
        folder.mkdir(parents=True, exist_ok=True)
        done = folder / f"{name}_{i}_{j}.pkl"
        if not done.exists():
            pbf = folder / f"{name}.osm.pbf"
            if not pbf.exists():
                portion = pbf.with_suffix(".part")
                portion.write_bytes(download(url, extension="pbf", valid=lambda b: b"OSMHeader" in b[:200]))
                portion.rename(pbf)
            everything, c = read(pbf)
            k = np.flatnonzero((c[:, 0] <= (i + 1) * SIDE) & (c[:, 2] >= i * SIDE) & (c[:, 1] <= (j + 1) * SIDE) & (c[:, 3] >= j * SIDE))
            portion = done.with_suffix(".part")
            portion.write_bytes(pickle.dumps(([everything[q] for q in k], c[k])))
            portion.rename(done)
        _opened[key_name] = pickle.loads(done.read_bytes())
    return _opened[key_name]


def run_query(query_text, bounds, folder: Path, download):
    """What Overpass would return, or None if the area is in no extract."""
    where = region_list(bounds, download)
    if not where:
        return None
    s, o, n, e = bounds
    items, out = parse_filters(query_text), {}
    for name, url in where:
        for i in range(int(s // SIDE), int(n // SIDE) + 1):
            for j in range(int(o // SIDE), int(e // SIDE) + 1):
                everything, c = _grid_square(name, url, i, j, folder, download)
                for q in np.flatnonzero((c[:, 0] <= n) & (c[:, 2] >= s) & (c[:, 1] <= e) & (c[:, 3] >= o)):
                    if valid(everything[q]["type"], everything[q]["tags"], items):
                        out.setdefault((everything[q]["type"], everything[q]["id"]), everything[q])
    return list(out.values())
