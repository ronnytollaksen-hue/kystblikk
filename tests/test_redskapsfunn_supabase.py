from __future__ import annotations

import hashlib
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_redskapsfunn_uses_supabase_instead_of_manual_files():
    app = (ROOT / "app.js").read_text(encoding="utf-8")
    page = (ROOT / "redskapsfunn.html").read_text(encoding="utf-8")
    config = (ROOT / "gear-config.js").read_text(encoding="utf-8")

    assert "window.KYSTBLIKK_GEAR_CONFIG" in config
    assert "bbpogcxacxchpxeqywga.supabase.co" in config
    assert "functionName: 'redskapsfunn'" in config
    assert "fetchGearData(window.KYSTBLIKK_GEAR_CONFIG)" in app
    assert "data/status.json" not in app
    assert "data/gear.geojson" not in app
    assert "Oppdater data" not in page
    assert 'href="oppdater.html"' not in page
    assert 'src="gear-config.js?v=20261202-1"' in page


def test_year_counts_come_from_the_count_table_response():
    app = (ROOT / "app.js").read_text(encoding="utf-8")

    assert "state.yearCounts = new Map(data.year_counts" in app
    assert "state.yearCounts.get(Number(year))" in app
    assert "...state.yearCounts.keys()" in app


def test_edge_function_reads_only_the_requested_tables():
    edge = (ROOT / "supabase" / "functions" / "redskapsfunn" / "index.ts").read_text(encoding="utf-8")

    assert 'readAll(client, "fiskeridir_gear_finds")' in edge
    assert 'readAll(client, "fiskeridir_club_gear_counts")' in edge
    assert 'readAll(client, "ryddeaksjoner")' not in edge
    assert 'verify_jwt = false' in (ROOT / "supabase" / "config.toml").read_text(encoding="utf-8")


def test_deployed_and_canonical_redskapsfunn_scripts_are_identical():
    canonical = (ROOT / "app.js").read_bytes()
    deployed = (ROOT / "app-redskapsfunn-v2.js").read_bytes()

    assert hashlib.sha256(canonical).digest() == hashlib.sha256(deployed).digest()
