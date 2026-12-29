"""Made-up ride files, so as not to depend on real ones."""

import struct
from pathlib import Path

from generator.ride import fit_crc

REAL_RIDE = Path(__file__).resolve().parents[2] / "data" / "rides" / "sample-ride.fit"
LAT0, LON0 = 42.0, -4.0


def fit_bytes(rows, ftp=None, heart_rate=None, weight=None):
    """filas: (time, meters, m/s, watts or None). Moves north."""
    b = b""
    if heart_rate or weight:
        b += (
            struct.pack("<BBBHB", 0x41, 0, 0, 3, 2)
            + bytes([4, 2, 0x84, 11, 1, 2])
            + struct.pack("<BHB", 1, int((weight or 0) * 10), heart_rate or 0xFF)
        )
    if ftp:
        b += struct.pack("<BBBHB", 0x42, 0, 0, 7, 1) + bytes([3, 2, 0x84]) + struct.pack("<BH", 2, ftp)
    b += struct.pack("<BBBHB", 0x40, 0, 0, 20, 7) + bytes(
        [253, 4, 0x86, 0, 4, 0x85, 1, 4, 0x85, 5, 4, 0x86, 6, 2, 0x84, 7, 2, 0x84, 2, 2, 0x84]
    )
    for t, d, v, w in rows:
        lat = LAT0 + d / 111195
        b += struct.pack(
            "<BIiiIHHH",
            0,
            1_100_000_000 + int(t),
            int(lat * 2**31 / 180),
            int(LON0 * 2**31 / 180),
            int(d * 100),
            int(v * 1000),
            0xFFFF if w is None else int(w),
            int((250 + 500) * 5),
        )
    head_bytes = struct.pack("<BBHI4s", 14, 0x20, 2100, len(b), b".FIT")
    head_bytes += struct.pack("<H", fit_crc(head_bytes))
    everything = head_bytes + b
    return everything + struct.pack("<H", fit_crc(everything))


def constant_ride(meters=6000, v=8.0, w=150):
    return [(i, i * v, v, w) for i in range(int(meters / v) + 1)]


def gpx(meters=5000, hours=False, height=False):
    p = ""
    for i in range(0, meters + 1, 20):
        inside = (f"<ele>{200 + i / 100}</ele>" if height else "") + (
            f"<time>2026-01-01T09:{i // 480:02d}:{(i // 8) % 60:02d}Z</time>" if hours else ""
        )
        p += f'<trkpt lat="{LAT0 + i / 111195}" lon="{LON0}">{inside}</trkpt>'
    return f'<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>{p}</trkseg></trk></gpx>'.encode()
