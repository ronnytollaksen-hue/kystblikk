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


def test_date_and_time_button_and_dialog_are_on_the_start_page():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    assert 'id="choose-time"' in page
    assert "Velg dato og tid" in page
    assert 'id="forecast-dialog"' in page
    assert 'id="forecast-time"' in page
    assert 'type="datetime-local"' in page
    assert 'id="forecast-time-label"' in page


def test_next_saturday_is_within_the_requested_forecast_window():
    days = run_dashboard_expression(
        "dashboard.forecastDaysFor(new Date('2026-12-05T14:00:00Z'), new Date('2026-12-01T14:00:00Z'))"
    )
    assert days == 6


def test_weather_and_marine_requests_use_hourly_forecasts_not_current_values():
    weather = run_dashboard_expression(
        "dashboard.weatherUrl({lat:59.28354,lon:5.30671}, new Date(Date.now()+4*86400000))"
    )
    marine = run_dashboard_expression(
        "dashboard.marineUrl({lat:59.28354,lon:5.30671}, new Date(Date.now()+4*86400000))"
    )
    assert "hourly=" in weather and "temperature_2m" in weather and "wind_gusts_10m" in weather
    assert "current=" not in weather
    assert "hourly=" in marine and "wave_height" in marine and "ocean_current_velocity" in marine
    assert "swell_wave_height" in marine and "wind_wave_height" in marine and "wave_peak_period" in marine
    assert "cell_selection=sea" in marine
    assert "current=" not in marine


def test_hourly_selector_never_falls_back_to_a_different_time():
    data = "{hourly:{time:['2026-12-05T12:00:00Z','2026-12-05T13:00:00Z'],temperature_2m:[7,8]}}"
    exact = run_dashboard_expression(
        f"dashboard.hourlyIndexAtTime({data}, new Date('2026-12-05T13:00:00Z'))"
    )
    outside = run_dashboard_expression(
        f"dashboard.hourlyIndexAtTime({data}, new Date('2026-12-05T18:00:00Z'))"
    )
    assert exact == 1
    assert outside == -1


def test_selected_time_is_shared_by_weather_marine_tide_and_gps():
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert "weatherUrl(place, selectedForecastTime)" in script
    assert "marineUrl(place, selectedForecastTime)" in script
    assert "tideUrl(place, 'all', selectedForecastTime, 'cd')" in script
    assert "tideUrl(place, 'all', selectedForecastTime, 'nn2000')" in script
    assert "renderWeather(results[0].value, selectedForecastTime)" in script
    assert "renderMarine(results[1].value, selectedForecastTime)" in script
    assert "renderTideData(detailState.tide, selectedForecastTime" in script
    assert "loadConditions(place, selectedForecastTime)" in script


def test_kopervik_remains_the_default_place():
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert "const DEFAULT_PLACE = { name: 'Kopervik', lat: 59.28354, lon: 5.30671 };" in script
