from __future__ import annotations

import json
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_map_uses_year_colors_and_year_filters():
    app = (ROOT / "app.js").read_text(encoding="utf-8")
    page = (ROOT / "redskapsfunn.html").read_text(encoding="utf-8")

    assert "fillColor: yearColor(properties.year)" in app
    assert "availableYears()" in app
    assert "data-filter=\"${year}\"" in app
    assert 'id="year-filters"' in page
    assert "Filtrer på funnår" in page
    assert "Filtrer redskapstype" not in page


def test_latest_cards_focus_the_exact_marker_and_open_its_popup():
    app = (ROOT / "app.js").read_text(encoding="utf-8")
    page = (ROOT / "redskapsfunn.html").read_text(encoding="utf-8")

    assert 'data-feature-id="${escapeHtml(id)}"' in app
    assert "focusFeature(card.dataset.featureId)" in app
    assert "scrollIntoView" in app
    assert "state.map.flyTo(coordinates, 16" in app
    assert "state.markers.get(String(featureId))?.openPopup()" in app
    assert "Trykk på et funn for å åpne kartet" in page


def test_bodycount_supports_multiple_years_and_unique_ids():
    app = (ROOT / "app.js").read_text(encoding="utf-8")
    page = (ROOT / "redskapsfunn.html").read_text(encoding="utf-8")

    assert 'id="bodycount-count"' in page
    assert 'id="bodycount-years"' in page
    assert "Redskapsfunn" in page
    assert "Totalt antall redskaper funnet" in page
    assert "BODYCOUNT" not in page
    assert "selectedCountYears: new Set()" in app
    assert "state.selectedCountYears.has(Number(feature.properties.year))" in app
    assert ".map((feature) => feature.id || feature.properties?.id)" in app
    assert "new Set(years)" in app
    assert "updateBodycount();" in app


def test_published_data_contains_all_verified_years():
    geojson = json.loads((ROOT / "data" / "gear.geojson").read_text(encoding="utf-8"))
    status = json.loads((ROOT / "data" / "status.json").read_text(encoding="utf-8"))
    counts = Counter(feature["properties"]["year"] for feature in geojson["features"])

    assert counts == {2021: 10, 2022: 3, 2023: 1, 2024: 2, 2025: 101, 2026: 213}
    assert status["feature_count"] == 330
    assert status["current_year_count"] == 213
    assert status["year_counts"] == {
        "2021": 10,
        "2022": 3,
        "2023": 1,
        "2024": 2,
        "2025": 101,
        "2026": 213,
    }

def test_index_uses_a_new_script_url_to_bypass_stale_browser_cache():
    page = (ROOT / "redskapsfunn.html").read_text(encoding="utf-8")
    canonical = (ROOT / "app.js").read_text(encoding="utf-8")
    deployed = (ROOT / "app-redskapsfunn-v2.js").read_text(encoding="utf-8")

    assert 'src="app-redskapsfunn-v2.js?v=20261201-4"' in page
    assert 'src="app.js"' not in page
    assert deployed == canonical
