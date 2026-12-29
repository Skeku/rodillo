"""What the map says about sidewalks and parking wins over what is inferred."""

import numpy as np
from generator import package as P

TO_METERS = lambda g: np.array([[q["lon"], q["lat"]] for q in g], float)


def street(**t):
    return [{"type": "way", "tags": {"highway": "residential", **t}, "geometry": [{"lon": 0, "lat": 0}, {"lon": 0, "lat": 100}]}]


def sides(osm_elements, reverse_order=False):
    y = np.arange(0, 101, 2.0)
    p = np.c_[np.zeros(len(y)), y[::-1] if reverse_order else y, np.zeros(len(y))]
    return P.sides(p, np.zeros((60, 60), "float32"), 5, None, None, None, P.said(osm_elements, TO_METERS, "sidewalk"))


def test_sidewalk_only_on_the_mapped_side_also_in_reverse():
    right, left = sides(street(sidewalk="right"))
    assert set(right) == {"3"} and set(left) == {"0"}
    right, left = sides(street(sidewalk="right"), reverse_order=True)
    assert set(right) == {"0"} and set(left) == {"3"}


def test_both_sides_per_side_and_silence_when_unknown():
    assert [set(v) for v in sides(street(sidewalk="both"))] == [{"3"}, {"3"}]
    assert [set(v) for v in sides(street(**{"sidewalk:left": "no", "sidewalk:right": "yes"}))] == [{"3"}, {"0"}]
    assert P.said(street(), TO_METERS, "sidewalk") is None and P.said(street(sidewalk="separate"), TO_METERS, "sidewalk") is None


def test_parking():
    n = np.tile([1.0, 0.0], (3, 1))
    p = np.array([[0, 40.0], [0, 50.0], [30, 50.0]])
    m = P.said(street(**{"parking:right": "lane", "parking:left": "no"}), TO_METERS, "parking")
    assert P.value_along(m, p, n).tolist() == [1, 1, -1] and P.value_along(m, p, -n).tolist() == [0, 0, -1]


def test_car_parks_beside_a_traffic_light_not_on_it():
    from generator import street_furniture as M

    r = M._heading(np.array([1.0, 0.0]))  # car pointing east
    car = lambda x, y: {"t": "car", "p": np.array([x, y]), "y": 0.0, "r": r}
    s = {"t": "trafficLight", "p": np.array([0.0, 0.0]), "y": 0.0, "r": 0.0}
    a, b, c = car(1.8, 0.2), car(0.0, 1.6), car(9.0, 0.0)
    assert [q["t"] for q in M.clear_cars([s, a, b, c])] == ["trafficLight", "car", "car"]
    assert M.clear_cars([a]) == [a]


def test_codes_do_not_mix_at_the_chunk_edge():
    p = np.array([[490.0, 10, 0, 0, 3, 0], [494, 10, 0, 4, 3, 0], [506, 10, 0, 16, 7, 7], [510, 10, 0, 20, 7, 7]])
    (_, a), (_, b) = P.cut_at(p, codes=4)
    assert a[-1, 0] == b[0, 0] == 500 and a[-1, 3] == 10  # the distance is interpolated
    assert set(a[:, 4]) | set(b[:, 4]) == {3, 7} and set(a[:, 5]) | set(b[:, 5]) == {0, 7}


def test_unmapped_city_street_gets_a_sidewalk_and_a_rural_one_does_not():
    assert P.said(street(maxspeed="30"), TO_METERS, "sidewalk")[1].all()
    assert P.said(street(maxspeed="30", sidewalk="no"), TO_METERS, "sidewalk")[1].any() == False  # noqa: E712
    assert P.said(street(maxspeed="signals"), TO_METERS, "sidewalk") is None
