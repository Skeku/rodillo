"""Height of the railway track. The whole network is solved at once: a smooth curve hugging the terrain, which runs straight through bridges and tunnels,
where the terrain is that of the valley floor or of the mountain."""

import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve

from .profile import sample_grid

STEP = 6.0
STIFFNESS = 700.0  # waves shorter than about 200 m are smoothed: a train does not go up and down with every bump
NEARBY = 15.0  # m before a bridge or a tunnel mouth where the 5 m terrain model already blends in what is below


def _resample(p, step):
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    k = np.linspace(0, s[-1], max(2, int(round(s[-1] / step)) + 1))
    return np.c_[np.interp(k, s, p[:, 0]), np.interp(k, s, p[:, 1])]


def trace_tracks(osm_elements, to_meters, z, step) -> dict[str, dict]:
    """{"via-<id>": {"p": n x 3, "puente", "tunel", "nodos"}}. Shared ends are the same point, so they match by themselves."""
    tracks_list, xy, ini, beside = {}, [], 0, {}
    for e in osm_elements:
        t = e.get("tags", {})
        if (
            e["type"] != "way"
            or t.get("railway") not in ("rail", "narrow_gauge")
            or len(e.get("geometry", [])) < 2
            or f"track-{e['id']}" in tracks_list
        ):
            continue
        p = np.asarray(to_meters(e["geometry"]), float)
        if np.hypot(*np.diff(p, axis=0).T).sum() < 1:
            continue
        q = _resample(p, STEP)
        ids = np.arange(ini, ini + len(q))
        ini += len(q)
        xy.append(q)
        tips = tuple((e.get("nodes") or [f"{e['id']}a", f"{e['id']}b"])[k] for k in (0, -1))
        for k, n in zip((0, -1), tips):
            ids[k] = beside.setdefault(n, ids[k])
        tracks_list[f"track-{e['id']}"] = {
            "i": ids,
            "q": q,
            "bridge": t.get("bridge", "no") != "no",
            "tunnel": t.get("tunnel", "no") != "no",
            "graph_nodes": tips,
        }
    if not tracks_list:
        return {}
    xy = np.concatenate(xy)
    ground, weight = sample_grid(z, step, xy).astype(float), np.zeros(ini)
    for v in tracks_list.values():
        if not (v["bridge"] or v["tunnel"]):
            weight[v["i"]] = 1
    airborne = {n for v in tracks_list.values() if v["bridge"] or v["tunnel"] for n in v["graph_nodes"]}
    for v in tracks_list.values():
        if v["bridge"] or v["tunnel"]:
            continue
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(v["q"], axis=0).T))]
        for n, d in zip(v["graph_nodes"], (s, s[-1] - s)):
            if n in airborne:
                weight[v["i"][d < NEARBY]] = 0.02
    # Stiffness: second difference over every consecutive triple, across joints too.
    triples = [np.c_[v["i"][:-2], v["i"][1:-1], v["i"][2:]] for v in tracks_list.values() if len(v["i"]) > 2]
    tips = {}
    for v in tracks_list.values():
        for n, a, b in ((v["graph_nodes"][0], v["i"][0], v["i"][1]), (v["graph_nodes"][1], v["i"][-1], v["i"][-2])):
            tips.setdefault(n, []).append((a, b))
    for items in tips.values():
        for i, (c, a) in enumerate(items):
            for _, b in items[i + 1 :]:
                u, w = xy[c] - xy[a], xy[b] - xy[c]
                if a != b and u @ w > 0.7 * np.hypot(*u) * np.hypot(*w):  # carry straight on; a detour that doubles back does not
                    triples.append(np.array([[a, c, b]]))
    used = np.unique(np.concatenate([v["i"] for v in tracks_list.values()]))
    min_weight = np.full(ini, 1e-6)
    D = sparse.csr_matrix((0, ini))
    if triples:
        k = np.concatenate(triples)
        f = np.arange(len(k))
        D = sparse.csr_matrix(
            (np.r_[np.ones(len(k)), np.full(len(k), -2.0), np.ones(len(k))], (np.r_[f, f, f], np.r_[k[:, 0], k[:, 1], k[:, 2]])),
            shape=(len(k), ini),
        )
    R = STIFFNESS * (D.T @ D)
    h, w = ground.copy(), weight.copy()
    for _ in range(6):  # where the curve strays far, the terrain is that of an unmapped underpass: it weighs less
        m = np.maximum(w, min_weight)
        h[used] = spsolve((R + sparse.diags(m)).tocsc()[used][:, used], (m * ground)[used])
        w = weight / (1 + ((h - ground) / 1.5) ** 2)
    return {
        k: {"p": np.c_[v["q"], h[v["i"]]], "bridge": v["bridge"], "tunnel": v["tunnel"], "graph_nodes": v["graph_nodes"]}
        for k, v in tracks_list.items()
    }


def mouths(tracks_list, z=None, step=5.0, streets=None) -> list[dict]:
    """Where an open-air track enters a tunnel: point, inward direction and width. Two tracks less than 8 m apart share a tunnel mouth.
    With `z` and `streets` (tree of roadway points) only the real ones come out: where there is hillside in front and the block does not run over a street. A short passage
    under a road also appears as a tunnel on the map."""
    outside = {n for v in tracks_list.values() if not v["tunnel"] for n in v["graph_nodes"]}
    loose = []
    for v in tracks_list.values():
        if v["tunnel"]:
            for n, p in zip(v["graph_nodes"], (v["p"], v["p"][::-1])):
                if n in outside:
                    d = p[min(2, len(p) - 1), :2] - p[0, :2]
                    loose.append((p[0], d / np.hypot(*d)))
    out = []
    while loose:
        p, d = loose.pop(0)
        pair = next((i for i, (q, g) in enumerate(loose) if np.hypot(*(q - p)[:2]) < 8 and d @ g > 0.8), None)
        if pair is None:
            out.append({"p": p, "d": d, "width": 6.0})
        else:
            q, g = loose.pop(pair)
            m = d + g
            out.append({"p": (p + q) / 2, "d": m / np.hypot(*m), "width": round(6 + float(np.hypot(*(q - p)[:2])), 1)})
    if z is not None:
        out = [b for b in out if sample_grid(z, step, (b["p"][:2] + b["d"] * 13)[None])[0] > b["p"][2] + 3]
    if streets is not None:
        out = [b for b in out if streets.query(b["p"][:2] + b["d"] * np.arange(0, 13, 2)[:, None])[0].min() > b["width"] / 2 + 6]
    return out
