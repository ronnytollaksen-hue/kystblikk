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
    assert run_dashboard_expression("dashboard.weatherText(3)") == "Overskyet"
    assert run_dashboard_expression("dashboard.weatherText(63)") == "Regn"
    assert run_dashboard_expression("dashboard.weatherText(65)") == "Kraftig regn"


def test_weather_card_has_a_separate_text_description_besides_temperature_and_rain():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert 'id="weather-value"' in page
    assert 'id="weather-detail"' in page
    assert 'id="weather-description"' in page
    assert "$('#weather-description').textContent = condition" in script


def test_weather_request_and_precipitation_summary_use_hourly_millimetres():
    url = run_dashboard_expression("dashboard.weatherUrl({lat: 59.28354, lon: 5.30671})")
    assert "hourly=" in url and "precipitation" in url
    assert "current=" not in url
    summary = run_dashboard_expression("dashboard.precipitationSummary({hourly:{time:['2026-12-01T13:00:00Z','2026-12-01T14:00:00Z','2026-12-01T15:00:00Z','2026-12-01T16:00:00Z','2026-12-01T17:00:00Z','2026-12-01T18:00:00Z'],precipitation:[0.2,0.4,0.8,0.6,0.7,0.5]},hourly_units:{precipitation:'mm'}}, new Date('2026-12-01T12:30:00Z'))")
    assert summary == {"amount": 3.2, "periodHours": 6}


def test_wind_and_current_have_four_visual_strength_levels():
    assert run_dashboard_expression("dashboard.windStrength(2)") == 1
    assert run_dashboard_expression("dashboard.windStrength(6)") == 2
    assert run_dashboard_expression("dashboard.windStrength(10)") == 3
    assert run_dashboard_expression("dashboard.windStrength(16)") == 4
    assert run_dashboard_expression("dashboard.currentStrength(0.2)") == 1
    assert run_dashboard_expression("dashboard.currentStrength(0.8)") == 2
    assert run_dashboard_expression("dashboard.currentStrength(1.5)") == 3
    assert run_dashboard_expression("dashboard.currentStrength(2.5)") == 4


def test_wave_arrow_and_local_wave_components_are_available():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert 'id="wave-symbol"' in page
    assert 'id="swell-detail"' in page
    assert 'id="wind-wave-detail"' in page
    assert "directionSymbol(waveDirection, waveStrength(waveHeight), 'wave')" in script
    assert run_dashboard_expression("dashboard.waveStrength(0.3)") == 1
    assert run_dashboard_expression("dashboard.waveStrength(0.8)") == 2
    assert run_dashboard_expression("dashboard.waveStrength(1.8)") == 3
    assert run_dashboard_expression("dashboard.waveStrength(3.0)") == 4
    text = run_dashboard_expression("dashboard.waveComponentText('Dønning', 1.2, 8.4, 225)")
    assert text == "Dønning: 1,2 m · 8,4 s · fra SV (225°)"


def test_wave_arrow_points_towards_travel_but_labels_source_direction():
    svg = run_dashboard_expression("dashboard.directionSymbol(90, 2, 'wave')")
    assert 'rotate(270 32 32)' in svg
    assert 'Bølger fra Ø, Moderat' in svg


def test_desktop_direction_arrows_have_reserved_space_away_from_values():
    styles = (ROOT / "styles.css").read_text(encoding="utf-8")
    assert "@media (min-width: 601px)" in styles
    assert ".wind-card > p, .current-card > p { min-height: 52px; padding-right: 62px; }" in styles
    assert ".wind-card .condition-values, .current-card .condition-values { margin-right: 0; }" in styles
    assert ".wind-card .graphic-symbol, .current-card .graphic-symbol { width: 48px; height: 48px;" in styles


def test_kartverket_tide_request_uses_selected_reference_and_position():
    url = run_dashboard_expression("dashboard.tideUrl({lat: 59.28354, lon: 5.30671}, 'all', new Date('2026-12-01T12:00:00Z'))")
    assert url.startswith("https://vannstand.kartverket.no/tideapi.php?")
    assert "tide_request=locationdata" in url
    assert "lat=59.28354" in url and "lon=5.30671" in url
    assert "datatype=all" in url
    assert "refcode=cd" in url
    nn2000 = run_dashboard_expression("dashboard.tideUrl({lat: 59.28354, lon: 5.30671}, 'all', new Date('2026-12-01T12:00:00Z'), 'nn2000')")
    assert "refcode=nn2000" in nn2000


def test_tide_card_is_compact_and_restores_height_and_direction():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert "Tidevann og sjø" in page
    assert "tide-chart" not in page
    assert 'id="tide-value"' in page
    assert 'id="tide-trend"' in page
    assert 'id="tide-next-extreme"' in page
    assert 'class="tide-normal-note missing"' in page
    assert "compactTideStatus" in script


def test_deviation_copy_is_explicit_about_astronomical_tide():
    high = run_dashboard_expression("dashboard.deviationText(12)")
    low = run_dashboard_expression("dashboard.deviationText(-8)")
    assert high["value"] == "12 cm høyere"
    assert low["value"] == "8 cm lavere"
    assert "astronomisk tide" in high["detail"]


def test_compact_tide_status_only_reports_higher_lower_or_normal():
    assert run_dashboard_expression("dashboard.compactTideStatus(12)")["value"] == "Høyere enn normalt"
    assert run_dashboard_expression("dashboard.compactTideStatus(-8)")["value"] == "Lavere enn normalt"
    assert run_dashboard_expression("dashboard.compactTideStatus(0)")["value"] == "Som normalt"


def test_water_level_is_shown_in_centimetres_everywhere():
    assert run_dashboard_expression("dashboard.waterLevelCentimetres(83)") == "83 cm"
    assert run_dashboard_expression("dashboard.waterLevelCentimetres(-12)") == "−12 cm"
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    script = (ROOT / "dashboard.js").read_text(encoding="utf-8")
    assert "vannstand i centimeter" in page
    assert "$('#tide-value').textContent = primary ? waterLevelCentimetres(primary.value)" in script


def test_tide_movement_uses_the_next_flo_or_fjaere():
    rising = "dashboard.tideMovement([], [{flag:'high', value:70, time:'2026-12-01T14:00:00Z'}], new Date('2026-12-01T12:00:00Z'))"
    falling = "dashboard.tideMovement([], [{flag:'low', value:-45, time:'2026-12-01T16:00:00Z'}], new Date('2026-12-01T12:00:00Z'))"
    assert run_dashboard_expression(rising) == "På vei mot flo"
    assert run_dashboard_expression(falling) == "På vei mot fjære"


def test_next_tide_extreme_text_matches_rising_or_falling_direction():
    high = "dashboard.nextTideExtremeText([{flag:'high', value:70, time:'2026-12-01T14:05:00Z'}], new Date('2026-12-01T12:00:00Z'))"
    low = "dashboard.nextTideExtremeText([{flag:'low', value:-45, time:'2026-12-01T16:10:00Z'}], new Date('2026-12-01T12:00:00Z'))"
    assert run_dashboard_expression(high).startswith("Neste høyvann kl.")
    assert run_dashboard_expression(low).startswith("Neste lavvann kl.")


def test_tide_movement_falls_back_to_prediction_trend():
    rising = "dashboard.tideMovement([{value:10,time:'2026-12-01T11:50:00Z'},{value:12,time:'2026-12-01T12:10:00Z'}], [], new Date('2026-12-01T12:00:00Z'))"
    falling = "dashboard.tideMovement([{value:12,time:'2026-12-01T11:50:00Z'},{value:10,time:'2026-12-01T12:10:00Z'}], [], new Date('2026-12-01T12:00:00Z'))"
    assert run_dashboard_expression(rising) == "På vei mot flo"
    assert run_dashboard_expression(falling) == "På vei mot fjære"
