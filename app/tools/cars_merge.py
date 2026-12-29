"""Packs what `cars.py` produces into `app/public/cars/`: a binary with the meshes, its index and the textures.

    uv run --with numpy --with pillow python app/tools/coches_juntar.py <folder with the .npz files>

Vertex, 16 bytes: x, y, z in mm (int16), class (int16), normal (int8 x 3 and padding) and uv (uint16 x 2). three.js axes: the nose faces -Z.
"""

import json, sys
from pathlib import Path
import numpy as np
from PIL import Image

ORDER = ["supermini", "three_door", "small", "hatchback", "sedan", "suv", "wagon", "minivan", "van"]
total_count, a = Path(sys.argv[1]), Path(__file__).parents[1] / "public/cars"
a.mkdir(parents=True, exist_ok=True)
bin_, models, far = bytearray(), [], Image.new("RGBA", (768, 768))
for n, name in enumerate(ORDER):
    d, levels = np.load(total_count / f"{name}.npz"), []
    for k in range(3):
        v, i = d[f"v{k}"].copy(), d[f"i{k}"]
        if k == 2:
            v[:, 6] = (v[:, 6] + n % 3) / 3
            v[:, 7] = (v[:, 7] + 2 - n // 3) / 3
        p = np.zeros(len(v), [("p", "<i2", 3), ("c", "<i2"), ("n", "i1", 4), ("u", "<u2", 2)])
        p["p"] = np.round(v[:, [0, 2, 1]] * [1000, 1000, -1000])
        p["c"] = v[:, 8]
        p["n"][:, :3] = np.round(v[:, [3, 5, 4]] * [127, 127, -127])
        p["u"] = np.round(v[:, 6:8].clip(0, 1) * 65535)
        assert len(v) < 65536
        levels.append({"start": len(bin_), "points": len(v), "indices": len(i)})
        bin_ += p.tobytes() + i.astype("<u2").tobytes()
        bin_ += b"\0" * (-len(bin_) % 4)
    v = d["v0"]
    models.append(
        {
            "name": name,
            "extent": round(float(np.ptp(v[:, 1])), 2),
            "width": round(float(np.ptp(v[np.abs(v[:, 2] - 0.4) < 0.15, 0])), 2),
            "levels": levels,
        }
    )
    Image.fromarray(np.load(total_count / f"{name}.tex.npy")).save(a / f"{name}.webp", quality=84, alpha_quality=80, exact=True, method=6)
    far.paste(Image.fromarray(np.load(total_count / f"{name}.far.npy")), (n % 3 * 256, n // 3 * 256))
far.save(a / "far.webp", quality=84, alpha_quality=80, exact=True, method=6)
(a / "cars.bin").write_bytes(bin_)
(a / "cars.json").write_text(json.dumps(models))
print(json.dumps(models, indent=0)[:0] + f"{len(models)} models, {sum(f.stat().st_size for f in a.iterdir()) / 1e6:.2f} MB")
