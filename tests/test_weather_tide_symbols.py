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


def test_weather_symbols_cover_main_forecast_families():
    assert run_dashboard_expression("dashboard.weatherKind(0)") == "sun"
    assert run_dashboard_expression("dashboard.weatherKind(2)") == "partly"
    assert run_dashboard_expression("dashboard.weatherKind(3)") == "cloud"
    assert run_dashboard_expression("dashboard.weatherKind(63)") == "rain"
    assert run_dashboard_expression("dashboard.weatherKind(73)") == "snow"


def test_wind_and_current_have_four_visual_strength_levels():
    assert run_dashboard_expression("dashboard.windStrength(2)") == 1
    assert run_dashboard_expression("dashboard.windStrength(6)") == 2
    assert run_dashboard_expression("dashboard.windStrength(10)") == 3
    assert run_dashboard_expression("dashboard.windStrength(16)") == 4
    assert run_dashboard_expression("dashboard.currentStrength(0.2)") == 1
    assert run_dashboard_expression("dashboard.currentStrength(0.8)") == 2
    assert run_dashboard_expression("dashboard.currentStrength(1.5)") == 3
    assert run_dashboard_expression("dashboard.currentStrength(2.5)") == 4


def test_kartverket_tide_request_uses_mean_sea_level_and_position():
    url = run_dashboard_expression("dashboard.tideUrl({lat: 59.28354, lon: 5.30671}, 'all', new Date('2026-12-01T12:00:00Z'))")
    assert url.startswith("https://vannstand.kartverket.no/tideapi.php?")
    assert "tide_request=locationdata" in url
    assert "lat=59.28354" in url and "lon=5.30671" in url
    assert "datatype=all" in url
    assert "refcode=msl" in url


def test_tide_labels_keep_reference_levels_separate():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert "Avvik fra astronomisk tide" in page
    assert "ikke høyde over sjøkartnull og ikke vanlig flo/fjære" in page
    assert "Neste flo" in page and "Neste fjære" in page
    assert "Verifisert kilde" in page
    assert "middelvann (MSL)" in script
    assert "værbidrag" in script.lower()


def test_deviation_copy_is_explicit_about_astronomical_tide():
    high = run_dashboard_expression("dashboard.deviationText(12)")
    low = run_dashboard_expression("dashboard.deviationText(-8)")
    assert high["value"] == "12 cm høyere"
    assert low["value"] == "8 cm lavere"
    assert "astronomisk tide" in high["detail"]
