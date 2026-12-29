"""Facade photo of each parcel along the route (Catastro). Only color and material are read from it: the photo does not leave the Mac.

It is requested house by house, so the list of requests reveals where the route goes. The owner accepted this. They go in
random order and slowly, and each one is requested only once.
"""

import hashlib
import io
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests

from . import sources

URL = "https://ovc.catastro.meh.es/OVCServWeb/OVCWcfLibres/OVCFotoFachada.svc/RecuperarFotoFachadaGet"
FOLDER = sources.ROOT / "data" / "cache" / "facades"
NEAR, SIDE, CONCURRENCY, PAUSE = 60.0, 640, 3, 0.25


def file_name(ref):
    return FOLDER / f"{hashlib.sha1(ref.encode()).hexdigest()[:16]}.jpg"


def _save(ref, b):
    from PIL import Image, ImageFile

    ImageFile.LOAD_TRUNCATED_IMAGES = True  # the service sometimes truncates the last bytes
    im = Image.open(io.BytesIO(b)).convert("RGB")
    im.thumbnail((SIDE, SIDE))
    f = file_name(ref)
    portion = f.with_suffix(".part")
    im.save(portion, "JPEG", quality=85)
    portion.rename(f)


def download(refs, progress=lambda n, total_count: None, ask=None):
    """Downloads the missing ones. An empty response means there is no photo, and that is remembered too. If the service refuses, stop."""
    FOLDER.mkdir(parents=True, exist_ok=True)
    remaining_count = [r for r in sorted(set(refs)) if not file_name(r).exists() and not file_name(r).with_suffix(".nada").exists()]
    random.shuffle(remaining_count)
    ask = ask or (lambda r: requests.get(URL, params={"ReferenciaCatastral": r}, timeout=30))
    stop, finished_ones, failures, mutex = threading.Event(), [0], [0], threading.Lock()

    def single(ref):
        if stop.is_set():
            return
        try:
            x = ask(ref)
            if x.status_code in (403, 429, 503):
                stop.set()
                return
            x.raise_for_status()
            if len(x.content) < 1000:
                file_name(ref).with_suffix(".nada").touch()
            else:
                _save(ref, x.content)
            failures[0] = 0
        except (requests.RequestException, OSError):
            with mutex:
                failures[0] += 1
                if failures[0] > 15:
                    stop.set()
        with mutex:
            finished_ones[0] += 1
            progress(finished_ones[0], len(remaining_count))
        time.sleep(PAUSE)

    with ThreadPoolExecutor(CONCURRENCY) as g:
        list(g.map(single, remaining_count))
    return not stop.is_set()


# ---------- reading ----------
# Each photo is viewed on a contact sheet and noted on one line: `nº material color lowPart traits`. The color is picked from this chart and not
# measured on the photo: in shade, a white measures bluish gray. Linear values, as in the shader.
READINGS = sources.ROOT / "data" / "facades.json"
MATERIALS = {"r": "plaster", "l": "brick", "p": "stone", "c": "sheet_metal", "x": "not visible"}
PALETTE = {
    "bl": (0.76, 0.75, 0.71),
    "cr": (0.72, 0.65, 0.50),
    "be": (0.55, 0.45, 0.32),
    "gc": (0.55, 0.55, 0.53),
    "gr": (0.34, 0.34, 0.33),
    "go": (0.13, 0.135, 0.145),
    "am": (0.74, 0.52, 0.14),
    "oc": (0.55, 0.33, 0.10),
    "na": (0.66, 0.24, 0.06),
    "sa": (0.68, 0.36, 0.24),
    "ro": (0.66, 0.38, 0.40),
    "rj": (0.42, 0.07, 0.05),
    "gt": (0.24, 0.045, 0.05),
    "ma": (0.22, 0.13, 0.08),
    "vc": (0.42, 0.55, 0.34),
    "vo": (0.07, 0.20, 0.10),
    "az": (0.40, 0.54, 0.68),
    "ao": (0.08, 0.16, 0.42),
    "mo": (0.40, 0.26, 0.42),
    "lr": (0.36, 0.13, 0.08),
    "ln": (0.50, 0.21, 0.10),
    "lt": (0.50, 0.33, 0.19),
    "lm": (0.22, 0.12, 0.085),
    "pi": (0.40, 0.34, 0.25),
    "pr": (0.42, 0.28, 0.22),
}
BRICK_CODES = ("lr", "ln", "lt", "lm", "pi", "pr")
FEATURES = {
    "g": "glazed gallery",
    "b": "balconies",
    "k": "wooden corridor balcony",
    "t": "shop on the ground floor",
    "v": "old or peeling",
    "o": "dark window frames",
    "w": "white window frames",
    "z": "light bands between floors",
}


def parse_line(line):
    """`12 r vo pi go` → (12, {...}). Raises ValueError if something is not in the chart: better to stop than to paint it wrong."""
    n, mat, *leftover_part = line.split()
    if mat not in MATERIALS:
        raise ReadingError(f"Unknown material: {line}")
    if mat == "x":
        return int(n), None
    color, low_part, *remaining_fields = [*leftover_part, "-"][:3] if len(leftover_part) < 3 else leftover_part
    remaining_fields = "".join(remaining_fields).replace("-", "")
    if color not in PALETTE or (low_part != "-" and low_part not in PALETTE) or set(remaining_fields) - set(FEATURES):
        raise ReadingError(f"Not in the palette: {line}")
    return int(n), {
        "wall": mat,
        "color": color,
        **({"lowPart": low_part} if low_part not in ("-", color) else {}),
        **({"traits": remaining_fields} if remaining_fields else {}),
    }


def _hex_color(source_code, seed):
    r = random.Random(seed)
    k = r.uniform(0.93, 1.07)  # two white houses are not the same white
    rgb = PALETTE[source_code]
    light = 0.3 * rgb[0] + 0.6 * rgb[1] + 0.1 * rgb[2]
    fade = 0.0 if source_code in BRICK_CODES else 0.2  # weathering eats the color, and in the sun it looks more vivid than it is
    return "".join(f"{round(255 * min(1.0, max(0.0, (v + (light - v) * fade) * k * r.uniform(0.98, 1.02))) ** (1 / 2.2)):02x}" for v in rgb)


def apply_to(houses):
    """Puts on each house what was read from its photo. Returns how many parcels have it."""
    import json

    if not READINGS.exists():
        return 0
    readings, with_it = json.loads(READINGS.read_text()), set()
    for c in houses:
        q = readings.get(file_name(c["ref"]).stem) if c.get("ref") else None
        if not q:
            continue
        c.update(wall=q["wall"], color=_hex_color(q["color"], c["ref"]))
        if "lowPart" in q:
            c["lowPart"] = _hex_color(q["lowPart"], c["ref"] + "b")
        if "traits" in q:
            c["traits"] = q["traits"]
        with_it.add(c["ref"])
    return len(with_it)


# ---------- commands ----------
SHEETS_DIR, PER_SHEET = sources.ROOT / "data" / "facade-sheets", 70


def near_route(file, trim):
    """{reference: meters to the route} of the parcels less than CERCA away, without the `trim` meters at each end."""
    from scipy.spatial import cKDTree
    from . import cadastre
    from .create import NEAR_MARGIN, ridden_track

    s = ridden_track(file, trim)[1]
    bounds = sources.rectangle_area(s.lonlat, NEAR_MARGIN)
    centerline, out = cKDTree(sources.to_utm([tuple(q) for q in s.lonlat])), {}
    for c in cadastre.buildings(bounds):
        d = float(centerline.query(c["footprint"])[0].min())
        if d < NEAR:
            out[c["ref"]] = min(d, out.get(c["ref"], NEAR))
    return out


class ReadingError(ValueError):
    pass


def ensure_clear():
    """Building new sheets with unrecorded readings would assign them to other houses: better to stop, and before downloading anything."""
    if any((SHEETS_DIR / "pending").glob("*.txt")):
        raise ReadingError(f"There are unsaved readings in {SHEETS_DIR / 'pending'}: run save-facades or remove them")


def contact_sheets(refs):
    """Numbered sheets with the photos not yet read, nearest first. Returns how many sheets."""
    import json
    from PIL import Image, ImageDraw, ImageFont

    readings = json.loads(READINGS.read_text()) if READINGS.exists() else {}
    remaining_count = [file_name(r) for r in sorted(refs, key=refs.get) if file_name(r).exists() and file_name(r).stem not in readings]
    out = SHEETS_DIR / "pending"
    out.mkdir(parents=True, exist_ok=True)
    ensure_clear()
    for f in out.glob("*.jpg"):
        f.unlink()
    (out / "order.json").write_text(json.dumps([f.stem for f in remaining_count]))
    for h in range(0, len(remaining_count), PER_SHEET):
        l = remaining_count[h : h + PER_SHEET]
        im = Image.new("RGB", (1960, 150 * -(-len(l) // 10)))
        d, font = ImageDraw.Draw(im), ImageFont.load_default(17)
        for i, f in enumerate(l):
            x, y = i % 10 * 196, i // 10 * 150
            im.paste(Image.open(f).convert("RGB").resize((193, 147)), (x, y))
            d.rectangle((x, y, x + 26, y + 21), fill=(0, 0, 0))
            d.text((x + 3, y), str(i), font=font, fill=(255, 255, 0))
        im.save(out / f"{h // PER_SHEET:02d}.jpg", quality=88)
    return -(-len(remaining_count) // PER_SHEET)


def save_readings():
    """Adds to what has been read the `NN.txt` files of `gradients`, one per sheet. If a line is wrong or missing, nothing is recorded."""
    import json

    out = SHEETS_DIR / "pending"
    command, is_new = json.loads((out / "order.json").read_text()), {}
    for f in sorted(out.glob("[0-9]*.txt")):
        base = int(f.stem) * PER_SHEET
        rows = [parse_line(l) for l in f.read_text().splitlines() if l.strip()]
        if [n for n, _ in rows] != list(range(min(PER_SHEET, len(command) - base))):
            raise ReadingError(f"{f.name}: wrong number of lines")
        is_new |= {command[base + n]: v for n, v in rows}  # the ones not visible are also noted: they do not come up again
    readings = json.loads(READINGS.read_text()) if READINGS.exists() else {}
    READINGS.write_text(json.dumps({**readings, **is_new}, separators=(",", ":")))
    for f in out.glob("[0-9]*.txt"):
        f.rename(f.with_suffix(".saved"))
    return sum(v is not None for v in is_new.values())
