"""Packs the shop backgrounds in data/cache/assets/premises/ into a single two-column texture.

  uv run --no-project --with pillow python app/tools/fondos.py

The order is that of app/src/valley/backgrounds.json, which the app also reads.
"""

import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ORDER = json.loads((ROOT / "app/src/valley/backgrounds.json").read_text())["command"]
W, H = 768, 384
sheet = Image.new("RGB", (W * 2, H * ((len(ORDER) + 1) // 2)))
for i, n in enumerate(ORDER):
    im = Image.open(ROOT / "data/cache/assets/premises" / f"{n}.png").convert("RGB")
    sheet.paste(im.resize((W, H), Image.LANCZOS), (i % 2 * W, i // 2 * H))
out = ROOT / "app/public/tex/backgrounds.webp"
sheet.save(out, quality=80, method=6)
print(out.name, sheet.size, f"{out.stat().st_size / 1e6:.2f} MB")
