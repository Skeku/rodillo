import numpy as np

from generator import terrain as T
from generator.profile import sample_grid


def hillside(n=200, step=5.0):
    y, x = np.mgrid[0:n, 0:n] * step
    return (0.05 * x + 0.5 * y + 2 * np.sin(x / 60)).astype("float32")


def straight_line(a, b):
    n = int(np.hypot(*(np.subtract(b, a))) / 2) + 1
    return np.stack([np.linspace(a[i], b[i], n) for i in (0, 1)], 1)


def polylines(z):
    a, b = straight_line((200, 200), (800, 260)), straight_line((500, 100), (480, 700))
    ca, cb = sample_grid(z, 5.0, a).astype(float), sample_grid(z, 5.0, b).astype(float)
    junction = np.interp(495, a[:, 0], ca)
    cb += (junction - np.interp(230, b[:, 1], cb)) * np.exp(-(((b[:, 1] - 230) / 40) ** 2))
    return [(a, ca, 6), (b, cb, 5)]


def test_roadway_stays_above_terrain_across_its_width():
    z = hillside()
    for (p, c, w), cap in zip(polylines(z), ((0.02, 0.3), (0.6, 0.6))):  # the second climbs at 50%, more than any street
        t = T.settle(z, 5.0, [(p, c, w)])
        d = np.gradient(p, axis=0)
        n = np.stack([-d[:, 1], d[:, 0]], 1) / np.hypot(*d.T)[:, None]
        for side in (-w / 2, 0, w / 2):
            h = c - sample_grid(t, 5.0, p + n * side)
            assert h.min() >= -cap[0] and h.max() <= cap[1]


def test_neither_road_is_buried_at_a_junction():
    z = hillside()
    ls = polylines(z)
    t = T.settle(z, 5.0, ls)
    p, c, _ = ls[0]
    assert (c - sample_grid(t, 5.0, p)).min() > -0.35


def test_no_change_far_from_the_road():
    z = hillside()
    assert np.array_equal(T.settle(z, 5.0, polylines(z)[:1])[70:], z[70:])


def test_no_trees_or_meadow_on_the_roadway():
    cover_grid = np.full((400, 400), T.WOODLAND, "uint8")
    p = straight_line((200, 200), (800, 260))
    house = [np.array([(300, 400), (320, 400), (320, 415), (300, 415)])]
    r = T.mark_up(cover_grid, 2.5, [(p, 6)], [(straight_line((100, 600), (900, 600)), 3)], house)
    y, x = np.nonzero(r == T.WOODLAND)
    d = np.sqrt((((np.stack([x, y], 1) * 2.5 + 1.25)[:, None] - p[None, ::3]) ** 2).sum(-1)).min(1)
    assert d.min() > 3 + 4
    assert r[162, 124] == T.BUILT_UP and r[int(230 / 2.5), int(500 / 2.5)] == T.ROADWAY


def test_hill_to_the_south_casts_shadow_north():
    z = np.zeros((400, 400), "float32")
    z[100:110, 150:250] = 200
    s = T.shadow(z, 5.0, np.zeros_like(z))
    assert s[140, 200] == 0  # 150 m north of a 200 m wall
    assert s[60, 200] == 255 and s[300, 200] == 255


def test_land_cover_has_no_seams():
    r = np.random.default_rng(3)
    o = np.repeat(np.repeat(r.integers(40, 200, (90, 90, 3), dtype="uint8"), 50, 0), 50, 1)
    l = np.zeros((2250, 2250, 3), "uint8")
    assert (T.land_cover(o, l, block=2000) != T.land_cover(o, l, block=5000)).mean() < 0.001


def test_clearing_lowers_what_pokes_through():
    z = np.full((100, 100), 10.0, "float32")
    p = straight_line((100, 250), (400, 250))
    r = T.clear_up(z, 5.0, [(p, np.full(len(p), 9.5), 6)])
    n = np.array([0.0, 1.0])
    assert all((9.5 - sample_grid(r, 5.0, p + n * k)).min() > 0 for k in (-3, 0, 3))
    assert r[70, 50] == 10


def test_flatten_removes_spikes_between_street_and_house_only():
    z = np.full((41, 41), 10.0, "float32")
    z[20, 22] = z[20, 5] = 12  # one next to the house and another in open country
    z[20, 23] = 20  # a real crag stays
    street = [(np.c_[np.full(41, 100.0), np.arange(41) * 5.0], np.full(41, 10.0), 6)]
    r = T.flatten(z, 5, street, [np.array([(112, 95), (125, 95), (125, 105), (112, 105)], float)])
    assert abs(r[20, 22] - 10.05) < 1e-3 and r[20, 5] == 12 and r[20, 23] == 20
    assert T.flatten(z, 5, street, []) is z


def test_flatten_does_not_leave_a_higher_street_hanging():
    z = np.full((41, 41), 11.5, "float32")
    streets = [(np.c_[np.full(41, x), np.arange(41) * 5.0], np.full(41, y), 6) for x, y in ((100.0, 10.0), (115.0, 11.5))]
    r = T.flatten(z, 5, streets, [np.array([(122, 95), (135, 95), (135, 105), (122, 105)], float)])
    assert r[20, 21:26].min() >= 11.5


def test_high_street_gets_an_embankment_that_does_not_cover_ours():
    z = np.zeros((60, 60), "float32")
    y = np.arange(0, 290, 4.0)
    our_road = (np.c_[np.full(len(y), 100.0), y], np.zeros(len(y)), 6)
    raised = (np.c_[np.full(len(y), 125.0), y], np.full(len(y), 6.0), 5)
    r = T.embankment(z, 5, [raised], [our_road])
    assert 5.5 < r[30, 25] < 6 and 4 < r[30, 26] < 5 and 0 < r[30, 27] < 1.5 and r[30, 40] == 0
    assert (r[30, 19:22] <= 0).all()


def test_river_with_banks_is_not_widened_and_one_without_is_painted():
    cover_grid = np.full((200, 200), T.SCRUB, "uint8")
    shore = np.array([[100, 0], [106, 0], [106, 200], [100, 200]], float)
    r = T.wet(cover_grid, 1, [shore], [np.array([[103.0, 0], [103, 199]]), np.array([[20.0, 0], [20, 199]])])
    assert 6 <= (r[100, 60:150] == T.WATER).sum() <= 8 and 14 <= (r[100, :50] == T.WATER).sum() <= 18


def test_track_keeps_its_gap_beside_a_higher_road():
    x = np.arange(0, 500, 3.0)
    highway_line, train = (
        (np.c_[x, np.full(len(x), 200.0)], np.full(len(x), 206.0), 6.0),
        (np.c_[x, np.full(len(x), 215.0)], np.full(len(x), 200.0), 9.0),
    )
    z = T.settle(np.full((100, 100), 200.0, "float32"), 5.0, [highway_line])
    assert z[43, 50] > 204  # the bug: there is more than 4 m of earth over the track
    r = T.cutting(z, 5.0, [train], [highway_line])
    assert r[43, 50] < 200 and np.allclose(r[40, 50], z[40, 50]) and np.all(r <= z)
    assert np.allclose(T.cutting(z, 5.0, [], [highway_line]), z)


def test_route_embankment_does_not_jump_across_the_track():
    x = np.arange(0, 495, 2.0)
    highway_line, train = (
        (np.c_[x, np.full(len(x), 200.0)], np.full(len(x), 209.0), 6),
        (np.c_[x, np.full(len(x), 210.0)], np.full(len(x), 200.0), 9),
    )
    before = np.full((100, 100), 199.6, "float32")
    z = T.settle(before, 5.0, [highway_line])
    r = T.cutting(z, 5.0, [train], [highway_line], before=before)
    assert z[44, 50] > 200.5 and np.all(r[43:, 50] <= 199.7)  # before, a hump was left between the track and the river
    assert np.allclose(r[:40], z[:40])  # on the road side, its embankment remains


def test_parking_lot_is_not_meadow_but_its_garden_is():
    c = lambda x0, y0, x1, y1: [{"lon": x, "lat": y} for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0))]
    way = lambda g, **t: {"type": "way", "geometry": g, "tags": t}
    A = lambda g: np.array([(q["lon"], q["lat"]) for q in g], float)
    p = T.paved_areas(
        [
            way(c(50, 50, 100, 100), amenity="parking"),
            way(c(150, 50, 200, 100), amenity="parking", surface="grass"),
            way(c(50, 150, 100, 200), leisure="pitch"),
            way(c(150, 150, 200, 200)[:-1], amenity="parking"),
        ],
        A,
    )
    plaza = {
        "type": "relation",
        "tags": {"place": "square"},
        "members": [
            {"role": "outer", "geometry": way(c(0, 0, 30, 30))["geometry"]},
            {"role": "inner", "geometry": way(c(10, 10, 20, 20))["geometry"]},
        ],
    }
    assert len(T.paved_areas([plaza, way(c(0, 0, 30, 30), place="square"), way(c(0, 0, 30, 30), place="square", leisure="park")], A)) == 2
    assert len(p) == 1
    cover_grid = np.full((100, 100), T.MEADOW, "uint8")
    cover_grid[30, 30] = T.WOODLAND
    r = T.pave(cover_grid, 2.5, p, [A(c(50, 50, 70, 70))])
    assert r[36, 36] == T.BUILT_UP and r[24, 24] == T.MEADOW and r[30, 30] == T.WOODLAND and r[60, 60] == T.MEADOW


def test_in_town_shade_is_not_grass_but_a_green_garden_is():
    cover_grid = np.full((120, 120), T.SCRUB, "uint8")  # 300 x 300 m
    cover_grid[70:74, 58:62] = T.MEADOW
    street = [(np.c_[np.full(121, 150.0), np.arange(121) * 2.5], 6)]
    city_blocks = [np.array([(x, y), (x + 20, y), (x + 20, y + 20), (x, y + 20)], float) for x in (115, 165) for y in range(100, 220, 24)]
    r = T.mark_up(cover_grid, 2.5, street, [], city_blocks)
    beside = r[42:86, 62:65]  # 5 to 12 m from the centerline, in the middle of the village
    assert (beside[:26] == T.BUILT_UP).all()
    assert (r[5:15, 63:70] != T.BUILT_UP).all()  # outside the village the verge continues
    assert (r[71:73, 58] == T.MEADOW).any() or (r[70:74, 58:62] == T.VERGE).any()
