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


def test_wave_wind_current_and_tide_cards_open_the_shared_detail_dialog():
    page = read("index.html")
    for detail in ["wind", "wave", "current", "tide"]:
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
    expression = """dashboard.conditionDetailSeries('wind', {weather:{hourly:{time:['2026-12-02T00:00','2026-12-02T01:00'],wind_speed_10m:[4,5],wind_gusts_10m:[7,8],wind_direction_10m:[225,270]},hourly_units:{wind_speed_10m:'m/s',wind_gusts_10m:'m/s'}}}, new Date('2026-12-02T00:00'), 'hours')"""
    model = run_dashboard_expression(expression)
    assert model["unit"] == "m/s"
    assert [item["label"] for item in model["series"]] == ["Middelvind", "Vindkast"]
    assert [point["value"] for point in model["series"][0]["points"]] == [4, 5]
    assert model["directionPoints"][0]["degrees"] == 225


def test_seven_day_wind_detail_shows_direction_changes_as_arrows_and_compass_labels():
    expression = """dashboard.buildWindDirectionTimeline([
      {time:new Date('2026-12-02T00:00'),degrees:0,speed:4.2},
      {time:new Date('2026-12-02T06:00'),degrees:90,speed:5.1},
      {time:new Date('2026-12-03T00:00'),degrees:225,speed:7.3}
    ], 'days')"""
    timeline = run_dashboard_expression(expression)
    assert "Vindretning de neste 7 døgnene" in timeline
    assert "--wind-travel:180deg" in timeline
    assert "--wind-travel:270deg" in timeline
    assert ">N</strong>" in timeline
    assert ">SV</strong>" in timeline
    assert "Pilen viser hvor vinden blåser" in timeline


def test_current_detail_keeps_knots_and_shows_direction_on_chart_axis():
    model_expression = """dashboard.conditionDetailSeries('current', {marine:{hourly:{
      time:['2026-12-02T00:00','2026-12-02T01:00'],
      ocean_current_velocity:[0.5,0.75],ocean_current_direction:[90,135]
    },hourly_units:{ocean_current_velocity:'m/s'}}}, new Date('2026-12-02T00:00'), 'hours')"""
    model = run_dashboard_expression(model_expression)
    assert model["unit"] == "kn"
    assert model["directionMode"] == "toward"
    assert model["series"][0]["label"] == "Strømstyrke"
    assert model["series"][0]["points"][0]["value"] == 0.971922
    chart_expression = """dashboard.buildLineChart({
      unit:'kn',minZero:true,directionMode:'toward',
      series:[{label:'Strømstyrke',color:'#64edc8',points:[
        {time:new Date('2026-12-02T00:00'),value:0.5},
        {time:new Date('2026-12-02T06:00'),value:0.8}
      ]}],
      directionPoints:[
        {time:new Date('2026-12-02T00:00'),degrees:90},
        {time:new Date('2026-12-02T06:00'),degrees:135}
      ]
    }, 'days')"""
    chart = run_dashboard_expression(chart_expression)
    assert "detail-chart-direction-arrow" in chart
    assert "detail-chart-hit-area" in chart
    assert "rotate(90" in chart
    assert "retningspiler langs tidsaksen" in chart


def test_hover_and_touch_details_include_time_value_and_direction():
    expression = """dashboard.chartTooltipDetails({
      unit:'m/s',directionMode:'from',
      series:[{label:'Middelvind',points:[{time:new Date('2026-12-02T06:00'),value:4.2}]}],
      directionPoints:[{time:new Date('2026-12-02T06:00'),degrees:225}]
    }, 0)"""
    details = run_dashboard_expression(expression)
    assert details["values"] == [{"label": "Middelvind", "value": "4,2 m/s"}]
    assert details["direction"] == "Fra SV (225°)"
    script = read("dashboard.js")
    styles = read("styles.css")
    assert "pointerenter" in script
    assert "area.addEventListener('click'" in script
    assert ".detail-chart-tooltip" in styles
    assert ".detail-chart-hit-area.active" in styles


def test_current_direction_timeline_uses_toward_direction_and_knots():
    expression = """dashboard.buildCurrentDirectionTimeline([
      {time:new Date('2026-12-02T00:00'),degrees:90,speed:0.42},
      {time:new Date('2026-12-02T06:00'),degrees:225,speed:0.61}
    ], 'days')"""
    timeline = run_dashboard_expression(expression)
    assert "Strømretning de neste 7 døgnene" in timeline
    assert "strøm mot Ø" in timeline
    assert "0,42 kn" in timeline
    assert "--wind-travel:90deg" in timeline


def test_direction_panel_is_present_and_hidden_outside_wind_view():
    page = read("index.html")
    styles = read("styles.css")
    assert 'id="condition-detail-direction"' in page
    assert ".wind-direction-panel[hidden]" in styles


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
