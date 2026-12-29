"""Test circuit: a made-up road with climbs and round-number watts, to check the trainer. No network and no real ride."""

import json
from pathlib import Path

import numpy as np

from . import container, package, terrain
from .sources import Box
from .profile import edge_elevations
from .ride import Ride
from .road_trace import adjust

ID = "testcircuit"
# (meters, slope in %). Between climbs, a flat so the trainer can settle.
CLIMB_PROFILE = ((600, 0), (500, 2), (300, 0), (500, 4), (300, 0), (300, 8), (300, 0), (700, -4), (300, 0), (450, -2), (350, 0))
# (meters, watts) for ERG: long steps, one short one and two big changes.
WATTS_PROFILE = ((600, 100), (700, 150), (700, 200), (500, 120), (300, 250), (700, 100), (1200, 180))
Y0, X0 = 750.0, 700.0
FADE = 40  # m over which one slope blends into the next


def _points():
    return np.r_[0, np.cumsum([a for a, _ in CLIMB_PROFILE])], np.r_[0, np.cumsum([a * p / 100 for a, p in CLIMB_PROFILE])]


def _elevation(x):
    return 200 + np.interp(x, *_points())


def _slope(x):
    """Mean of the surrounding 40 m: a round number all along the climb and no step at the change."""
    f = lambda v: np.interp(v, *_points())
    return (f(x + FADE / 2) - f(x - FADE / 2)) / FADE * 100


def _ride(extent):
    """How an average rider on a bike would go at those watts: serves as a rival."""
    d, t, v, w = [0.0], [0.0], 7.0, []
    cut = np.cumsum([a for a, _ in WATTS_PROFILE])
    while d[-1] < extent:
        p = WATTS_PROFILE[min(int(np.searchsorted(cut, d[-1], "right")), len(WATTS_PROFILE) - 1)][1]
        g = float(_elevation(d[-1] + 4) - _elevation(d[-1])) / 4
        v = max(1.5, v + (p * 0.97 / v - 0.2 * v * v - 78 * 9.81 * (0.005 + g)) / 78)
        w.append(p)
        d.append(d[-1] + v)
        t.append(t[-1] + 1)
    d, t = np.array(d[:-1]), np.array(t[:-1])
    return Ride("2026-01-01", t, d, np.c_[X0 + d, np.full(len(d), Y0)], None, np.array(w, float))


def create(destination: Path) -> Path:
    to_meters = lambda g: np.array([(q["lon"], q["lat"]) for q in g], float)
    extent = float(sum(a for a, _ in CLIMB_PROFILE))
    frame = Box(0, 0, 6500, 1500)
    street = {
        "type": "way",
        "id": 1,
        "nodes": [1, 2],
        "geometry": [{"lon": X0 - 150, "lat": Y0}, {"lon": X0 + extent + 150, "lat": Y0}],
        "tags": {"highway": "secondary"},
    }
    s = _ride(extent)
    t = adjust(s, [street], to_meters)
    x, y = np.arange(frame.width / 5 + 1) * 5.0, np.arange(frame.high / 5 + 1) * 5.0
    far = np.clip((np.abs(y - Y0) - 60) / 600, 0, 1)
    z = (_elevation(x - X0)[None] + (90 * far**1.5)[:, None] + 5 * far[:, None] * np.sin(x / 140)[None]).astype("float32")
    elevations = edge_elevations(z, 5.0, t)
    # The exact elevation, without the smoothing of real routes: here the slope has to be as written.
    high = _elevation(t.centerline[:, 0] - X0)
    for a in t.edges:
        elevations[a.id] = _elevation(a.points[:, 0] - X0)
    centerline3d = np.c_[t.centerline, high]
    z = terrain.clear_up(terrain.settle(z, 5.0, [(centerline3d[::2, :2], high[::2], 6.0)]), 5.0, [(centerline3d[:, :2], high, 6.0)])
    c = np.full((int(frame.high / package.COVER_STEP), int(frame.width / package.COVER_STEP)), terrain.MEADOW, "uint8")
    d = np.abs((np.arange(c.shape[0]) + 0.5) * package.COVER_STEP - Y0)
    c[d > 140] = terrain.SCRUB
    c[d > 240] = terrain.WOODLAND
    c[d < 9] = terrain.VERGE
    c[d < 3] = terrain.ROADWAY
    photo = np.empty((int(frame.high / 2), int(frame.width / 2), 3), "uint8")
    photo[:] = (92, 108, 58)
    layers = dict(
        z=z,
        cover_grid=c,
        photo=photo,
        shadow=np.full((int(frame.high / 5), int(frame.width / 5)), 255, "uint8"),
        far_photo=photo[::5, ::5],
        near=frame,
    )
    data, b = package.mount(
        ID,
        "Test circuit",
        s,
        t,
        elevations,
        centerline3d,
        _slope(t.centerline[:, 0] - X0),
        np.full(len(high), 6.0),
        None,
        [street],
        to_meters,
        frame,
        layers,
    )
    m, w = np.r_[0, np.cumsum([a for a, _ in CLIMB_PROFILE])], np.r_[0, np.cumsum([a for a, _ in WATTS_PROFILE])]
    p = container.read(b)
    r = json.loads(p["route.json"])
    finale = r["extent"]
    r["segments"] = [
        {"start": float(a), "until": float(min(h, finale) if h < w[-1] else finale), "watts": v}
        for a, h, (_, v) in zip(w, w[1:], WATTS_PROFILE)
    ]
    r["references"] = [
        {"m": float(a), "kind": "village", "name": f"{'Climb' if g > 0 else 'Descent'} at {abs(g)} %" if g else "Flat"}
        for a, (_, g) in zip(m, CLIMB_PROFILE)
        if a
    ]
    p["route.json"] = json.dumps(r, ensure_ascii=False).encode()
    p["real.f32"] = package.timings(s, t).tobytes()
    destination.mkdir(parents=True, exist_ok=True)
    f = destination / f"{ID}.route"
    f.write_bytes(container.write(p))
    return f
