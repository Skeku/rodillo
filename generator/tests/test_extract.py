import json

from generator import extract as X, sources as F


def test_understands_the_generator_queries():
    q = F._overpass_query(F.Box(270000, 4680000, 272000, 4682000), [*F.FILTERS, *F.DETAIL_FILTERS, *F.SQUARE_FILTERS])
    l = X.parse_filters(q)
    assert len(l) == len(F.FILTERS) + len(F.DETAIL_FILTERS) + len(F.SQUARE_FILTERS)
    assert (
        X.valid("way", {"highway": "primary"}, l) and X.valid("node", {"amenity": "bar"}, l) and X.valid("relation", {"place": "square"}, l)
    )
    assert not X.valid("node", {"highway": "primary"}, l) and not X.valid("way", {"surface": "asphalt"}, l)
    only = X.parse_filters('(way["highway"="pedestrian"]["area"="yes"](1,2,3,4);)')
    assert X.valid("way", {"highway": "pedestrian", "area": "yes"}, only) and not X.valid("way", {"highway": "pedestrian"}, only)


C = lambda a, b, x0=None, x1=None: {
    "type": "Polygon",
    "coordinates": [[[x0 or a, a], [x1 or b, a], [x1 or b, b], [x0 or a, b], [x0 or a, a]]],
}
INDEX_URL = json.dumps(
    {
        "features": [
            {"geometry": C(0, 50), "properties": {"id": "country", "urls": {"pbf": "u1"}}},
            {"geometry": C(0, 10), "properties": {"id": "country/north", "urls": {"pbf": "u2"}}},
            {"geometry": C(0, 10, 9.9, 25), "properties": {"id": "country/east", "urls": {"pbf": "u3"}}},
        ]
    }
).encode()


def test_picks_the_smallest_regions_covering_the_area():
    asks = lambda u, extension, valid: INDEX_URL
    assert X.region_list((1, 1, 2, 2), asks) == [("country-north", "u2")] and X.region_list((60, 60, 61, 61), asks) == []
    assert X.region_list((5, 9, 6, 11), asks) == [
        ("country-north", "u2"),
        ("country-east", "u3"),
    ]  # on the boundary, both and not the whole country
    assert ("country", "u1") in X.region_list((9, 9, 11, 11), asks)


def test_on_a_boundary_merges_both_without_duplicates_and_saves_the_grid_squares(monkeypatch, tmp_path):
    opens = []
    grid_node = lambda i, la, lo: ({"type": "node", "id": i, "lat": la, "lon": lo, "tags": {"amenity": "bar"}}, (la, lo, la, lo))
    data = {
        "country-north": [grid_node(1, 5.1, 9.8), grid_node(2, 5.1, 9.95), grid_node(9, 1, 1)],
        "country-east": [grid_node(2, 5.1, 9.95), grid_node(3, 5.1, 10.1)],
    }

    def read(pbf):
        n = pbf.name.removesuffix(".osm.pbf")
        opens.append(n)
        return [e for e, _ in data[n]], X.np.array([c for _, c in data[n]], float)

    monkeypatch.setattr(X, "read", read)
    monkeypatch.setattr(X, "_opened", {})
    descends = lambda u, extension, valid: INDEX_URL if extension == "json" else b"OSMHeader"
    q = '(node["amenity"="bar"](5.05,9.7,5.2,10.2);)'
    for _ in range(2):
        assert sorted(e["id"] for e in X.run_query(q, (5.05, 9.7, 5.2, 10.2), tmp_path, descends)) == [1, 2, 3]
    monkeypatch.setattr(X, "_opened", {})
    X.run_query(q, (5.05, 9.7, 5.2, 10.2), tmp_path, descends)
    assert len(opens) == 4  # two grid squares per region, and on return they are already stored


def test_extract_is_used_after_the_server_fails_twice(monkeypatch, tmp_path):
    requested = []
    monkeypatch.setattr(F, "CACHE", tmp_path)
    monkeypatch.setattr(F, "_server_down", False)
    monkeypatch.setattr(F.time, "sleep", lambda s: None)
    monkeypatch.setattr(F, "_request", lambda *a: requested.append(a) or (_ for _ in ()).throw(OSError()))
    monkeypatch.setattr(X, "run_query", lambda *a: [{"type": "node", "id": 7}])
    bounds = F.Box(270000, 4680000, 276000, 4682000)
    assert F.osm(bounds) == [{"type": "node", "id": 7}] and len(requested) == 2  # the other zones no longer call anyone
