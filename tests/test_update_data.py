from __future__ import annotations

import csv
import importlib.util
import io
import json
import sys
import types
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / "scripts" / "update_data.py"
spec = importlib.util.spec_from_file_location("update_data", SCRIPT)
module = importlib.util.module_from_spec(spec)
assert spec.loader
sys.modules[spec.name] = module
spec.loader.exec_module(module)


def make_crosstab() -> bytes:
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t", lineterminator="\n")
    writer.writerow([""] * 16 + ["Longitude"])
    writer.writerow([
        "Latitude", "Created", "Dykkarklubb", "FoundDate", "GrowthType", "LastUpdated",
        "LobsterTrapSizeType", "LobsterTrapType", "LocationName", "RopeConnectedToBuoy",
        "SeaBedConditionsType", "SeaBedLandscapeType", "ToolType", "Redskap  (group)",
        "ID", "", "5,300000000",
    ])
    base = [
        "59,150000000", "25.03.2026 21:16:23", "Karmøy Sportsdykker klubb",
        "08.03.2026 21:15:00", "Small", "25.03.2026 21:16:23", "Large", "Other", "",
        "False", "Rocky", "Slope", "LobsterTrap", "Teine", "gear-1",
    ]
    for measure, value in [("Depth", "17,00"), ("Latitude", "59,15"), ("Longitude", "5,30"), ("Rope", "1,00")]:
        writer.writerow(base + [measure, value])
    return output.getvalue().encode("utf-16")


def test_parse_tableau_crosstab_deduplicates_measure_rows():
    finds = module.parse_crosstab(make_crosstab())
    assert len(finds) == 1
    find = finds[0]
    assert find.id == "gear-1"
    assert find.gear_type == "Stor teine"
    assert find.depth_m == 17
    assert find.latitude == pytest.approx(59.15)
    assert find.longitude == pytest.approx(5.3)


def test_discover_tableau_view_from_modern_embed():
    page = '<tableau-viz src="https://tableau.fiskeridir.no/views/Fritidsfiske/Reiskapikart?:showVizHome=no"></tableau-viz>'
    views = module.discover_tableau_views(page)
    assert len(views) == 1
    assert views[0].startswith("https://tableau.fiskeridir.no/views/Fritidsfiske/Reiskapikart")


def test_scraper_opens_map_story_point(monkeypatch):
    record = {
        "ID-value": "gear-1",
        "Dykkarklubb-alias": "Karmøy Sportsdykker klubb",
        "FoundDate-value": "08.03.2026 21:15:00",
        "Latitude-value": "59,15",
        "Longitude-value": "5,30",
        "ToolType-value": "LobsterTrap",
        "LobsterTrapSizeType-value": "Large",
        "Redskap (group)-value": "Teine",
    }

    class Frame:
        columns = list(record)
        def __len__(self):
            return 1
        def to_dict(self, orient="records"):
            assert orient == "records"
            return [record]

    class Workbook:
        worksheets = []
        def getStoryPoints(self):
            return {"storyPoints": [[
                {"storyPointId": 1, "storyPointCaption": "Oversikt"},
                {"storyPointId": 2, "storyPointCaption": "Reiskap i kart"},
            ]]}
        def goToStoryPoint(self, storyPointId):
            assert storyPointId == 2
            sheet = types.SimpleNamespace(name="Kartpunkt", data=Frame())
            return types.SimpleNamespace(worksheets=[sheet])

    class FakeTS:
        def loads(self, _url, params=None):
            assert params == {":embed": "y", ":showVizHome": "no"}
            return None
        def getWorkbook(self):
            return Workbook()

    monkeypatch.setitem(sys.modules, "tableauscraper", types.SimpleNamespace(TableauScraper=FakeTS))
    finds, diagnostics = module.scrape_tableau("https://tableau.example/views/book/story")
    assert len(finds) == 1
    assert finds[0].gear_type == "Stor teine"
    assert "Reiskap i kart" in diagnostics["worksheet"]


def test_same_year_large_drop_is_rejected():
    find = module.parse_crosstab(make_crosstab())[0]
    with pytest.raises(module.ImportFailure, match="Eksisterende data beholdes"):
        module.dedupe_filter_validate([find], module.DEFAULT_CLUB, 2026, previous_count=213, previous_years={2026})


def test_year_rollover_may_start_small():
    find = module.parse_crosstab(make_crosstab())[0]
    find.found_date = "2027-01-02T12:00:00+01:00"
    result = module.dedupe_filter_validate([find], module.DEFAULT_CLUB, 2027, previous_count=213, previous_years={2026})
    assert len(result) == 1


def test_atomic_outputs_from_local_input(tmp_path: Path):
    source = tmp_path / "Kart Funnet.csv"
    source.write_bytes(make_crosstab())
    geo = tmp_path / "gear.geojson"
    status = tmp_path / "status.json"
    args = module.parser().parse_args([
        "--input", str(source), "--output", str(geo), "--status", str(status), "--year", "2026"
    ])
    assert module.run(args) == 0
    geojson = json.loads(geo.read_text(encoding="utf-8"))
    report = json.loads(status.read_text(encoding="utf-8"))
    assert len(geojson["features"]) == 1
    properties = geojson["features"][0]["properties"]
    assert properties["gearDetail"] == "Stor teine"
    assert properties["gearGroup"] == "Teine"
    assert properties["depthMeters"] == 17
    assert properties["seabedCondition"] == "Rocky"
    assert properties["ropeConnectedToBuoy"] is False
    assert report["sources"]["club_reports"]["status"] == "ok"
    assert report["sources"]["club_reports"]["count"] == 1
    assert report["current_year"] == 2026
    assert report["current_year_count"] == 1


def test_csv_candidates_keep_tableau_colon_parameter_literal():
    urls = module.csv_candidates(module.DEFAULT_TABLEAU_VIEW_URL, 2026, module.DEFAULT_CLUB)
    assert urls
    assert "?:showVizHome=no" in urls[0]
    assert "%3AshowVizHome" not in urls[0]


def test_public_source_url_removes_query_secrets():
    value = "https://tableau.example/views/book/sheet.csv?:showVizHome=no&ticket=secret"
    assert module.public_source_url(value) == "https://tableau.example/views/book/sheet.csv"


def test_zip_download_uses_largest_csv():
    archive = io.BytesIO()
    import zipfile
    with zipfile.ZipFile(archive, "w") as output:
        output.writestr("small.csv", b"a")
        output.writestr("map.csv", make_crosstab())
    assert module.parse_crosstab(module.unpack_download(archive.getvalue(), "tableau.zip"))[0].id == "gear-1"
