import numpy as np
from scipy.spatial import cKDTree

from generator import railway as F

A = lambda g: np.array([(q["lon"], q["lat"]) for q in g], float)


def train(id, pts, graph_nodes=None, **tags):
    return {
        "type": "way",
        "id": id,
        "nodes": graph_nodes or [id * 10, id * 10 + 1],
        "geometry": [{"lon": x, "lat": y} for x, y in pts],
        "tags": {"railway": "rail", **tags},
    }


def valley():
    """1 km at 200 m altitude with a 10 m ditch between 480 and 530, and a 40 m hill from 800."""
    x = np.arange(241) * 5.0
    h = np.where((x > 480) & (x < 530), 190.0, 200.0) + np.where(x > 805, 40.0, 0.0)
    return np.tile(h, (41, 1)).astype("float32")


RAIL_NET = [
    train(1, [(100, 100), (470, 100)], [1, 2]),
    train(2, [(470, 100), (540, 100)], [2, 3], bridge="yes"),
    train(3, [(540, 100), (800, 100)], [3, 4]),
    train(4, [(800, 100), (1150, 100)], [4, 5], tunnel="yes"),
]


def test_bridge_does_not_dip_into_the_ditch_nor_tunnel_climb_the_hill():
    t = F.trace_tracks(RAIL_NET, A, valley(), 5.0)
    assert np.abs(t["track-2"]["p"][:, 2] - 200).max() < 0.7 and t["track-2"]["bridge"]
    assert np.abs(t["track-1"]["p"][:, 2] - 200).max() < 0.7
    assert t["track-4"]["tunnel"] and t["track-4"]["p"][:, 2].max() < 203


def test_joining_segments_match_in_height_without_roller_coaster_slopes():
    z = valley() + np.random.default_rng(1).normal(0, 0.6, (41, 241)).astype("float32")
    t = F.trace_tracks(RAIL_NET, A, z, 5.0)
    for a, b in ((1, 2), (2, 3), (3, 4)):
        assert np.allclose(t[f"track-{a}"]["p"][-1], t[f"track-{b}"]["p"][0])
    for v in t.values():
        p = v["p"]
        assert np.abs(np.diff(p[:, 2]) / np.hypot(*np.diff(p[:, :2], axis=0).T)).max() < 0.035


def test_follows_the_valley_slope():
    x = np.arange(241) * 5.0
    t = F.trace_tracks([train(1, [(50, 100), (1150, 100)])], A, np.tile(200 + x * 0.015, (41, 1)).astype("float32"), 5.0)
    p = t["track-1"]["p"]
    assert np.abs(p[:, 2] - 200 - p[:, 0] * 0.015).max() < 0.1


def test_one_mouth_per_tunnel_end_and_adjacent_tracks_share_it():
    t = F.trace_tracks(RAIL_NET, A, valley(), 5.0)
    b = F.mouths(t)
    assert len(b) == 1  # the other end leaves the map: no track arrives
    assert np.allclose(b[0]["p"][:2], (800, 100)) and np.allclose(b[0]["d"], (1, 0)) and b[0]["width"] == 6
    double = RAIL_NET + [train(13, [(540, 105), (800, 105)], [13, 14]), train(14, [(800, 105), (1150, 105)], [14, 15], tunnel="yes")]
    b = F.mouths(F.trace_tracks(double, A, valley(), 5.0))
    assert len(b) == 1 and np.allclose(b[0]["p"][:2], (800, 102.5)) and b[0]["width"] == 11


def test_nothing_without_a_railway():
    assert F.trace_tracks([], A, valley(), 5.0) == {} and F.mouths({}) == []


def test_underpass_has_no_tunnel_mouth():
    t = F.trace_tracks(RAIL_NET, A, valley(), 5.0)
    assert len(F.mouths(t, valley(), 5.0)) == 1
    assert F.mouths(t, np.full((41, 241), 200.0, "float32"), 5.0) == []  # no hillside in front
    assert F.mouths(t, valley(), 5.0, cKDTree([(806.0, 104.0)])) == []  # a street above the block
