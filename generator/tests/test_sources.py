import io
import json

import numpy as np
import pytest

from generator import sources as F


class R:
    def __init__(self, content, status_code=200):
        self.content, self.status_code = content, status_code


@pytest.fixture
def street_net(tmp_path, monkeypatch):
    monkeypatch.setattr(F, "CACHE", tmp_path)
    monkeypatch.setattr(F.time, "sleep", lambda s: pauses.append(s))
    monkeypatch.setattr(F, "_osm_from_extract", lambda query_text: None)  # the regional fallback is tested in test_extracto.py
    pauses, requested, plan = [], [], {}

    def ask(url, params, data):
        requested.append((url, params, data))
        return plan["f"](url, params, data, len(requested))

    monkeypatch.setattr(F, "_request", ask)
    return type("Red", (), dict(requested=requested, pauses=pauses, plan=plan))


FAR = [(-3.80, 42.20), (-3.70, 42.13)]


def test_rectangle_snaps_to_whole_kilometers():
    c = F.rectangle_area(FAR, 1500)
    assert all(v % 1000 == 0 for v in (c.x0, c.y0, c.x1, c.y1))
    p = F.to_utm(FAR)
    assert c.x0 <= p[:, 0].min() - 1500 and c.y1 >= p[:, 1].max() + 1500


def test_cells_cover_the_whole_rectangle():
    c = F.Box(0, 0, 13000, 10000)
    assert sum(k.km2 for k in c.grid_cells(4000)) == c.km2


def test_outside_spain():
    with pytest.raises(F.NoData, match="IGN maps"):
        F.rectangle_area([(2.35, 48.85), (2.4, 48.9)], 1500)


def image(params):
    from PIL import Image

    b = io.BytesIO()
    Image.new("RGB", (params["WIDTH"], params["HEIGHT"]), (90, 120, 60)).save(b, "PNG")
    return b.getvalue()


def test_retry_after_a_failed_cell_requests_only_the_missing_ones(street_net):
    bounds = F.Box(0, 0, 8000, 8000)
    street_net.plan["f"] = lambda u, p, d, n: R(image(p)) if n <= 2 else R(b"caido", 500)
    with pytest.raises(F.NoData, match="LiDAR map"):
        F.lidar(bounds)
    street_net.requested.clear()
    street_net.plan["f"] = lambda u, p, d, n: R(image(p))
    assert F.lidar(bounds).shape == (4000, 4000, 3)
    assert len(street_net.requested) == 2
    corners = {float(v) for _, p, _ in street_net.requested for v in p["BBOX"].split(",")}
    assert corners <= {0, 4000, 8000}


def test_osm_waits_after_a_429_and_switches_server(street_net):
    ok = json.dumps({"elements": [{"type": "way", "id": 1, "tags": {}}]}).encode()
    street_net.plan["f"] = lambda u, p, d, n: R(b"", 429) if n == 1 else R(ok)
    assert len(F.osm(F.Box(270000, 4680000, 272000, 4682000))) == 1
    assert street_net.pauses[0] == 30 and street_net.requested[0][0] != street_net.requested[1][0]
    assert list(F.CACHE.glob("*.txt"))


def test_osm_rejects_a_truncated_result(street_net):
    bad_value = json.dumps({"elements": [], "remark": "runtime error: Query timed out"}).encode()
    street_net.plan["f"] = lambda *a: R(bad_value)
    with pytest.raises(F.NoData, match="OpenStreetMap is not responding"):
        F.osm(F.Box(270000, 4680000, 272000, 4682000))
    assert not list(F.CACHE.glob("*.json"))


def test_relief_holes():
    z = np.ones((200, 200), "float32")
    z[50:52, 50:52] = np.nan
    assert np.isfinite(F.fill_holes(z)).all()
    z[:, :100] = np.nan
    with pytest.raises(F.NoData, match="Missing relief at"):
        F.fill_holes(z)


def test_image_of_another_size_is_rejected(street_net):
    street_net.plan["f"] = lambda u, p, d, n: R(image({"WIDTH": 10, "HEIGHT": 10}))
    with pytest.raises(F.NoData):
        F.lidar(F.Box(0, 0, 4000, 4000))
    assert not list(F.CACHE.glob("*.img"))


def test_neighboring_route_map_is_reused_only_if_it_covers(monkeypatch, tmp_path):
    monkeypatch.setattr(F, "CACHE", tmp_path)
    large, inside, outside = (
        F._overpass_query(F.Box(*c))
        for c in ((271000, 4681000, 274000, 4684000), (271500, 4681500, 272500, 4682500), (273000, 4681500, 275000, 4682500))
    )
    k = F._cache_key("osm", None, large)
    (tmp_path / f"{k}.json").write_text('{"elements": [{"type": "node", "id": 1}]}')
    (tmp_path / f"{k}.txt").write_text(f"time\nurl\n{large}\n")
    assert F._osm_neighbors(inside) == [{"type": "node", "id": 1}] and F._osm_neighbors(outside) is None
    monkeypatch.setattr(F, "_request", lambda *a: pytest.fail("there was no need to request it"))
    assert F._osm_cell(inside)[0]["id"] == 1
