from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def test_shellfish_snapshot_has_all_current_stations_and_no_fake_dates():
    data = json.loads(read("data/shellfish-status.json"))
    assert data["source"]["name"] == "Mattilsynets blåskjellvarsel"
    assert data["source"]["access_test"]["automatic_access_confirmed"] is False
    assert data["source"]["checked_at"].startswith("2026-12-01")
    assert len(data["locations"]) == 27
    assert {item["region"] for item in data["locations"]} == {
        "Østlandet", "Sørlandet", "Vestlandet", "Trøndelag", "Nord-Norge"
    }
    assert all(item["status"] == "not_measured" for item in data["locations"])
    assert all(item["sample_date"] is None for item in data["locations"])
    assert all(item["valid_until"] is None for item in data["locations"])
    assert any(item["station"] == "Talgje" for item in data["locations"])
    assert any(item["station"] == "Rogøysund" for item in data["locations"])


def test_status_logic_marks_missing_and_old_samples_clearly():
    node = r"""
      const m = require('./skjellsanking.js');
      const now = new Date('2026-12-01T10:09:58Z');
      const values = [
        m.resolveStatus({status:'not_measured', sample_date:null, valid_until:null}, now),
        m.resolveStatus({status:'safe', sample_date:'2026-10-01', valid_until:'2026-10-10'}, now),
        m.resolveStatus({status:'safe', sample_date:'2026-11-30', valid_until:'2026-12-10'}, now)
      ];
      console.log(JSON.stringify(values));
    """
    result = subprocess.run(["node", "-e", node], cwd=ROOT, check=True, capture_output=True, text=True)
    statuses = json.loads(result.stdout)
    assert statuses[0]["label"] == "Ikke målt"
    assert statuses[1]["label"] == "Utløpt"
    assert statuses[2]["label"] == "Kan spises"


def test_page_explains_satellite_chlorophyll_without_a_local_visibility_feature():
    shellfish = read("skjellsanking.html")
    start = read("index.html")
    assert "Klorofyll er ikke sikt i meter" in shellfish
    assert "indirekte indikator" in shellfish
    assert "Lokal sikt" not in shellfish
    assert "Satellittklorofyll" in shellfish
    assert "Kystblikk viser derfor ikke et automatisk klorofyllkart" in shellfish
    assert "visibility-card" not in start
    assert "algestatus.hi.no" in shellfish


def test_no_unverified_chlorophyll_layer_is_added_to_working_maps():
    map_code = read("map-layers.js") + read("sjokart.js") + read("app-redskapsfunn-v2.js")
    assert "chlorophyll" not in map_code.lower()
    assert "klorofyll" not in map_code.lower()


def test_shellfish_page_exposes_official_links_filters_and_status_columns():
    page = read("skjellsanking.html")
    script = read("skjellsanking.js")
    for value in ["Målested", "Status", "Prøvedato", "region-filter", "station-search"]:
        assert value in page
    assert "data/shellfish-status.json" in script
    assert "Ikke målt" in script
    assert "Utløpt" in script
    assert "sourceLink" in script
