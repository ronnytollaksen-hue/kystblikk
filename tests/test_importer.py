import importlib.util
import json
import sys
from pathlib import Path

import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("importer", ROOT / "scripts" / "fiskeridir_import.py")
importer = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = importer
spec.loader.exec_module(importer)

FIXTURE = ROOT / "fixtures" / "funne_reiskap_full.csv"
BASELINE = ROOT / "config" / "verified_baseline.json"


def test_full_file_fields_filter_dedup_and_baseline():
    frame = importer.read_full_data(FIXTURE)
    findings, duplicates = importer.extract_ksdk_findings(frame)
    summary = importer.summarize(frame, findings, duplicates, 2026)
    importer.validate_baseline(summary, importer.load_baseline(BASELINE), strict=True)
    assert summary.full_file_rows == 333
    assert summary.ksdk_unique_history == 330
    assert summary.ksdk_historical_items == 330
    assert summary.ksdk_current_year_items == 12
    assert duplicates == 1
    assert summary.category_counts == {
        "small_pots": 110, "large_pots": 153, "lines": 0,
        "nets": 26, "fyke_nets": 38, "other": 3,
    }


def test_missing_required_field_is_refused():
    frame = importer.read_full_data(FIXTURE).drop(columns=["Unik ID"])
    with pytest.raises(importer.ImportSafetyError, match="source_id"):
        importer.extract_ksdk_findings(frame)


def test_conflicting_duplicate_id_is_refused():
    frame = importer.read_full_data(FIXTURE)
    duplicate = frame[frame["Dykkarklubb"] == "Karmøy Sportsdykker klubb"].iloc[0].copy()
    duplicate["Redskapstype"] = "Garn"
    frame = pd.concat([frame, duplicate.to_frame().T], ignore_index=True)
    with pytest.raises(importer.ImportSafetyError, match="conflicting data"):
        importer.extract_ksdk_findings(frame)


def test_previous_ids_must_not_disappear():
    frame = importer.read_full_data(FIXTURE)
    findings, _ = importer.extract_ksdk_findings(frame)
    previous = [{"source_id": "KSDK-old-not-in-file"}]
    with pytest.raises(importer.ImportSafetyError, match="previously imported"):
        importer.validate_previous(findings, previous)


def test_payload_has_all_history_and_separate_current_year_count(tmp_path):
    frame = importer.read_full_data(FIXTURE)
    findings, duplicates = importer.extract_ksdk_findings(frame)
    summary = importer.summarize(frame, findings, duplicates, 2026)
    payload = importer.build_payload(findings, summary, importer.date(2026, 12, 1))
    assert len(payload["findings"]) == 330
    assert payload["summary"]["ksdk_current_year_items"] == 12
    assert all(item["quantity"] == 1 for item in payload["findings"])
    assert all("source_id" in item and "found_date" in item for item in payload["findings"])
