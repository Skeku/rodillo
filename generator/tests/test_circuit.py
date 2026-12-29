import json

import numpy as np

from generator import circuit, container


def test_slopes_and_watts_are_the_written_ones(tmp_path):
    p = container.read(circuit.create(tmp_path).read_bytes())
    r, e = json.loads(p["route.json"]), np.frombuffer(p["centerline.f32"], "<f4").reshape(-1, 5)
    x = np.arange(len(e)) * r["step"]
    m = np.r_[0, np.cumsum([a for a, _ in circuit.CLIMB_PROFILE])]
    for a, b, (_, g) in zip(m, m[1:], circuit.CLIMB_PROFILE):
        middle = (x > a + 40) & (x < b - 40)
        assert np.abs(e[middle, 3] - g).max() < 0.1, (a, g)
    assert abs(r["extent"] - m[-1]) < 60
    assert [t["watts"] for t in r["segments"]] == [w for _, w in circuit.WATTS_PROFILE]
    assert r["segments"][0]["start"] == 0 and r["segments"][-1]["until"] == r["extent"]
    assert all(a["until"] == b["start"] for a, b in zip(r["segments"], r["segments"][1:]))
    assert len(p["real.f32"]) > 1000
