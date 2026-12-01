from __future__ import annotations

import json
import subprocess
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def test_depth_wms_uses_verified_layers_and_leaflet_projection():
    script = read("map-layers.js")
    assert "https://wms.geonorge.no/skwms1/wms.dybdedata2" in script
    assert "Dybdelag,Dybdekontur,Dybdepunkt" in script
    assert "L.tileLayer.wms" in script
    assert "version: '1.1.1'" in script
    assert "crs: L.CRS.EPSG3857" in script
    assert "format: 'image/png'" in script
    assert "transparent: true" in script
    assert "uppercase: true" in script


def test_image_tiles_do_not_force_cors_mode_on_iphone():
    script = read("map-layers.js") + read("sjokart.js") + read("app-redskapsfunn-v2.js")
    assert "crossOrigin: true" not in script
    assert "crossorigin:" not in script.lower()


def test_shared_detailed_layers_are_used_by_both_maps():
    sea_chart = read("sjokart.js")
    finds = read("app-redskapsfunn-v2.js")
    sea_page = read("sjokart.html")
    finds_page = read("redskapsfunn.html")
    for script in (sea_chart, finds):
        assert "KystblikkMapLayers.createDetailedSeaLayers()" in script
        assert "KystblikkMapLayers.mapOptions(" in script
    for page in (sea_page, finds_page):
        assert 'map-layers.js?v=20261201-8' in page
        assert 'id="map-layer-panel"' in page
        assert 'value="satellite"' in page
        assert 'id="toggle-depth"' in page
        assert 'id="toggle-seamarks"' in page
    assert 'id="toggle-gear"' in finds_page
    assert "state.mapLayers.depthOverlay.addTo(state.map)" in finds
    assert "L.control.layers(" not in finds


def test_satellite_base_and_non_filled_depth_overlay_are_available():
    shared = read("map-layers.js")
    sea_chart = read("sjokart.js")
    page = read("sjokart.html")

    assert "World_Imagery/MapServer/tile/{z}/{y}/{x}" in shared
    assert "maxZoom: 22" in shared
    assert "AERIAL_ATTRIBUTION" in shared
    assert "const DEPTH_OVERLAY_LAYERS = 'Dybdekontur,Dybdepunkt'" in shared
    assert "createTransparentDepthOverlay" in shared
    assert "sharedLayers.depthOverlay" in sea_chart
    assert "sharedLayers.depth, 'depth'" not in sea_chart
    assert 'value="satellite"' in page
    assert "dypt eller uklart" in page


def test_layer_controls_are_visible_outside_both_maps_and_depth_opacity_is_adjustable():
    pages_and_scripts = [
        (read("sjokart.html"), read("sjokart.js"), "toggle-places"),
        (read("redskapsfunn.html"), read("app-redskapsfunn-v2.js"), "toggle-gear"),
    ]
    styles = read("styles.css")

    for page, script, content_toggle in pages_and_scripts:
        for element_id in ["map-layer-panel", "toggle-depth", "toggle-seamarks", content_toggle, "depth-opacity"]:
            assert f'id="{element_id}"' in page
        assert "L.control.layers(" not in script
        assert ".setOpacity(Number(opacity.value) / 100)" in script or "depthLayer.setOpacity(value)" in script
    assert ".map-layer-panel" in styles
    assert "#sea-map, .gear-chart-layout #map" in styles
    assert "height: clamp(650px, 72vh, 820px)" in styles


def test_aerial_service_rights_and_alternatives_are_documented():
    note = read("KARTTJENESTE-OG-BRUKSRETTIGHETER.md")
    assert "Esri World Imagery" in note
    assert "Gule Sider" in note
    assert "Norge i bilder" in note
    assert "kildehenvisning" in note


def test_both_maps_start_at_kopervik_without_disabling_navigation():
    shared = read("map-layers.js")
    sea_chart = read("sjokart.js")
    finds = read("app-redskapsfunn-v2.js")

    assert "const DEFAULT_CENTER = Object.freeze([59.28354, 5.30671])" in shared
    assert "const DEFAULT_ZOOM = 12" in shared
    assert "DEFAULT_CENTER," in shared
    assert "DEFAULT_ZOOM," in shared

    assert "selectedLocation || KystblikkMapLayers.DEFAULT_CENTER" in sea_chart
    assert "selectedLocation ? 14 : KystblikkMapLayers.DEFAULT_ZOOM" in sea_chart
    assert "map.flyTo(latlng, 14)" in sea_chart

    assert ".setView(KystblikkMapLayers.DEFAULT_CENTER, KystblikkMapLayers.DEFAULT_ZOOM)" in finds
    assert "drawMap({ fit: false })" in finds
    assert "state.map.flyTo(coordinates, 16" in finds
    assert "setFilter(button.dataset.filter, { fit: true })" in finds


def test_missing_or_invalid_query_coordinates_do_not_override_kopervik():
    node = r"""
      global.document = {addEventListener: () => {}, querySelector: () => null};
      const {queryLocation} = require('./sjokart.js');
      const result = {
        missing: queryLocation(''),
        empty: queryLocation('?lat=&lon='),
        partial: queryLocation('?lat=59.28354'),
        invalid: queryLocation('?lat=91&lon=5.30671'),
        kopervik: queryLocation('?lat=59.28354&lon=5.30671')
      };
      console.log(JSON.stringify(result));
    """
    result = subprocess.run(["node", "-e", node], cwd=ROOT, check=True, capture_output=True, text=True)
    parsed = json.loads(result.stdout)
    assert parsed == {
        "missing": None,
        "empty": None,
        "partial": None,
        "invalid": None,
        "kopervik": [59.28354, 5.30671],
    }


def test_mouse_wheel_zoom_is_cursor_centered_and_touch_zoom_remains_enabled():
    shared = read("map-layers.js")
    assert "scrollWheelZoom: true" in shared
    assert "scrollWheelZoom: 'center'" not in shared
    assert "touchZoom: true" in shared
    assert "wheelDebounceTime" in shared
    assert "wheelPxPerZoomLevel" in shared


def test_redskapsfunn_keeps_stable_marker_layer_for_filters_and_latest_find_zoom():
    script = read("app-redskapsfunn-v2.js")
    assert "state.layer.clearLayers()" in script
    assert "state.layer = L.layerGroup().addTo(state.map)" in script
    assert "setFilter(String(feature.properties.year), { fit: false })" in script
    assert "state.map.flyTo(coordinates, 16" in script
    assert "state.markers.get(String(featureId))?.openPopup()" in script


def test_map_is_only_marked_ready_after_real_tiles_load():
    script = read("sjokart.js")
    page = read("sjokart.html")
    assert "tileload" in script
    assert "tileerror" in script
    assert "updateSourceStatus(true)" in script
    assert "Kart og sjømerker lastet" not in script
    assert 'id="map-source-status"' in page
    assert ">Kart klart<" not in page


def test_selected_place_uses_a_local_vector_marker_not_a_remote_icon():
    script = read("sjokart.js")
    selected_block = script.split("if (selectedLocation)", 1)[1].split("requestAnimationFrame", 1)[0]
    assert "L.circleMarker" in selected_block
    assert "L.marker(" not in selected_block


def test_status_logic_reports_partial_and_failed_sources_honestly():
    node = r"""
      const chart = {textContent: ''};
      const badgeText = {textContent: ''};
      const classes = new Set();
      const badge = {
        classList: { add: x => classes.add(x), remove: (...xs) => xs.forEach(x => classes.delete(x)) },
        querySelector: () => badgeText
      };
      global.document = {
        addEventListener: () => {},
        querySelector: selector => selector === '#chart-status' ? chart : selector === '#map-source-status' ? badge : null
      };
      const m = require('./sjokart.js');
      Object.assign(m.sourceState.base, {loaded: true, finished: true});
      Object.assign(m.sourceState.depth, {loaded: false, finished: true});
      Object.assign(m.sourceState.seamarks, {loaded: false, finished: true});
      m.updateSourceStatus(true);
      console.log(JSON.stringify({status: chart.textContent, badge: badgeText.textContent, classes: [...classes]}));
    """
    result = subprocess.run(["node", "-e", node], cwd=ROOT, check=True, capture_output=True, text=True)
    status = json.loads(result.stdout)
    assert "Grunnkart lastet" in status["status"]
    assert "dybdedata kunne ikke lastes" in status["status"]
    assert status["badge"] == "Dybdedata mangler"
    assert "error" in status["classes"]


def test_approved_image_assets_are_present_with_expected_sizes():
    expected = {
        "kystblikk-icon-diver-wave-180.png": (180, 180),
        "kystblikk-icon-diver-wave-192.png": (192, 192),
        "kystblikk-icon-diver-wave-512.png": (512, 512),
    }
    for name, size in expected.items():
        with Image.open(ROOT / name) as image:
            assert image.size == size
            assert image.format == "PNG"
    with Image.open(ROOT / "kystblikk-hero-underwater.jpg") as hero:
        assert hero.width >= 1400
        assert hero.height >= 900
        assert hero.format == "JPEG"


def test_photorealistic_hero_replaces_the_old_inline_diver_drawing():
    page = read("index.html")
    styles = read("styles.css")
    assert "kystblikk-hero-underwater.jpg" in styles
    assert '<div class="diver-art compact-art"' not in page
    assert '<svg viewBox="0 0 520 360"' not in page
