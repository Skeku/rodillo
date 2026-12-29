import numpy as np
import shapely

from generator.asphalt import Surface, sink
from generator.road_trace import width_of, bend_arc


def hoop(r=15, n=8, c=(100, 100)):
    a = np.linspace(0, 2 * np.pi, n + 1)
    return np.stack([c[0] + r * np.cos(a), c[1] + r * np.sin(a)], 1)


def straight_line(a, b, y=10.0):
    p = np.linspace(a, b, 40).astype(float)
    return p, np.full(40, float(y))


def test_roundabout_in_pieces_comes_out_whole_with_its_island():
    c = np.array([100.0, 100])
    p = hoop()
    arc_pieces = [bend_arc(p[i : i + 3], c, 15.0) for i in range(0, 8, 2)]
    r = np.concatenate([np.hypot(*(a - c).T) for a in arc_pieces])
    assert np.ptp(r) < 0.01  # round, not flattened
    s = Surface(
        [(a, np.full(len(a), 5.0), 6.0) for a in arc_pieces] + [(*straight_line((115, 100), (200, 100), 5), 6.0)], [(115, 100)], [(c, 15.0)]
    )
    assert s.shape.geom_type == "Polygon" and len(s.shape.interiors) == 1 and len(s.islands) == 1
    assert not s.inside(c[None])[0]
    a = np.linspace(0, 6.28, 200)
    assert s.inside(c + 15 * np.stack([np.cos(a), np.sin(a)], 1)).all()


def test_neighboring_chunks_cover_the_same_and_match_at_the_edge():
    s = Surface([(*straight_line((0, 40), (200, 60)), 6.0), (*straight_line((90, 0), (110, 100)), 5.0)], [(100, 50)])
    a, b = s.chunk(0, 0, 100), s.chunk(100, 0, 100)
    area = lambda t: sum(shapely.Polygon(t[0][i, :2]).area for i in t[1])
    zone = s.shape.intersection(shapely.box(0, 0, 200, 100)).area
    assert abs(area(a) + area(b) - zone) < 0.5
    en = lambda t: {tuple(np.round(v, 2)) for v in t[0] if abs(v[0] - 100) < 1e-6}
    assert en(a) == en(b) and len(en(a)) >= 2
    assert np.allclose(a[0][:, 2], 10 - 0.04)


def test_parallel_streets_stay_apart_and_the_junction_is_rounded():
    s = Surface(
        [(*straight_line((0, 0), (100, 0)), 5.0), (*straight_line((0, 9), (100, 9)), 5.0), (*straight_line((50, 9), (50, 80)), 5.0)],
        [(50, 9)],
    )
    assert not s.inside(np.array([[20, 4.5]]))[0]
    assert s.inside(np.array([[53.0, 12.0]]))[0]  # corner


def test_terrain_stays_below_all_the_asphalt():
    z = np.fromfunction(lambda f, c: c * 1.5, (60, 60))  # 30% hillside
    p, y = straight_line((150, 20), (150, 280), 45)
    s = Surface([(p, y, 6.0)])
    r = sink(z, 5, s)
    from generator.profile import sample_grid

    edge = np.concatenate([p + [d, 0] for d in (-3, 0, 3)])
    assert (sample_grid(r, 5, edge) < 45 - 0.1).all()
    assert r[30, 50] == z[30, 50]


def test_width_comes_from_the_map():
    assert width_of({"highway": "tertiary", "width": "7,5 m"}, False) == 7.5
    assert width_of({"highway": "residential"}, True) == 4.2
    assert width_of({"highway": "tertiary", "lanes": "2"}, False) == 6.2
    assert width_of({"highway": "tertiary", "lanes": "x"}, False) == 6
    assert width_of({"highway": "tertiary"}, True, 20) > width_of({"highway": "residential"}, True, 8)


def test_every_roundabout_entry_yields_and_exits_do_not():
    from generator.package import yield_lines
    from generator.road_trace import Edge

    c, p = np.array([100.0, 100]), hoop()
    arc_pieces = [
        Edge(i, bend_arc(p[i * 4 : i * 4 + 5], c, 15.0), "tertiary", width=6, endpoints=(1 + i, 2 - i), is_single=True, roundabout=0)
        for i in (0, 1)
    ]
    enters = Edge(5, straight_line((200, 100), (115, 100))[0], "tertiary", width=4, endpoints=(9, 1), is_single=True)
    out = Edge(6, straight_line((85, 100), (20, 100))[0], "tertiary", width=4, endpoints=(2, 8), is_single=True)
    s = Surface([(a.points, np.zeros(len(a.points)), a.width) for a in (*arc_pieces, enters, out)], [(115, 100), (85, 100)], [(c, 15.0)])
    q = yield_lines([*arc_pieces, enters, out], [(c, 15.0)], s)
    assert len(q) >= 3 and all(v[:, 0].min() > 115 for v in q)
    double = Edge(7, straight_line((200, 100), (115, 100))[0], "tertiary", width=6, endpoints=(9, 1))
    d = yield_lines([*arc_pieces, double], [(c, 15.0)], s)
    assert d and all((v[:, 1] > 100).all() for v in d)  # heading west, the right is north


def test_raised_access_does_not_tilt_the_road_beside_it():
    mine, raised = straight_line((0, 0), (200, 0), 10), straight_line((0, 7), (200, 7), 15)
    s = Surface([(*mine, 6.0), (*raised, 5.0)], ridden=1)
    x = np.arange(20, 180, 3.0)
    for d in (-3, -1.5, 0, 1.5, 3):
        assert np.abs(s.elevation(np.c_[x, np.full(len(x), d)]) - 10).max() < 0.02
    assert np.abs(s.elevation(np.c_[x, np.full(len(x), 8.0)]) - 15).max() < 0.02


def test_elevation_is_continuous_at_the_junction():
    a = np.linspace(0, 200, 101)
    mine = (np.c_[a, np.zeros(101)], 10 + 0.05 * a, 6.0)
    b = np.linspace(0, 80, 41)
    side = (np.c_[np.full(41, 100.0), b], 15 + 0.08 * b, 5.0)
    s = Surface([mine, side], [(100, 0)], ridden=1)
    y = s.elevation(np.c_[np.full(81, 100.0), np.linspace(0, 40, 81)])
    assert np.abs(np.diff(y)).max() < 0.15 and abs(y[-1] - 18.2) < 0.1


def test_mesh_follows_the_centerline_despite_a_higher_street_beside_it():
    s = Surface([(*straight_line((0, 50), (100, 50), 10), 6.0), (*straight_line((0, 55), (100, 55), 14), 5.0)], ridden=1)
    v, tri = s.chunk(0, 0, 100)
    assert abs(sum(shapely.Polygon(v[i, :2]).area for i in tri) - s.shape.intersection(shapely.box(0, 0, 100, 100)).area) < 1
    for x in np.arange(3, 97, 1.7):
        q = shapely.Point(x, 50.2)
        t = next(i for i in tri if shapely.Polygon(v[i, :2]).buffer(1e-6).contains(q))
        A = np.c_[v[t, :2], np.ones(3)]
        assert abs(np.linalg.solve(A, v[t, 2]) @ [x, 50.2, 1] - 9.96) < 0.05


def test_river_never_climbs_and_its_bed_stays_below():
    from generator.asphalt import carve_riverbed
    from generator.package import water_sheet

    z = np.fromfunction(lambda f, c: 50 - c * 0.05 + 3 * (np.abs(f - 20) > 3), (41, 61)).astype("float32")
    z[20, 30] = 60  # a bridge the terrain model takes for ground
    way = lambda p, **t: {"type": "way", "tags": t, "geometry": p}
    a = [
        way([(0, 100), (300, 100)], waterway="river"),
        way([(0, 92), (300, 92), (300, 108), (0, 108), (0, 92)], natural="water"),
        way([(100, 180), (110, 180), (110, 190), (100, 180)], natural="water"),
    ]
    l = water_sheet(a, lambda g: np.array(g, float), z)
    y = l.elevation(np.c_[np.arange(5, 295, 10.0), np.full(29, 100.0)])
    assert (np.diff(y) <= 1e-6).all() and abs(y[0] - 50) < 1 and y[14] < 50
    assert not l.inside(np.array([[106, 184.0]]))[0]  # the pond in the woodland is not the river
    r = carve_riverbed(z, 5, l)
    assert r[20, 10] <= l.elevation(np.array([[50, 100.0]]))[0] - 0.6 and r[10, 10] == z[10, 10]
    kept = carve_riverbed(z, 5, l, roads=[(np.array([[0, 100.0], [100, 100.0]]), 6.0)])
    assert kept[20, 10] == z[20, 10] and kept[20, 40] == r[20, 40] < z[20, 40]  # the road keeps its embankment, and beyond it there is water
    v, tri = l.chunk(0, 0, 500)
    assert len(tri) and np.isfinite(v).all()


def test_cars_stay_off_the_roadway_and_the_crosswalk_goes_on_it():
    from types import SimpleNamespace
    from generator import street_furniture as M
    from generator.road_trace import Edge

    p = np.stack([np.linspace(0, 200, 201), np.full(201, 100.0)], 1)
    a, street = (
        Edge(0, p, "tertiary", width=6, endpoints=(1, 2)),
        Edge(9, p[:, ::-1] + [40, 0], "residential", width=5, endpoints=(3, 4), track=7),
    )
    elevations = {0: np.zeros(201), 9: np.zeros(201)}
    t = SimpleNamespace(edges=[a], others=[street], centerline=p)
    s = Surface([(p, np.zeros(201), 6.0), (street.points, np.zeros(201), 5.0)], ridden=1)
    houses = [np.array([(x, y), (x + 8, y), (x + 8, y + 8), (x, y + 8)], float) for x in (125, 150) for y in range(120, 200, 12)]
    grid_node = lambda q, **g: {"type": "node", "xy": q, "tags": g}
    things, crosswalks = M.gather(
        t,
        [
            grid_node((100, 100), highway="crossing"),
            grid_node((50, 104), highway="street_lamp"),
            grid_node((160, 100), highway="stop", direction="forward"),
        ],
        lambda g: np.array([e["xy"] for e in g], float),
        elevations,
        np.zeros((60, 60)),
        5,
        s,
        houses,
        [],
    )
    element_types = {c["t"] for c in things}
    assert {"streetLamp", "signal", "car"} <= element_types and 5 <= len(crosswalks) <= 7
    assert all(s.inside(q).all() and abs(q[:, 0].mean() - 100) < 0.1 for q in crosswalks)
    own = [c for c in things if c["t"] != "car"]
    assert not s.inside(np.array([c["p"] for c in own])).any()
    assert all(abs(c["p"][1] - 100) > 10 for c in things if c["t"] == "car")
    high = next(c for c in things if c.get("k") == "stop")
    assert high["p"][1] < 97 and high["r"] == 270.0  # to the right of someone heading east, and facing them


def test_shop_sign_goes_on_the_wall_facing_the_road():
    from generator import street_furniture as M

    centerline = np.stack([np.linspace(0, 200, 101), np.zeros(101)], 1)
    house = {"footprint": np.array([(90, 6), (110, 6), (110, 16), (90, 16)], float), "sides": "clll", "elevation": 2.0}
    grid_node = lambda q, **g: {"type": "node", "xy": q, "tags": g}
    to_points = lambda g: np.array([e["xy"] for e in g], float)
    r = M.signs(
        [
            grid_node((100, 11), amenity="bar", name="Bar  One"),
            grid_node((101, 11), shop="butcher", name="Butcher Two"),
            grid_node((100, 90), shop="x", name="Far"),
            grid_node((100, 11), shop="vacant", name="Vacant"),
        ],
        to_points,
        centerline,
        [house],
    )
    assert [q["txt"] for q in r] == ["Bar One", "Butcher Two"]
    assert all(abs(q["p"][1] - 5.87) < 0.01 and q["r"] == 180.0 for q in r)  # faces south, toward the road
    a, b = r
    assert abs(a["p"][0] - b["p"][0]) > (a["w"] + b["w"]) / 2  # not underfoot


def test_long_names_are_not_broken():
    from generator.street_furniture import _short_text

    assert _short_text("Farmacia Laura Isabel Campos Jiménez") == "Farmacia Laura Isabel Campos"
    assert _short_text("Oficina de Correos de la Villa de Ejemplo") == "Oficina de Correos de la Villa"
    assert _short_text("Bar One") == "Bar One" and len(_short_text("X" * 50)) == 30


def test_close_high_track_is_held_up_by_a_wall():
    from scipy.spatial import cKDTree
    from generator.package import retaining_walls

    p = np.c_[np.arange(0, 200, 2.0), np.zeros(100), np.full(100, 10.0)]
    track = np.c_[np.arange(0, 200, 4.0), np.full(50, 12.0)]
    y = np.where(track[:, 0] > 80, 18.0, 11.0)
    h = retaining_walls(p, -1, 3.0, cKDTree(track), y)  # the track is on the left of someone heading east
    assert (h[:35] == 0).all() and 4 < h[70] < 7 and (retaining_walls(p, 1, 3.0, cKDTree(track), y) == 0).all()


def test_adjacent_lanes_at_different_heights_get_a_wall_between_them():
    from generator.package import stair

    x = np.arange(0, 200, 2.0)
    below = np.c_[x, np.zeros(100), np.full(100, 10.0)]
    above = np.c_[x, np.full(100, 6.4), np.where(x > 80, 12.0, 10.3)]
    h, d = stair(below, -1, 2.0, [(above, 4.0)])  # the upper one, on the left of someone heading east
    assert (h[:38] == 0).all() and np.allclose(h[45:95], 2.0) and np.allclose(d[45:95], 6.4 - 2.0 - 0.65)
    assert (stair(below, 1, 2.0, [(above, 4.0)])[0] == 0).all()  # on the other side, nothing
    assert (stair(above, 1, 2.0, [(below, 4.0)])[0] == 0).all()  # nor from the upper one


def test_side_bridge_railing_does_not_cross_the_roadway():
    from generator.package import parapets_of

    s = Surface([(*straight_line((0, 0), (200, 0), 5), 6.0)], ridden=1)
    y = np.arange(0, 41, 2.0)
    p = np.c_[np.full(len(y), 100.0), y, np.full(len(y), 5.0)]  # starts at the road centerline
    for side in parapets_of(p, 2.5, s):
        assert side == "00" + "2" * (len(y) - 2)  # the roadway reaches 3 m from the centerline
    p[:, 2] = 11  # the same bridge, but passing over it
    assert parapets_of(p, 2.5, s) == ["2" * len(y)] * 2


def test_side_street_height_does_not_leak_into_the_roadway_edge():
    a = np.linspace(0, 200, 101)
    b = np.linspace(0, 60, 31)
    s = Surface(
        [(np.c_[a, np.zeros(101)], np.full(101, 10.0), 8.0), (np.c_[np.full(31, 100.0), b], 10 + 0.15 * b, 5.0)], [(100, 0)], ridden=1
    )
    assert np.abs(s.elevation(np.array([[100, 3.9], [99, 4.0], [102, -4.0]])) - 10).max() < 0.02


def test_bridge_start_makes_no_step():
    a = np.linspace(0, 100, 51)
    slope = lambda x: 10 + 0.15 * x
    line = (np.c_[a, np.zeros(51)], slope(a), 6.0)
    finale = np.array([[99.9, 0.4]])
    without, with_it = (
        Surface([line], ridden=1),
        Surface([line], ridden=1, supports=[(np.c_[[102.0, 104, 106], np.zeros(3)], slope(np.array([102.0, 104, 106])), 6.0, True)]),
    )
    assert abs(without.elevation(finale)[0] - slope(99.9)) > 0.05 > 0.02 > abs(
        with_it.elevation(finale)[0] - slope(99.9)
    ) and with_it.shape.equals(without.shape)


def test_bridge_start_does_not_lift_the_street_passing_under_it():
    y = np.linspace(-60, 60, 61)
    below = (np.c_[np.zeros(61), y], np.zeros(61), 6.2)
    s = Surface([below], ridden=1, supports=[(np.c_[[4.0, 6, 8], np.zeros(3)], np.full(3, 3.0), 4.0, True)])
    assert np.abs(s.elevation(np.c_[np.linspace(-3, 3, 13), np.zeros(13)])).max() < 0.05


def test_diagonal_bridge_does_not_lift_the_edge_of_the_street_below():
    y = np.linspace(-60, 60, 61)
    below = (np.c_[np.zeros(61), y], np.zeros(61), 6.2)
    s = Surface([below], ridden=1, supports=[(np.array([[5.6, 5.0], [4.6, 3.4], [3.6, 1.8]]), np.full(3, 4.5), 4.0, True)])
    assert np.abs(s.elevation(np.array([[3.1, 1.0], [3.1, 2.0], [3.1, 3.0], [2.5, 2.0]]))).max() < 0.05


def test_railing_of_a_close_slightly_higher_bridge_stays_off_the_roadway():
    from generator.package import parapets_of

    s = Surface([(*straight_line((0, 50), (200, 50), 5), 6.0)], ridden=1)
    x = np.arange(0, 41, 2.0)
    neighbor, own = np.c_[x, np.full(21, 5.0), np.full(21, 6.6)], np.c_[x, np.zeros(21), np.full(21, 5.0)]
    assert sorted(set(v) == {"0"} for v in parapets_of(neighbor, 4.0, s, own, high=2.6)) == [False, True]


def test_elevation_is_kept_far_from_the_route():
    a = np.linspace(0, 200, 101)
    others = [(np.c_[a, np.full(101, 30.0 + 0.2 * k)], np.full(101, 12.0), 5.0) for k in range(4)]
    s = Surface([(np.c_[a, np.zeros(101)], np.full(101, 10.0), 6.0), *others], ridden=1)
    x, y = np.meshgrid(np.arange(-20, 220, 5.0), np.arange(-60, 90, 5.0))
    with np.errstate(over="raise", invalid="raise"):
        assert np.isfinite(s.elevation(np.c_[x.ravel(), y.ravel()])).all()
