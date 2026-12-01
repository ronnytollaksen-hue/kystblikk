"""Tests for the current scripts/update_data.py command-line interface.

All writes go to pytest's temporary directory.  The published map files under
``data/`` are therefore never modified by the test suite.
"""
from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "update_data.py"
FIXTURE = Path(__file__).parent / "fixtures" / "kart_funnet.csv"
YEAR = 2026
CLUB = "Karmøy Sportsdykker klubb"


def load_update_module():
    spec = importlib.util.spec_from_file_location("kystblikk_update_data", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def update():
    return load_update_module()


def import_fixture(update, tmp_path: Path, *, existing_status=None):
    output = tmp_path / "gear.geojson"
    status = tmp_path / "status.json"
    if existing_status is not None:
        status.write_text(json.dumps(existing_status), encoding="utf-8")

    args = update.parser().parse_args(
        [
            "--input",
            str(FIXTURE),
            "--output",
            str(output),
            "--status",
            str(status),
            "--year",
            str(YEAR),
            "--club",
            CLUB,
        ]
    )
    assert update.run(args) == 0
    return (
        output,
        status,
        json.loads(output.read_text(encoding="utf-8")),
        json.loads(status.read_text(encoding="utf-8")),
    )


def test_parser_accepts_current_paths(update, tmp_path):
    output = tmp_path / "map.geojson"
    status = tmp_path / "status.json"
    args = update.parser().parse_args(
        [
            "--input",
            str(FIXTURE),
            "--output",
            str(output),
            "--status",
            str(status),
            "--year",
            str(YEAR),
        ]
    )

    assert Path(args.input) == FIXTURE
    assert Path(args.output) == output
    assert Path(args.status) == status
    assert args.year == YEAR


def test_cli_runs_with_input_output_and_status(tmp_path):
    output = tmp_path / "gear.geojson"
    status = tmp_path / "status.json"
    result = subprocess.run(
        [
            sys.executable,
            str(SCRIPT),
            "--input",
            str(FIXTURE),
            "--output",
            str(output),
            "--status",
            str(status),
            "--year",
            str(YEAR),
            "--club",
            CLUB,
        ],
        cwd=ROOT,
        text=True,
        capture_output=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    summary = json.loads(result.stdout.strip().splitlines()[-1])
    assert summary["status"] == "ok"
    assert summary["count"] == 213
    assert output.is_file()
    assert status.is_file()


def test_verified_fixture_keeps_213_unique_findings(update, tmp_path):
    _output, _status, geojson, status_doc = import_fixture(update, tmp_path)
    features = geojson["features"]
    categories = Counter(feature["properties"]["gear_type"] for feature in features)

    assert geojson["type"] == "FeatureCollection"
    assert geojson["year"] == YEAR
    assert len(features) == 213
    assert len({feature["properties"]["id"] for feature in features}) == 213
    assert categories == {
        "Stor teine": 84,
        "Liten teine": 73,
        "Ruse": 31,
        "Garn": 22,
        "Annet": 3,
    }
    assert status_doc["feature_count"] == 213
    assert status_doc["sources"]["club_reports"]["status"] == "ok"
    assert status_doc["sources"]["club_reports"]["count"] == 213


def test_all_features_remain_usable_map_points(update, tmp_path):
    _output, _status, geojson, _status_doc = import_fixture(update, tmp_path)

    for feature in geojson["features"]:
        properties = feature["properties"]
        longitude, latitude = feature["geometry"]["coordinates"]
        assert feature["type"] == "Feature"
        assert feature["geometry"]["type"] == "Point"
        assert 3.0 <= longitude <= 32.0
        assert 55.0 <= latitude <= 72.5
        assert properties["id"]
        assert properties["club"] == CLUB
        assert properties["year"] == YEAR
        assert properties["found_date"]
        assert properties["gear_type"]
        assert properties["gearDetail"] == properties["gear_type"]
        assert "gearGroup" in properties
        assert "depthMeters" in properties
        assert "seabedCondition" in properties


def test_status_update_preserves_other_sources(update, tmp_path):
    existing = {
        "sources": {
            "fiskeridirektoratet": {
                "status": "ok",
                "count": 2115,
                "marker": "must survive",
            }
        }
    }
    _output, _status, _geojson, status_doc = import_fixture(
        update, tmp_path, existing_status=existing
    )

    assert status_doc["sources"]["fiskeridirektoratet"] == existing["sources"][
        "fiskeridirektoratet"
    ]
    assert status_doc["sources"]["club_reports"]["count"] == 213
    assert status_doc["current_year"] == YEAR
    assert status_doc["current_year_count"] == 213
    assert status_doc["gear_detail_counts_current_year"] == {
        "Stor teine": 84,
        "Liten teine": 73,
        "Ruse": 31,
        "Garn": 22,
        "Annet": 3,
    }


def test_incomplete_same_year_import_keeps_published_files(update, tmp_path, monkeypatch):
    output = tmp_path / "gear.geojson"
    status = tmp_path / "status.json"
    input_file = tmp_path / "incomplete.csv"
    input_file.write_text("placeholder", encoding="utf-8")

    published = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [5.2, 59.3]},
                "properties": {"id": f"published-{index}", "year": YEAR},
            }
            for index in range(213)
        ],
    }
    published_status = {"feature_count": 213, "sentinel": "keep me"}
    output.write_text(json.dumps(published), encoding="utf-8")
    status.write_text(json.dumps(published_status), encoding="utf-8")
    output_before = output.read_bytes()
    status_before = status.read_bytes()

    one_find = update.Find(
        id="only-one",
        club=CLUB,
        found_date=f"{YEAR}-11-30T12:00:00+00:00",
        latitude=59.3,
        longitude=5.2,
        gear_type="Stor teine",
    )
    monkeypatch.delenv("KYSTBLIKK_ALLOW_SHRINK", raising=False)
    monkeypatch.setattr(update, "parse_crosstab", lambda _content: [one_find])
    args = update.parser().parse_args(
        [
            "--input",
            str(input_file),
            "--output",
            str(output),
            "--status",
            str(status),
            "--year",
            str(YEAR),
            "--club",
            CLUB,
        ]
    )

    with pytest.raises(update.ImportFailure, match="Eksisterende data beholdes"):
        update.run(args)

    assert output.read_bytes() == output_before
    assert status.read_bytes() == status_before


def test_same_year_refresh_cannot_drop_even_one_published_finding(update, monkeypatch):
    monkeypatch.delenv("KYSTBLIKK_ALLOW_SHRINK", raising=False)
    verified = update.parse_crosstab(FIXTURE.read_bytes())

    with pytest.raises(update.ImportFailure, match="212 funn mot 213 publiserte"):
        update.dedupe_filter_validate(
            verified[:-1],
            CLUB,
            YEAR,
            previous_count=213,
            previous_years={YEAR},
        )
