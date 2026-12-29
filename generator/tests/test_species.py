import zipfile

import numpy as np
import pytest
import shapefile
from pyproj import CRS

from generator import species as E
from generator.sources import Box, NoData


def _fetch_map(folder, compressed=True):
    folder.mkdir()
    w = shapefile.Writer(str(folder / "mfe"), shapeType=shapefile.POLYGON)
    for c in ("n_sp1", "O1", "n_sp2", "O2", "n_sp3", "O3") if compressed else ("SP1", "O1", "SP2", "O2", "SP3", "O3"):
        w.field(c, "N", 6)
    # a chestnut wood with birch and a clearing inside; next to it, a eucalyptus stand; and a meadow with no species
    w.poly([[(0, 0), (0, 500), (500, 500), (500, 0), (0, 0)], [(200, 200), (300, 200), (300, 300), (200, 300), (200, 200)]])
    w.record(72, 70, 273, 30, 0, 0)
    w.poly([[(500, 0), (500, 500), (1000, 500), (1000, 0), (500, 0)]])
    w.record(61, 100, 0, 0, 0, 0)
    w.poly([[(0, 500), (0, 1000), (1000, 1000), (1000, 500), (0, 500)]])
    w.record(0, 0, 0, 0, 0, 0)
    w.close()
    (folder / "mfe.prj").write_text(CRS.from_epsg(25830).to_wkt("WKT1_ESRI"))
    if compressed:
        with zipfile.ZipFile(folder / "map.zip", "w") as z:
            for f in folder.glob("mfe.*"):
                z.write(f, f"inside/{f.name}")
                f.unlink()
    return folder


@pytest.mark.parametrize("compressed", [True, False])
def test_each_hillside_gets_its_species(tmp_path, compressed):
    grid_cells, mixes = E.forests(Box(0, 0, 1000, 1000), _fetch_map(tmp_path / "m", compressed))
    total_count = lambda x, y: mixes[grid_cells[y // 10, x // 10] - 1] if grid_cells[y // 10, x // 10] else None
    assert grid_cells.shape == (100, 100)
    assert total_count(50, 50) == ((E.CHESTNUT, 7), (E.BIRCH, 3))
    assert total_count(700, 100) == ((E.EUCALYPTUS, 10),)
    assert total_count(250, 250) is None and total_count(500, 800) is None  # the clearing and the meadow


def test_missing_map_is_reported(tmp_path):
    with pytest.raises(NoData, match="Forest Map"):
        E.forests(Box(0, 0, 1000, 1000), tmp_path)
    with pytest.raises(NoData, match="Forest Map"):  # the one from another autonomous community does not count
        E.forests(Box(50000, 50000, 51000, 51000), _fetch_map(tmp_path / "m"))


def test_mix_merges_same_shaped_trees_and_invents_nothing():
    assert E.mix([41, 43, 71], [30, 30, 40]) == ((E.OAK, 6), (E.BEECH, 4))
    assert E.mix([255, 0, None], [100, 0, None]) == ((E.RIPARIAN, 10),)
    assert E.mix([0, 0, 0], [0, 0, 0]) == ()


def test_chunk_carries_only_its_own_mixes():
    b, items = E.chunk(np.array([[0, 3], [3, 1]], "uint16"), [((0, 10),), ((1, 10),), ((2, 6), (3, 4))])
    assert list(b) == [0, 2, 2, 1] and items == [[[0, 10]], [[2, 6], [3, 4]]]
    assert E.summary(np.array([[0, 3], [3, 1]]), [((0, 10),), ((1, 10),), ((2, 6), (3, 4))])[2] == pytest.approx(0.4)
