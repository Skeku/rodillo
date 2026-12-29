"""ERG targets taken from the watts of the ride itself."""

from dataclasses import dataclass

import numpy as np

from .ride import Ride


@dataclass
class Segment:
    start: float
    until: float
    watts: int


def split(s: Ride, cell: float = 200, minimum: float = 1000, penalty: float = 100_000) -> list[Segment]:
    """Partition that minimizes internal variation (W² x s) plus a penalty per segment."""
    n = max(1, int(np.ceil(s.extent / cell)))
    k = np.minimum((s.d // cell).astype(int), n - 1)
    dt = np.r_[1.0, np.diff(s.t)]
    seg = np.bincount(k, dt, n)
    average = np.bincount(k, s.watts * dt, n) / np.maximum(seg, 1e-9)
    S, E, Q = (np.r_[0, np.cumsum(a)] for a in (seg, average * seg, average**2 * seg))
    short = min(n, int(np.ceil(minimum / cell)))
    cost, total_count = np.full(n + 1, np.inf), np.zeros(n + 1, int)
    cost[0] = 0
    for j in range(short, n + 1):
        i = np.arange(0, j - short + 1)
        c = cost[i] + Q[j] - Q[i] - (E[j] - E[i]) ** 2 / np.maximum(S[j] - S[i], 1e-9) + penalty
        total_count[j] = i[np.argmin(c)]
        cost[j] = c.min()
    cuts = [n]
    while cuts[-1]:
        cuts.append(int(total_count[cuts[-1]]))
    cuts.reverse()
    # The last cell is usually incomplete: if the final segment falls short of the minimum, it joins the previous one.
    if len(cuts) > 2 and s.extent - cuts[-2] * cell < minimum:
        del cuts[-2]
    w = lambda a, b: int(5 * round((E[b] - E[a]) / max(S[b] - S[a], 1e-9) / 5))
    return [Segment(a * cell, min(b * cell, s.extent), w(a, b)) for a, b in zip(cuts, cuts[1:])]
