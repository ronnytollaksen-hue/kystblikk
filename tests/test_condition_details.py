from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def run_dashboard_expression(expression: str):
    script = f"""
      global.document = {{ addEventListener: () => {{}} }};
      const dashboard = require('./dashboard.js');
      console.log(JSON.stringify({expression}));
    """
    result = subprocess.run(["node", "-e", script], cwd=ROOT, check=True, capture_output=True, text=True)
    return json.loads(result.stdout)


def test_wave_wind_and_tide_cards_open_the_shared_detail_dialog():
    page = read("index.html")
    for detail in ["wind", "wave", "tide"]:
        assert f'data-detail="{detail}"' in page
        assert 'role="button"' in page
        assert 'aria-haspopup="dialog"' in page
    assert 'id="condition-detail-dialog"' in page
    assert 'id="condition-detail-chart"' in page
    assert 'data-detail-range="hours"' in page
    assert 'data-detail-range="days"' in page
    assert "Neste 48 timer" in page
    assert "Neste 7 døgn" in page


def test_detail_dialog_reuses_the_selected_place_and_time():
    script = read("dashboard.js")
    assert "selectedPlace.name" in script
    assert "coordinatesLabel(selectedPlace.lat, selectedPlace.lon)" in script
    assert "forecastLabel(selectedForecastTime)" in script
    assert "conditionDetailSeries(activeConditionDetail, detailState, selectedForecastTime" in script


def test_requests_include_enough_data_for_hour_and_day_graphs():
    days = run_dashboard_expression(
        "dashboard.detailForecastDaysFor(new Date('2026-12-01T14:00:00Z'), new Date('2026-12-01T14:00:00Z'))"
    )
    assert days == 8
    weather = run_dashboard_expression(
        "dashboard.weatherUrl({lat:59.28354,lon:5.30671}, new Date('2026-12-01T14:00:00Z'))"
    )
    marine = run_dashboard_expression(
        "dashboard.marineUrl({lat:59.28354,lon:5.30671}, new Date('2026-12-01T14:00:00Z'))"
    )
    assert "forecast_days=8" in weather
    assert "forecast_days=8" in marine
    assert "wind_gusts_10m" in weather
    assert "swell_wave_height" in marine and "wind_wave_height" in marine


def test_wind_detail_series_contains_mean_wind_and_gusts():
    expression = """dashboard.conditionDetailSeries('wind', {weather:{hourly:{time:['2026-12-02T00:00','2026-12-02T01:00'],wind_speed_10m:[4,5],wind_gusts_10m:[7,8]},hourly_units:{wind_speed_10m:'m/s',wind_gusts_10m:'m/s'}}}, new Date('2026-12-02T00:00'), 'hours')"""
    model = run_dashboard_expression(expression)
    assert model["unit"] == "m/s"
    assert [item["label"] for item in model["series"]] == ["Middelvind", "Vindkast"]
    assert [point["value"] for point in model["series"][0]["points"]] == [4, 5]


def test_chart_renderer_builds_accessible_svg_without_a_library():
    expression = "dashboard.buildLineChart({unit:'m',minZero:true,series:[{label:'Bølgehøyde',color:'#35c6ef',points:[{time:new Date('2026-12-02T00:00'),value:0.5},{time:new Date('2026-12-02T01:00'),value:0.8}]}]}, 'hours')"
    chart = run_dashboard_expression(expression)
    assert chart.startswith('<svg class="detail-chart-svg"')
    assert 'role="img"' in chart
    assert 'detail-chart-line' in chart
    assert 'polyline' in chart


def test_detail_view_has_responsive_and_keyboard_styles():
    styles = read("styles.css")
    assert ".condition-card--interactive:focus-visible" in styles
    assert ".condition-detail-dialog::backdrop" in styles
    assert ".detail-chart-svg" in styles
    assert "@media (max-width: 600px)" in styles
