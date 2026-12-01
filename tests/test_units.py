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
    result = subprocess.run(
        ["node", "-e", script],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def test_wind_is_always_converted_to_metres_per_second():
    assert run_dashboard_expression("dashboard.windMs(18, 'km/h')") == 5
    assert run_dashboard_expression("dashboard.windMs(7.5, 'm/s')") == 7.5
    assert run_dashboard_expression("dashboard.windMs(7.5, 'unknown')") is None


def test_weather_request_explicitly_asks_for_metres_per_second():
    url = run_dashboard_expression("dashboard.weatherUrl({lat: 59.267, lon: 5.306})")
    assert "wind_speed_unit=ms" in url


def test_ocean_current_is_converted_to_knots_only_for_known_units():
    assert run_dashboard_expression("dashboard.currentKnots(1.852, 'km/h')") == 1
    assert round(run_dashboard_expression("dashboard.currentKnots(1, 'm/s')"), 6) == 1.943844
    assert run_dashboard_expression("dashboard.currentKnots(1, 'unknown')") is None


def test_overview_labels_mean_wind_gust_current_strength_and_direction():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert "Middelvind" in page
    assert "Vindkast" in page
    assert 'id="gust-value"' in page
    assert "Strømstyrke" in page
    assert "Strømretning" in page
    assert 'id="current-direction"' in page
    assert "Modellert strømprognose" in script
    assert "km/t" not in script
