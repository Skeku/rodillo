import numpy as np
import pytest

from generator.ride import RideError, Ride
from generator.road_trace import adjust

TEST_TO_METERS = lambda g: np.array([(q["lon"], q["lat"]) for q in g], float)  # in the tests, degrees = meters


def track(id, graph_nodes, points, **tags):
    return {
        "type": "way",
        "id": id,
        "nodes": graph_nodes,
        "geometry": [{"lon": x, "lat": y} for x, y in points],
        "tags": {"highway": "secondary", **tags},
    }


def ride(points, noise=5.0, seed=1):
    p = np.asarray(points, float)
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    d = np.arange(0, s[-1], 8.0)
    q = np.stack([np.interp(d, s, p[:, i]) for i in (0, 1)], 1)
    r = np.random.default_rng(seed).normal(0, noise, q.shape)
    # GPS errs slowly, not in jumps.
    k = np.exp(-(np.arange(-20, 21) ** 2) / 50)
    k /= np.sqrt((k**2).sum())
    r = np.stack([np.convolve(r[:, i], k, "same") for i in (0, 1)], 1)
    return Ride("", d / 8, d, q + r, None, None)


def test_stays_on_the_right_one_of_two_parallels():
    street_net = [
        track(1, [1, 2], [(0, 0), (3000, 0)]),
        track(2, [3, 4], [(0, 20), (3000, 20)]),
        track(3, [1, 3], [(0, 0), (0, 20)]),
        track(4, [2, 4], [(3000, 0), (3000, 20)]),
    ]
    t = adjust(ride([(0, 0), (3000, 0)]), street_net, TEST_TO_METERS)
    assert (np.abs(t.centerline[:, 1]) < 1).mean() > 0.97
    assert len(t.steps) <= 3


def test_out_and_back_is_one_edge_with_two_directions():
    t = adjust(ride([(0, 0), (1000, 0), (0, 0)]), [track(1, [1, 2], [(-200, 0), (1200, 0)])], TEST_TO_METERS)
    assert len(t.edges) == 1
    assert [b for _, b in t.steps] == [True, False]
    assert abs(t.extent - 2000) < 40  # start, turn and finish carry the GPS error


def test_keeps_its_road_at_a_grade_separated_crossing():
    street_net = [track(1, [1, 2], [(0, 0), (2000, 0)]), track(2, [3, 4], [(1000, -1000), (1000, 1000)], bridge="yes")]
    t = adjust(ride([(0, 0), (2000, 0)]), street_net, TEST_TO_METERS)
    assert [a.bridge for a in t.edges] == [False]


def test_without_a_road_keeps_the_track_and_warns():
    street_net = [track(1, [1, 2], [(0, 0), (1000, 0)]), track(2, [3, 4], [(1300, 0), (2500, 0)])]
    t = adjust(ride([(0, 0), (2500, 0)], noise=2), street_net, TEST_TO_METERS)
    ensure_clear = t.centerline[t.axis_type == -1]
    assert 180 < np.ptp(ensure_clear[:, 0]) < 420
    assert any("No road on the map from km" in a for a in t.notices)
    assert np.hypot(*np.diff(t.centerline, axis=0).T).max() < 2.1


def test_turn_at_a_junction():
    street_net = [track(1, [1, 2, 3], [(0, 0), (1000, 0), (2000, 0)]), track(2, [2, 4], [(1000, 0), (1000, 1200)])]
    t = adjust(ride([(0, 0), (1000, 0), (1000, 1200)]), street_net, TEST_TO_METERS)
    assert len(t.edges) == 2 and abs(t.extent - 2200) < 25


def test_to_route_increases_from_start_to_end():
    s = ride([(0, 0), (1000, 0), (0, 0)])
    t = adjust(s, [track(1, [1, 2], [(-200, 0), (1200, 0)])], TEST_TO_METERS)
    x = t.to_route(np.linspace(0, s.extent, 200))
    assert x[0] == 0 and x[-1] == pytest.approx(t.extent, abs=1) and (np.diff(x) >= 0).all()
    assert abs(t.to_route(np.array([1000.0]))[0] - 1000) < 40


def test_no_streets_is_reported_in_one_sentence():
    with pytest.raises(RideError, match="no street or path"):
        adjust(ride([(300, 1500), (2700, 1500)], 2), [], TEST_TO_METERS)
