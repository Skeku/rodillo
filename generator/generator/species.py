"""Which trees grow in each place, according to the Spanish Forest Map (MFE25, MITECO).

The Ministry asks you to tick a box before downloading, so the file is downloaded by hand, one per autonomous community, and left in `data/cache/mfe/`.
Nothing about the route is sent out: it is read entirely on the Mac.
"""

from pathlib import Path

import numpy as np

from .sources import CACHE, Box, NoData

FOLDER = CACHE / "mfe"
PAGE_URL = "https://www.miteco.gob.es/es/cartografia-y-sig/ide/descargas/biodiversidad/mfe.html"
STEP = 10
# The order is that of `SPECIES` in app/src/world/build.ts.
CHESTNUT, OAK, BIRCH, BEECH, RIPARIAN, PINE, EUCALYPTUS, HAZEL, GORSE, PLANE_TREE, LAUREL = range(11)
# Species codes from the MFE25 data dictionary. Anything missing (ash, willow, poplar, maple, lime, black locust...) takes the habit of `RIPARIAN`.
CODES = {
    CHESTNUT: (72,),
    OAK: (40, 41, 42, 43, 44, 47, 48, 243, 244, 344),
    BIRCH: (73, 273, 373),
    BEECH: (71,),
    PINE: (18, 19, *range(21, 29), 30, 31, 32, 33, 34, 35, 36, 229, 230, 235, 335, 435),
    EUCALYPTUS: (*range(60, 65), 264, 364, 464),
    HAZEL: (12, 74, 78, 90, 95, 278, 378, 395, 478, 578, 595, 678, 778),
    PLANE_TREE: (79, 279),
    LAUREL: (45, 46, 65, 89, 94, 245, 282, 294, 495),
}
BY_CODE = {c: e for e, cs in CODES.items() for c in cs}


def mix(codes, occupancy) -> tuple:
    """App species with their weight in tens, from most to least. Empty if there are no trees."""
    weights: dict[int, float] = {}
    for c, o in zip(codes, occupancy):
        c, o = int(c or 0), float(o or 0)
        if c > 0 and o > 0:
            e = BY_CODE.get(c, RIPARIAN)
            weights[e] = weights.get(e, 0) + o
    total = sum(weights.values())
    out = [(e, max(1, round(10 * p / total))) for e, p in weights.items()] if total else []
    return tuple(sorted(out, key=lambda v: (-v[1], v[0])))


def _map_layers(folder):
    """The `.shp` files available, loose or inside a zip."""
    import zipfile

    for f in sorted(Path(folder).glob("*")):
        if f.suffix.lower() == ".shp":
            yield str(f)
        elif f.suffix.lower() == ".zip":
            with zipfile.ZipFile(f) as z:
                yield from (f"{f}/{n}" for n in z.namelist() if n.lower().endswith(".shp"))


def _open_layer(route):
    import shapefile

    if ".zip/" not in route:
        base = Path(route)
        prj = base.with_suffix(".prj")
        return shapefile.Reader(route, encoding="latin-1"), prj.read_text() if prj.exists() else ""
    import io
    import zipfile

    f, n = route.split(".zip/", 1)
    with zipfile.ZipFile(f + ".zip") as z:
        by_lowercase = {q.lower(): q for q in z.namelist()}
        get_member = lambda ext: by_lowercase.get(n[:-4].lower() + ext)
        portions = {k: io.BytesIO(z.read(get_member("." + k))) for k in ("shp", "shx", "dbf") if get_member("." + k)}
        prj = z.read(get_member(".prj")).decode("latin-1") if get_member(".prj") else ""
    return shapefile.Reader(**portions, encoding="latin-1"), prj


def forests(bounds: Box, folder: Path = FOLDER) -> tuple[np.ndarray, list[tuple]]:
    """10 m cells, row 0 to the south: 0 where there is no forest and, where there is, 1 plus its position in the list of mixes."""
    import shapely
    from pyproj import CRS, Transformer

    out = np.zeros((round(bounds.high / STEP), round(bounds.width / STEP)), "uint16")
    items: dict[tuple, int] = {}
    covered = False
    for route in _map_layers(folder):
        reader, prj = _open_layer(route)
        crs = CRS.from_wkt(prj) if prj else CRS.from_epsg(25830)
        outbound = (
            None if crs.to_epsg() == 25830 or "UTM_Zone_30N" in prj.replace(" ", "_") else Transformer.from_crs(crs, 25830, always_xy=True)
        )
        fields = {c[0].upper().removeprefix("N_"): c[0] for c in reader.fields}  # the dictionary says SP1; the file has n_sp1
        if not {"SP1", "O1"} <= set(fields):
            continue
        pane = (bounds.x0, bounds.y0, bounds.x1, bounds.y1)
        if outbound:
            pane = Transformer.from_crs(25830, crs, always_xy=True).transform_bounds(*pane)
        a, b = reader.bbox, pane
        if a[2] < b[0] or a[0] > b[2] or a[3] < b[1] or a[1] > b[3]:
            continue
        covered = True
        wanted_fields = [fields[c] for c in ("SP1", "O1", "SP2", "O2", "SP3", "O3") if c in fields]
        for t in reader.iterShapeRecords(fields=wanted_fields, bbox=pane):
            r = {k.upper().removeprefix("N_"): v for k, v in t.record.as_dict().items()}
            m = mix([r.get(f"SP{i}") for i in (1, 2, 3)], [r.get(f"O{i}") for i in (1, 2, 3)])
            if not m or not t.shape.points:
                continue
            g = shapely.make_valid(shapely.geometry.shape(t.shape.__geo_interface__))
            if outbound:
                g = shapely.transform(g, lambda p: np.stack(outbound.transform(*p.T), 1))
            x0, y0, x1, y1 = g.bounds
            k0, k1 = max(0, int((x0 - bounds.x0) // STEP)), min(out.shape[1], int((x1 - bounds.x0) // STEP) + 1)
            f0, f1 = max(0, int((y0 - bounds.y0) // STEP)), min(out.shape[0], int((y1 - bounds.y0) // STEP) + 1)
            if k0 >= k1 or f0 >= f1:
                continue
            x, y = np.meshgrid(bounds.x0 + (np.arange(k0, k1) + 0.5) * STEP, bounds.y0 + (np.arange(f0, f1) + 0.5) * STEP)
            shapely.prepare(g)
            out[f0:f1, k0:k1][shapely.contains_xy(g, x, y)] = items.setdefault(m, len(items) + 1)
    if not covered:
        raise NoData(
            f"The Forest Map for this area is missing. Download the Shapefile for its region from {PAGE_URL} and put it in data/cache/mfe"
        )
    return out, list(items)


def chunk(grid_cells: np.ndarray, mixes: list[tuple]) -> tuple[bytes, list]:
    """The same for one chunk, with its own list: hardly any exceeds a dozen mixes."""
    used_codes = [int(v) for v in np.unique(grid_cells) if v][:255]
    change_now = np.zeros(len(mixes) + 1, "uint8")
    change_now[used_codes] = np.arange(1, len(used_codes) + 1)
    return change_now[grid_cells].tobytes(), [[list(p) for p in mixes[v - 1]] for v in used_codes]


def summary(grid_cells: np.ndarray, mixes: list[tuple]) -> dict[int, float]:
    """Share of each species in the area's forest, from 0 to 1."""
    n = np.bincount(grid_cells.ravel(), minlength=len(mixes) + 1)[1:]
    out: dict[int, float] = {}
    for m, k in zip(mixes, n):
        for e, p in m:
            out[e] = out.get(e, 0) + k * p / sum(q for _, q in m)
    total = sum(out.values()) or 1
    return {e: v / total for e, v in sorted(out.items(), key=lambda q: -q[1])}
