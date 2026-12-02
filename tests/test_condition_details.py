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
    for detail in ["weather", "wind", "wave", "current", "sea-temperature", "tide"]:
        assert f'data-detail="{detail}"' in page
        assert 'role="button"' in page
        assert 'aria-haspopup="dialog"' in page
    assert 'id="condition-detail-dialog"' in page
    assert 'id="condition-detail-chart"' in page
    assert 'data-detail-range="hours"' in page
    assert 'data-detail-range="days"' in page
    assert "Neste 48 timer" in page
    assert "Neste 7 døgn" in page


def test_condition_cards_do_not_show_redundant_action_labels():
    page = read("index.html")
    styles = read("styles.css")
    assert "condition-card-hint" not in page
    assert "condition-card-hint" not in styles
    assert "Se graf" not in page
    assert "Se tabell" not in page
    for detail in ["weather", "wind", "wave", "current", "sea-temperature", "tide"]:
        marker = f'data-detail="{detail}" role="button" tabindex="0" aria-haspopup="dialog"'
        assert marker in page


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


def test_weather_detail_uses_real_hourly_symbol_temperature_and_precipitation_data():
    points_expression = """dashboard.weatherDetailPoints({hourly:{
      time:['2026-12-02T00:00','2026-12-02T03:00'],weather_code:[3,61],
      temperature_2m:[4.2,3.8],precipitation:[0,0.4]
    },hourly_units:{precipitation:'mm'}}, new Date('2026-12-02T00:00'), 48, 1)"""
    points = run_dashboard_expression(points_expression)
    assert points[0]["code"] == 3
    assert points[0]["temperature"] == 4.2
    assert points[1]["precipitation"] == 0.4

    timeline_expression = """dashboard.buildWeatherTimeline([
      {time:new Date('2026-12-02T00:00'),code:3,temperature:4.2,precipitation:0},
      {time:new Date('2026-12-02T03:00'),code:61,temperature:3.8,precipitation:0.4}
    ], 'hours')"""
    timeline = run_dashboard_expression(timeline_expression)
    assert "Værutvikling de neste 48 timene" in timeline
    assert "Overskyet" in timeline and "Lett regn" in timeline
    assert "4,2\u00a0°C" in timeline
    assert "0,4\u00a0mm / 1\u00a0t" in timeline
    assert "weather-svg" in timeline
    assert "weather-timeline-point" in timeline


def test_weather_detail_series_and_summary_show_temperature_and_clear_rain_period():
    state = """{weather:{hourly:{
      time:['2026-12-02T00:00','2026-12-02T01:00'],weather_code:[61,63],
      temperature_2m:[4.2,3.9],precipitation:[0.4,0.6]
    },hourly_units:{precipitation:'mm'}}}"""
    model = run_dashboard_expression(
        f"dashboard.conditionDetailSeries('weather', {state}, new Date('2026-12-02T00:00'), 'hours')"
    )
    assert model["unit"] == "°C"
    assert model["series"][0]["label"] == "Lufttemperatur"
    assert model["series"][0]["points"][0]["value"] == 4.2
    summary = run_dashboard_expression(
        f"dashboard.detailSummaryItems('weather', {state}, new Date('2026-12-02T00:00'))"
    )
    assert summary[0] == ["Værtype", "Lett regn"]
    assert summary[1] == ["Temperatur", "4,2 °C"]
    assert summary[2] == ["Nedbør neste 2 timer", "1,0 mm"]


def test_sea_temperature_detail_uses_only_available_time_series_values():
    model_expression = """dashboard.conditionDetailSeries('sea-temperature', {marine:{hourly:{
      time:['2026-12-02T00:00','2026-12-02T03:00'],sea_surface_temperature:[8.4,8.2]
    }}}, new Date('2026-12-02T00:00'), 'hours')"""
    model = run_dashboard_expression(model_expression)
    assert model["unit"] == "°C"
    assert model["series"][0]["label"] == "Sjøtemperatur"
    assert [point["value"] for point in model["series"][0]["points"]] == [8.4, 8.2]

    missing_expression = """dashboard.conditionDetailSeries('sea-temperature', {marine:{hourly:{
      time:['2026-12-02T00:00','2026-12-02T03:00']
    }}}, new Date('2026-12-02T00:00'), 'hours')"""
    missing = run_dashboard_expression(missing_expression)
    assert missing["series"][0]["points"] == []
    assert "manglende timer fylles ikke inn" in missing["note"]


def test_wind_detail_series_contains_mean_wind_and_gusts():
    expression = """dashboard.conditionDetailSeries('wind', {weather:{hourly:{time:['2026-12-02T00:00','2026-12-02T01:00'],wind_speed_10m:[4,5],wind_gusts_10m:[7,8],wind_direction_10m:[225,270]},hourly_units:{wind_speed_10m:'m/s',wind_gusts_10m:'m/s'}}}, new Date('2026-12-02T00:00'), 'hours')"""
    model = run_dashboard_expression(expression)
    assert model["unit"] == "m/s"
    assert [item["label"] for item in model["series"]] == ["Middelvind", "Vindkast"]
    assert [point["value"] for point in model["series"][0]["points"]] == [4, 5]
    assert model["directionPoints"][0]["degrees"] == 225


def test_wave_detail_series_includes_direction_height_and_period_timeline_data():
    expression = """dashboard.conditionDetailSeries('wave', {marine:{hourly:{
      time:['2026-12-02T00:00','2026-12-02T03:00'],
      wave_height:[1.2,1.6],wave_direction:[225,270],wave_period:[7.5,8.1],
      swell_wave_height:[0.8,1.0],wind_wave_height:[0.5,0.7]
    }}}, new Date('2026-12-02T00:00'), 'hours')"""
    model = run_dashboard_expression(expression)
    assert model["directionMode"] == "from"
    assert model["directionPoints"][0]["degrees"] == 225
    assert model["directionPoints"][0]["height"] == 1.2
    assert model["directionPoints"][0]["period"] == 7.5
    assert [item["label"] for item in model["series"]] == ["Bølgehøyde", "Dønning", "Vindbølger"]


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


def test_each_wind_direction_card_shows_labelled_mean_wind_and_gusts():
    expression = """dashboard.buildWindDirectionTimeline([
      {time:new Date('2026-12-06T02:00'),degrees:315,speed:4.1,gust:7.3},
      {time:new Date('2026-12-07T02:00'),degrees:135,speed:2.6,gust:5.2}
    ], 'days')"""
    timeline = run_dashboard_expression(expression)
    assert timeline.count('<b>Middel</b>') == 2
    assert timeline.count('<b>Kast</b>') == 2
    assert "4,1\u00a0m/s" in timeline and "7,3\u00a0m/s" in timeline
    assert "2,6\u00a0m/s" in timeline and "5,2\u00a0m/s" in timeline
    assert "direction-bearing" in timeline
    assert "direction-values" in timeline


def test_wind_direction_points_keep_gusts_in_metres_per_second():
    expression = """dashboard.windDirectionPoints({hourly:{
      time:['2026-12-02T00:00','2026-12-02T06:00'],
      wind_direction_10m:[270,315],wind_speed_10m:[18,21.6],wind_gusts_10m:[28.8,36]
    },hourly_units:{wind_speed_10m:'km/h',wind_gusts_10m:'km/h'}}, new Date('2026-12-02T00:00'), 48, 1)"""
    points = run_dashboard_expression(expression)
    assert points[0]["speed"] == 5
    assert points[0]["gust"] == 8
    assert points[1]["speed"] == 6
    assert points[1]["gust"] == 10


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
    assert "0,42\u00a0kn" in timeline
    assert "--wind-travel:90deg" in timeline


def test_wave_direction_points_keep_height_period_and_direction():
    expression = """dashboard.waveDirectionPoints({hourly:{
      time:['2026-12-02T00:00','2026-12-02T06:00'],
      wave_direction:[225,270],wave_height:[1.2,1.6],wave_period:[7.5,8.1]
    }}, new Date('2026-12-02T00:00'), 48, 1)"""
    points = run_dashboard_expression(expression)
    assert points[0] == {"time": "2026-12-02T00:00:00.000Z", "degrees": 225, "height": 1.2, "period": 7.5}
    assert points[1]["degrees"] == 270


def test_wave_direction_timeline_shows_responsive_cards_with_optional_period():
    expression = """dashboard.buildWaveDirectionTimeline([
      {time:new Date('2026-12-02T00:00'),degrees:225,height:1.2,period:7.5},
      {time:new Date('2026-12-02T06:00'),degrees:270,height:1.6,period:null}
    ], 'days')"""
    timeline = run_dashboard_expression(expression)
    assert "Bølgeretning de neste 7 døgnene" in timeline
    assert "bølger fra SV" in timeline
    assert "1,2\u00a0m" in timeline
    assert "7,5\u00a0s" in timeline
    assert timeline.count('<b>Høyde</b>') == 2
    assert timeline.count('<b>Periode</b>') == 1
    assert "wave-direction-point" in timeline
    assert "--wind-travel:45deg" in timeline


def test_direction_panel_is_present_and_hidden_outside_wind_view():
    page = read("index.html")
    styles = read("styles.css")
    assert 'id="condition-detail-direction"' in page
    assert ".wind-direction-panel[hidden]" in styles


def test_mobile_direction_cards_reserve_space_and_scroll_without_overlap():
    styles = read("styles.css")
    assert "grid-auto-columns: minmax(184px, 78vw)" in styles
    assert "grid-auto-flow: column" in styles
    assert ".direction-bearing" in styles
    assert ".direction-values" in styles
    assert "font-variant-numeric: tabular-nums" in styles


def test_desktop_direction_cards_wrap_cleanly_and_keep_values_apart():
    styles = read("styles.css")
    assert "repeat(auto-fit, minmax(180px, 1fr))" in styles
    assert "grid-template-columns: 48px minmax(0, 1fr)" in styles
    assert "grid-template-columns: 46px minmax(0, 1fr)" in styles
    assert "justify-self: end" in styles
    assert "white-space: nowrap" in styles


def test_wind_wave_and_current_cards_share_one_structure_and_typography():
    script = read("dashboard.js")
    styles = read("styles.css")
    assert 'class="wind-direction-point${modeClass}"' in script
    assert 'class="direction-bearing"' in script
    assert 'class="direction-values"' in script
    assert script.count('<span><b>') >= 5
    assert ".direction-values span { display: grid; grid-template-columns: 46px minmax(0, 1fr)" in styles
    assert "  .direction-values span { grid-template-columns: 46px minmax(0, 1fr)" in styles
    assert ".direction-values em { display: inline-flex; justify-self: end;" in styles
    assert "repeat(auto-fit, minmax(220px, 1fr))" in styles
    assert "grid-auto-columns: minmax(220px, 82vw)" in styles


def test_detailed_tide_has_three_series_without_chart_extremes_and_keeps_flo_fjaere_summary():
    expression = """dashboard.conditionDetailSeries('tide', {tide:{
      observations:[{time:'2026-12-02T00:00',value:91}],
      forecasts:[{time:'2026-12-02T00:00',value:94},{time:'2026-12-02T03:00',value:70}],
      predictions:[{time:'2026-12-02T00:00',value:85},{time:'2026-12-02T03:00',value:62}],
      extremes:[{time:'2026-12-02T03:00',value:62,flag:'low'},{time:'2026-12-02T09:00',value:105,flag:'high'}]
    }}, new Date('2026-12-02T00:00'), 'hours')"""
    model = run_dashboard_expression(expression)
    assert [series["label"] for series in model["series"]] == ["Målt vannstand", "Vannstandsvarsel", "Beregnet tidevann"]
    assert model["unit"] == "cm"
    assert model["series"][0]["points"][0]["value"] == 91
    assert model["markers"] == []
    chart_expression = """dashboard.buildLineChart(dashboard.conditionDetailSeries('tide', {tide:{
      observations:[{time:'2026-12-02T00:00',value:91}],
      forecasts:[{time:'2026-12-02T00:00',value:94},{time:'2026-12-02T03:00',value:70}],
      predictions:[{time:'2026-12-02T00:00',value:85},{time:'2026-12-02T03:00',value:62}],
      extremes:[{time:'2026-12-02T03:00',value:62,flag:'low'},{time:'2026-12-02T09:00',value:105,flag:'high'}]
    }}, new Date('2026-12-02T00:00'), 'hours'), 'hours')"""
    chart = run_dashboard_expression(chart_expression)
    assert "detail-chart-extreme" not in chart
    assert "Fjære" not in chart and "Flo" not in chart

    summary_expression = """dashboard.detailSummaryItems('tide', {tide:{
      observations:[{time:'2026-12-02T00:00',value:91}],forecasts:[],predictions:[],
      extremes:[{time:'2026-12-02T03:00',value:62,flag:'low'},{time:'2026-12-02T09:00',value:105,flag:'high'}]
    }}, new Date('2026-12-02T00:00'))"""
    summary = run_dashboard_expression(summary_expression)
    assert [row[0] for row in summary] == ["Vannstand nå", "Neste fjære", "Neste flo"]
    assert summary[0][1] == "91 cm"
    assert "62 cm" in summary[1][1]
    assert "105 cm" in summary[2][1]


def test_tide_reference_selector_uses_real_kartverket_reference_requests():
    page = read("index.html")
    script = read("dashboard.js")
    assert 'id="tide-reference"' in page
    assert '<option value="cd">Sjøkartnull</option>' in page
    assert '<option value="nn2000">NN2000</option>' in page
    assert "tideUrl(place, 'all', selectedForecastTime, 'cd')" in script
    assert "tideUrl(place, 'all', selectedForecastTime, 'nn2000')" in script
    assert "data.reference !== expected" in script
    assert "NN2000 kan ikke velges" in script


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
