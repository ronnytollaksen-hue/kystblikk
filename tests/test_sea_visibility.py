from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run_visibility_expression(expression: str):
    script = f"""
      global.document = {{ addEventListener: () => {{}} }};
      const visibility = require('./sikt.js');
      console.log(JSON.stringify({expression}));
    """
    result = subprocess.run(["node", "-e", script], cwd=ROOT, check=True, capture_output=True, text=True)
    return json.loads(result.stdout)


def test_visibility_page_separates_satellite_indicators_and_local_reports():
    page = (ROOT / "sikt.html").read_text(encoding="utf-8")
    assert "Satellittbaserte siktindikatorer" in page
    assert "LOKALE DYKKERRAPPORTER" in page
    assert "Overflatevann – ikke dykkersikt i meter" in page
    assert "observert horisontal sikt" in page.lower()
    assert "Havforskningsinstituttet" in page
    assert "Algeovervåking holdes som egen kilde" in page


def test_all_requested_copernicus_variables_and_product_ids_are_configured():
    script = (ROOT / "sikt.js").read_text(encoding="utf-8")
    assert "OCEANCOLOUR_ATL_BGC_L3_NRT_009_111" in script
    assert "10.48670/moi-00284" in script
    for variable in ["ZSD", "CHL", "SPM"]:
        assert f"variable: '{variable}'" in script
    assert "cmems_obs-oc_atl_bgc-transp_nrt_l3-multi-1km_P1D_202311" in script
    assert "cmems_obs-oc_atl_bgc-plankton_nrt_l3-multi-1km_P1D_202611" in script


def test_karmoy_is_inside_verified_catalogue_extent_and_tile_math_is_stable():
    assert run_visibility_expression("visibility.withinAtlanticCoverage(59.28354, 5.30671)") is True
    assert run_visibility_expression("visibility.withinAtlanticCoverage(70, 5.30671)") is False
    tile = run_visibility_expression("visibility.tileCoordinates(59.28354, 5.30671, 8)")
    assert tile == {"z": 8, "x": 131, "y": 75, "i": 198, "j": 89}


def test_layers_are_not_activated_before_access_and_pixel_coverage_test():
    page = (ROOT / "sikt.html").read_text(encoding="utf-8")
    script = (ROOT / "sikt.js").read_text(encoding="utf-8")
    assert page.count("data-indicator=") == 3
    assert page.count("data-indicator=\"zsd\" disabled") == 1
    assert "inspectTileCoverage" in script
    assert "pixels[index] > 12" in script
    assert "if (!result?.ok || !map || !global.L) return false" in script
    assert "button.disabled = false" in script
    assert "if (available.length) activateIndicator(available[0])" in script


def test_wmts_urls_are_public_browser_tiles_without_credentials():
    url = run_visibility_expression("visibility.wmtsTileUrl(visibility.INDICATORS.zsd.candidates[0], {z:8,x:131,y:75}, visibility.INDICATORS.zsd.style)")
    assert url.startswith("https://wmts.marine.copernicus.eu/teroWmts?")
    assert "REQUEST=GetTile" in url
    assert "TILEMATRIXSET=EPSG:3857" in url
    assert "LAYER=OCEANCOLOUR_ATL_BGC_L3_NRT_009_111/" in url
    assert "username" not in url.lower() and "password" not in url.lower() and "token" not in url.lower()


def test_source_ledger_records_build_limit_and_runtime_activation_rule():
    data = json.loads((ROOT / "data" / "sikt-sources.json").read_text(encoding="utf-8"))
    assert data["copernicus"]["karmoy_in_catalogue_extent"] is True
    assert data["copernicus"]["variables"] == ["CHL", "SPM", "ZSD", "KD490"]
    assert "browser" in data["copernicus"]["activation_rule"].lower()
    assert "network policy" in data["copernicus"]["build_environment_result"].lower()
    assert "separate source" in data["havforskningsinstituttet"]["integration"].lower()


def test_local_reports_are_positioned_and_kept_in_existing_dashboard_flow():
    dashboard = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    visibility = (ROOT / "sikt.js").read_text(encoding="utf-8")
    assert "kystblikk-water-visibility-v1" in dashboard and "kystblikk-water-visibility-v1" in visibility
    assert "kystblikk-visibility-reports-v2" in dashboard and "kystblikk-visibility-reports-v2" in visibility
    assert "distanceKm(place, report) <= 2" in dashboard
    distance = run_visibility_expression("visibility.distanceKm({lat:59.28354,lon:5.30671},{lat:59.28354,lon:5.30671})")
    assert distance == 0
