from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def test_main_navigation_has_the_six_approved_destinations():
    for page_name in ["index.html", "sjokart.html", "skjellsanking.html", "ryddeaksjoner.html", "redskapsfunn.html", "mine-steder.html"]:
        page = read(page_name)
        assert 'href="index.html"' in page
        assert 'href="sjokart.html"' in page
        assert 'href="skjellsanking.html"' in page
        assert 'href="ryddeaksjoner.html"' in page
        assert 'href="redskapsfunn.html"' in page
        assert 'href="mine-steder.html"' in page
        assert 'aria-label="Hovedmeny"' in page


def test_main_navigation_uses_requested_order_on_every_page():
    order = [
        'href="index.html"',
        'href="sjokart.html"',
        'href="redskapsfunn.html"',
        'href="ryddeaksjoner.html"',
        'href="skjellsanking.html"',
        'href="mine-steder.html"',
    ]
    for page_name in ["index.html", "sjokart.html", "skjellsanking.html", "ryddeaksjoner.html", "redskapsfunn.html", "mine-steder.html", "oppdater.html"]:
        page = read(page_name)
        positions = [page.index(item) for item in order]
        assert positions == sorted(positions), page_name


def test_start_page_is_a_general_diving_overview():
    page = read("index.html")
    script = read("dashboard.js")
    assert "Planlegg et" in page
    assert "FRIDYKKING · SPORTSDYKKING" in page
    for label in ["Vær", "Vind", "Bølger", "Tidevann", "Havstrøm", "Sjøtemperatur"]:
        assert label in page
    assert "visibility-card" not in page
    assert "sikt.html" not in page
    assert "redskapsfunn.html" in page
    assert "fetchJson(weatherUrl(place, selectedForecastTime))" in script
    assert "fetchJson(marineUrl(place, selectedForecastTime))" in script
    assert "Ingen værprognose for valgt tidspunkt" in script
    assert "Ingen sjøprognose for valgt tidspunkt" in script


def test_removed_visibility_feature_is_not_packaged_or_linked():
    assert not (ROOT / "sikt.html").exists()
    assert not (ROOT / "sikt.js").exists()
    assert not (ROOT / "data" / "sikt-sources.json").exists()
    assert "VISIBILITY_" not in read("dashboard.js")
    for page_name in ["index.html", "sjokart.html", "skjellsanking.html", "ryddeaksjoner.html", "redskapsfunn.html", "mine-steder.html", "oppdater.html"]:
        assert 'href="sikt.html"' not in read(page_name)


def test_gear_features_are_kept_on_the_dedicated_page():
    page = read("redskapsfunn.html")
    for element_id in ["bodycount-count", "bodycount-years", "year-filters", "map", "latest-list"]:
        assert f'id="{element_id}"' in page
    assert 'src="app-redskapsfunn-v2.js?v=20261202-1"' in page
    assert 'src="gear-config.js?v=20261202-1"' in page
    assert "Oppdater data" not in page


def test_sea_chart_and_local_places_are_available():
    chart = read("sjokart.html")
    chart_script = read("sjokart.js")
    shared_layers = read("map-layers.js")
    places = read("mine-steder.html")
    places_script = read("mine-steder.js")
    assert 'id="sea-map"' in chart
    assert "KystblikkMapLayers.createDetailedSeaLayers()" in chart_script
    assert "tiles.openseamap.org/seamark" in shared_layers
    assert "kystblikk-places-v1" in chart_script
    assert 'id="place-form"' in places
    assert "localStorage.setItem" in places_script
    assert "sjokart.html?lat=" in places_script


def test_compact_hero_rules_remain_in_shared_styles():
    styles = read("styles.css")
    assert ".hero { min-height: 330px;" in styles
    assert "grid-template-columns: minmax(0, 1fr) 92px" in styles
    assert "font-size: clamp(2.15rem, 11.4vw, 2.9rem)" in styles
    assert "padding: 13px 14px 14px" in styles
    assert "font-size: clamp(1.65rem, 8vw, 2rem)" in styles
    assert "grid-template-columns: repeat(2, minmax(0, 1fr))" in styles


def test_diver_wave_icon_is_reused_for_header_iphone_and_manifest():
    page = read("index.html")
    manifest = read("manifest.webmanifest")
    assert 'rel="apple-touch-icon" sizes="180x180" href="kystblikk-icon-diver-wave-180.png"' in page
    assert '<img src="kystblikk-icon-diver-wave-512.png" alt="">' in page
    assert '"src": "kystblikk-icon-diver-wave-192.png"' in manifest
    assert '"src": "kystblikk-icon-diver-wave-512.png"' in manifest
    assert '"purpose": "maskable"' in manifest
