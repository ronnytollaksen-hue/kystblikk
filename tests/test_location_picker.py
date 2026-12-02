from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run_dashboard_expression(expression: str):
    script = f"""
      global.document = {{ addEventListener: () => {{}} }};
      const dashboard = require('./dashboard.js');
      console.log(JSON.stringify({expression}));
    """
    result = subprocess.run(["node", "-e", script], cwd=ROOT, check=True, capture_output=True, text=True)
    return json.loads(result.stdout)


def test_location_button_replaces_old_conditions_button():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    assert 'id="choose-location"' in page
    assert '>Velg lokasjon</button>' in page
    assert '>Se forholdene<' not in page


def test_location_dialog_contains_map_coordinates_name_and_save_choice():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    for required in [
        'id="location-dialog"',
        'id="location-map"',
        'id="location-coordinates"',
        'id="location-name"',
        'id="save-location"',
        'id="use-selected-location"',
    ]:
        assert required in page
    assert "Lagre i Mine steder" in page


def test_location_picker_uses_same_detailed_sea_map_as_other_maps():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert 'src="map-layers.js?v=' in page
    assert "KystblikkMapLayers.createDetailedSeaLayers()" in script
    assert "locationMap.on('click'" in script
    assert "layers.depth.addTo(locationMap)" in script
    assert "layers.seamarks.addTo(locationMap)" in script


def test_selected_point_is_used_for_all_forecasts_without_changing_time():
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert "loadConditions(place, selectedForecastTime)" in script
    assert "weatherUrl(place, selectedForecastTime)" in script
    assert "marineUrl(place, selectedForecastTime)" in script
    assert "tideUrl(place, 'all', selectedForecastTime, 'cd')" in script
    assert "tideUrl(place, 'all', selectedForecastTime, 'nn2000')" in script


def test_selected_site_can_be_saved_with_existing_mine_steder_storage_key():
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    places_script = (ROOT / "mine-steder.js").read_text(encoding="utf-8")
    assert "const PLACES_KEY = 'kystblikk-places-v1';" in script
    assert "const PLACES_KEY = 'kystblikk-places-v1';" in places_script
    assert "localStorage.setItem(PLACES_KEY" in script
    assert "Lagret fra dykkeplanlegging" in script


def test_coordinate_validation_and_display_are_stable():
    assert run_dashboard_expression("dashboard.validCoordinates(59.28354, 5.30671)") is True
    assert run_dashboard_expression("dashboard.validCoordinates(91, 5.30671)") is False
    assert run_dashboard_expression("dashboard.coordinatesLabel(59.28354, 5.30671)") == "59.28354, 5.30671"
    place = run_dashboard_expression("dashboard.locationFromPoint(59.2, 5.4, 'Teststed')")
    assert place == {"name": "Teststed", "lat": 59.2, "lon": 5.4}


def test_kopervik_remains_map_start_and_reset_location():
    map_layers = (ROOT / "map-layers.js").read_text(encoding="utf-8")
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert "const DEFAULT_CENTER = Object.freeze([59.28354, 5.30671]);" in map_layers
    assert "setPendingLocation(DEFAULT_PLACE.lat, DEFAULT_PLACE.lon" in script
