import io
import json
from types import SimpleNamespace

import pytest
from PIL import Image

from generator import facades as F


def response(source_code=200, size=True):
    b = io.BytesIO()
    Image.effect_noise((800, 600), 60).convert("RGB").save(b, "JPEG")
    return SimpleNamespace(status_code=source_code, content=b.getvalue() if size else b"", raise_for_status=lambda: None)


@pytest.fixture(autouse=True)
def separately(tmp_path, monkeypatch):
    monkeypatch.setattr(F, "FOLDER", tmp_path / "photos")
    monkeypatch.setattr(F, "READINGS", tmp_path / "readings.json")
    monkeypatch.setattr(F, "PAUSE", 0)


def test_each_photo_is_requested_once_and_misses_are_remembered():
    requested = []
    ask = lambda r: requested.append(r) or response(size=r != "B")
    assert F.download(["A", "B", "A"], ask=ask) and F.download(["A", "B"], ask=ask)
    assert sorted(requested) == ["A", "B"] and Image.open(F.file_name("A")).size == (640, 480)


def test_requests_stop_when_the_service_refuses():
    requested = []
    assert not F.download([str(i) for i in range(50)], ask=lambda r: requested.append(r) or response(429))
    assert len(requested) <= F.CONCURRENCY


def test_reading():
    assert F.parse_line("12 r vo pi go") == (12, {"wall": "r", "color": "vo", "lowPart": "pi", "traits": "go"})
    assert F.parse_line("3 x") == (3, None)
    assert F.parse_line("4 l lr - -") == (4, {"wall": "l", "color": "lr"})
    assert F.parse_line("5 r bl") == (5, {"wall": "r", "color": "bl"})
    for bad_one in ("1 q bl", "1 r green", "1 r bl - y"):
        with pytest.raises(ValueError):
            F.parse_line(bad_one)


def test_readings_reach_every_volume():
    F.READINGS.write_text(json.dumps({F.file_name("A").stem: {"wall": "r", "color": "rj", "lowPart": "gr"}}))
    c = [{"ref": "A", "usage": "dwelling"}, {"ref": "A", "usage": "dwelling"}, {"ref": "A", "usage": "church"}, {"usage": "dwelling"}]
    assert F.apply_to(c) == 1
    assert c[0]["color"] == c[1]["color"] and len(c[0]["lowPart"]) == 6 and c[2]["wall"] == "r" and "wall" not in c[3]


def test_from_photo_to_contact_sheet_and_from_sheet_to_house(monkeypatch, tmp_path):
    monkeypatch.setattr(F, "SHEETS_DIR", tmp_path / "contact_sheets")
    F.download(["A", "B", "C"], ask=lambda r: response())
    refs = {"A": 30.0, "B": 5.0, "C": 10.0}
    assert F.contact_sheets(refs) == 1
    p = tmp_path / "contact_sheets" / "pending"
    (p / "00.txt").write_text("0 r bl\n1 x\n")
    with pytest.raises(ValueError):
        F.save_readings()
    assert not F.READINGS.exists()
    (p / "00.txt").write_text("0 r bl\n1 x\n2 l lr - z\n")
    assert F.save_readings() == 2
    c = [{"ref": r, "usage": "dwelling"} for r in "ABC"]
    assert F.apply_to(c) == 2 and [q.get("wall") for q in c] == ["l", "r", None]  # the nearest first
    assert F.contact_sheets(refs) == 0  # what is not visible does not come up again either


def test_no_sheets_are_built_while_another_routes_readings_are_unsaved(monkeypatch, tmp_path):
    monkeypatch.setattr(F, "SHEETS_DIR", tmp_path / "contact_sheets")
    F.download(["A", "B"], ask=lambda r: response())
    F.contact_sheets({"A": 1.0})
    t = tmp_path / "contact_sheets" / "pending" / "00.txt"
    t.write_text("0 r bl\n")
    with pytest.raises(F.ReadingError):
        F.contact_sheets({"B": 1.0})
    assert F.save_readings() == 1 and not t.exists()
    assert F.contact_sheets({"B": 1.0}) == 1
