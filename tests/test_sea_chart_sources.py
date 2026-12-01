from __future__ import annotations

import json
import subprocess
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def test_depth_wms_uses_verified_layers_and_leaflet_projection():
    script = read("sjokart.js")
    assert "https://wms.geonorge.no/skwms1/wms.dybdedata2" in script
    assert "Dybdelag,Dybdekontur,Dybdepunkt" in script
    assert "L.tileLayer.wms" in script
    assert "version: '1.1.1'" in script
    assert "crs: L.CRS.EPSG3857" in script
    assert "format: 'image/png'" in script
    assert "transparent: true" in script


def test_image_tiles_do_not_force_cors_mode_on_iphone():
    script = read("sjokart.js")
    assert "crossOrigin: true" not in script
    assert "crossorigin:" not in script.lower()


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
        "apple-touch-icon.png": (180, 180),
        "kystblikk-icon-192.png": (192, 192),
        "kystblikk-icon-512.png": (512, 512),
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
