import numpy as np
import pytest

from generator.ride import NO_POWER, RideError, Ride, read, remove
from .helpers import REAL_RIDE, constant_ride, fit_bytes, gpx


@pytest.fixture
def open(tmp_path):
    def f(b, name="a.fit", **k):
        p = tmp_path / name
        p.write_bytes(b)
        return read(p, **k)

    return f


def test_trim_removes_both_ends(open):
    a, b = open(fit_bytes(constant_ride()), trim=0), open(fit_bytes(constant_ride()), trim=300)
    assert b.d[0] == 0 and b.t[0] == 0
    assert abs((a.extent - b.extent) - 600) < 20


def test_stop_adds_no_time_or_distance(open):
    f = constant_ride(3000)
    t0, d0 = f[-1][:2]
    f += [(t0 + 215 + i, d0 + 25 + i * 8, 8.0, 150) for i in range(375)]  # GPS drifted 25 m while stopped
    s = open(fit_bytes(f), trim=0)
    assert abs(s.t[-1] - 750) <= 4
    assert abs(s.extent - (d0 + 374 * 8)) < 10


def test_short_power_dropout_is_interpolated(open):
    f = [(t, d, v, 100 if t < 300 else 200) for t, d, v, _ in constant_ride()]
    f[299], f[300] = (*f[299][:3], None), (*f[300][:3], None)
    w = open(fit_bytes(f), trim=0).watts
    assert 100 < w[299] < w[300] < 200


def test_long_dropout_counts_as_zero_and_warns(open):
    f = [(t, d, v, None if 200 <= t < 230 else 150) for t, d, v, _ in constant_ride()]
    s = open(fit_bytes(f), trim=0)
    assert s.watts[215] == 0
    assert any("without power" in a for a in s.notices)


def test_too_short(open):
    with pytest.raises(RideError, match="too short"):
        open(fit_bytes(constant_ride(1500)))


@pytest.mark.parametrize("break_it", [lambda b: b[:-500], lambda b: b[:200] + bytes([b[200] ^ 1]) + b[201:], lambda b: b"nada"])
def test_damaged_fit(open, break_it):
    with pytest.raises(RideError, match="damaged"):
        open(break_it(fit_bytes(constant_ride())))


def test_gpx_without_times_or_altitude(open):
    s = open(gpx(), "a.gpx", trim=0)
    assert s.watts is None and s.alt is None and not s.has_times
    assert NO_POWER in s.notices
    assert abs(s.extent - 5000) < 10


def test_gpx_with_times_and_altitude(open):
    s = open(gpx(hours=True, height=True), "a.gpx", trim=0)
    assert s.has_times and s.alt is not None and s.date == "2026-01-01"
    assert 500 < s.t[-1] < 700


def test_other_file_type(open):
    with pytest.raises(RideError, match="FIT or GPX"):
        open(b"x", "a.txt")


def test_reads_ftp_heart_rate_and_weight(open):
    s = open(fit_bytes(constant_ride(), ftp=250, heart_rate=190, weight=72.5))
    assert (s.ftp, s.max_heart_rate, s.weight) == (250, 190, 72.5)


@pytest.mark.skipif(not REAL_RIDE.exists(), reason="without the real ride")
def test_reference_ride():
    s = read(REAL_RIDE)
    assert s.extent > 1000 and s.t[-1] > 60
    assert s.ftp and s.max_heart_rate and s.weight
    assert np.all(np.diff(s.d) >= 0) and np.all(np.diff(s.t) >= 0)


def test_backtrack_is_removed_without_leaving_a_gap():
    north = np.r_[np.arange(0, 1001, 5.0), np.arange(995, 799, -5.0), np.arange(805, 3001, 5.0)]  # to 1000, back to 800 and on again
    n = len(north)
    s = Ride(
        "",
        np.arange(n, dtype=float),
        np.arange(n) * 5.0,
        np.c_[np.zeros(n), np.degrees(north / 6371008.8)],
        None,
        np.arange(n, dtype=float),
    )
    r = remove(s, 950, 1350)
    assert r.extent == pytest.approx(3000, abs=1) and np.all(np.diff(r.d) > 0) and np.all(np.diff(r.t) > 0)
    assert np.all(np.diff(r.lonlat[:, 1]) >= 0)  # no longer goes backward
    assert len(r.watts) == len(r.d) == len(r.t) and r.watts[-1] == n - 1 and "Removed 400 m" in r.notices[-1]
    with pytest.raises(RideError, match="gap"):
        remove(s, 900, 2000)
    with pytest.raises(RideError, match="runs past"):
        remove(s, 900, 99999)


def test_cuts_are_remembered(tmp_path):
    from generator.create import cuts

    assert cuts("x", destination=tmp_path) == []
    cuts("x", [[1.0, 2.0]], tmp_path)
    assert cuts("x", destination=tmp_path) == [[1.0, 2.0]]


def test_a_gpx_with_entities_is_rejected(tmp_path):
    p = tmp_path / "a.gpx"
    p.write_text('<?xml version="1.0"?><!DOCTYPE g [<!ENTITY a "aaaa">]><gpx>&a;</gpx>')
    with pytest.raises(RideError, match="declarations"):
        read(p)
