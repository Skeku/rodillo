""".route format: magic, index and pieces in a row. Each scenery chunk is in turn a container."""

import gzip
import json
import struct
import zlib

BRAND = b"ROUTE\n"


def write(parts: dict[str, bytes]) -> bytes:
    index_file, start = {}, 0
    for n, b in parts.items():
        index_file[n] = [start, len(b), zlib.crc32(b)]
        start += len(b)
    i = json.dumps(index_file, separators=(",", ":")).encode()
    return BRAND + struct.pack("<I", len(i)) + i + b"".join(parts.values())


def read(b: bytes) -> dict[str, bytes]:
    if b[:6] != BRAND:
        raise ValueError("This is not a route")
    n = struct.unpack_from("<I", b, 6)[0]
    base, out = 10 + n, {}
    for k, (start, extent, crc) in json.loads(b[10:base]).items():
        p = b[base + start : base + start + extent]
        if len(p) != extent:
            raise ValueError("The route is incomplete")
        if zlib.crc32(p) != crc:
            raise ValueError(f"The route is damaged: {k}")
        out[k] = p
    return out


def compress_parts(parts: dict[str, bytes]) -> bytes:
    return gzip.compress(write(parts), 6, mtime=0)
