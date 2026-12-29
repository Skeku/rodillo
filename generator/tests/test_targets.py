import numpy as np
import pytest

from generator.targets import split
from generator.ride import Ride, read
from .helpers import REAL_RIDE


def ride(watts, v=8.0):
    n = len(watts)
    return Ride("", np.arange(n, dtype=float), np.arange(n) * v, np.zeros((n, 2)), None, np.asarray(watts, float))


def test_two_halves_give_two_segments():
    t = split(ride([120] * 625 + [200] * 625))
    assert [x.watts for x in t] == [120, 200]
    assert abs(t[0].until - 5000) <= 200


def test_constant_ride_is_one_segment():
    assert len(split(ride([150] * 1200))) == 1


def test_minimum_gaps_and_rounding():
    w = 150 + 80 * np.sin(np.arange(4000) / 60)
    s = ride(w)
    t = split(s)
    assert len(t) > 3 and t[0].start == 0 and t[-1].until == s.extent
    assert all(a.until == b.start for a, b in zip(t, t[1:]))
    assert all(x.until - x.start >= 1000 for x in t) and all(x.watts % 5 == 0 for x in t)


@pytest.mark.skipif(not REAL_RIDE.exists(), reason="without the real ride")
def test_reference_ride():
    t = split(read(REAL_RIDE))
    assert len(t) > 3
    assert max(x.watts for x in t) <= 400
    assert min(x.watts for x in t) >= 0
