import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def run_node(expression: str):
    script = f"""
      const cleanup = require('./ryddeaksjoner.js');
      const value = {expression};
      Promise.resolve(value).then((result) => console.log(JSON.stringify(result)));
    """
    result = subprocess.run(["node", "-e", script], cwd=ROOT, check=True, capture_output=True, text=True)
    return json.loads(result.stdout)


def test_cleanup_page_has_pin_date_place_tonnes_and_map_coordinates():
    page = read("ryddeaksjoner.html")
    for name in ["pin", "action_date", "place_name", "weight_tonnes", "latitude", "longitude"]:
        assert f'name="{name}"' in page
    for removed in ["weight_kg", "waste_type", "cleanup-email"]:
        assert removed not in page
    assert 'id="cleanup-description"' not in page
    assert "Årets tonn" in page
    assert "Alle års tonn" in page
    assert "Årets aksjoner" not in page
    assert "Alle års aksjoner" not in page


def test_cleanup_validation_accepts_decimal_comma_and_rejects_invalid_pin():
    valid = run_node("cleanup.validateAction({pin:'1234', action_date:'2026-12-01', place_name:'Kopervik', weight_tonnes:'1,275', latitude:'59,28354', longitude:'5,30671'})")
    assert valid["valid"] is True
    assert valid["value"]["weight_tonnes"] == 1.275
    invalid = run_node("cleanup.validateAction({pin:'12', action_date:'2026-12-01', place_name:'Kopervik', weight_tonnes:'1', latitude:'59.28', longitude:'5.30'})")
    assert invalid["valid"] is False
    assert any("fire siffer" in error for error in invalid["errors"])


def test_cleanup_validation_requires_map_location():
    invalid = run_node("cleanup.validateAction({pin:'1234', action_date:'2026-12-01', place_name:'Kopervik', weight_tonnes:'1'})")
    assert invalid["valid"] is False
    assert any("GPS-posisjon" in error for error in invalid["errors"])


def test_cleanup_page_reuses_detailed_redskapsfunn_map_layers():
    page = read("ryddeaksjoner.html")
    script = read("ryddeaksjoner.js")
    for expected in ["cleanup-map", "cleanup-map-layer-panel", "Flyfoto HD", "Dybdekoter", "Sjømerker", "Bruk min posisjon"]:
        assert expected in page
    assert "map-layers.js" in page
    assert "KystblikkMapLayers.createDetailedSeaLayers()" in script
    assert "mapState.map.on('click'" in script
    assert "draggable: true" in script


def test_public_summary_uses_tonnes_only():
    summary = run_node("cleanup.normalizeSummary([{scope:'current_year',summary_year:2026,total_weight_tonnes:'4.250'},{scope:'all_years',total_weight_tonnes:'12.750'}], 2026)")
    assert summary == {
        "year": 2026,
        "yearWeightTonnes": 4.25,
        "allWeightTonnes": 12.75,
    }


def test_client_contains_no_pin_secret_or_browser_storage():
    script = read("ryddeaksjoner.js")
    config = read("cleanup-config.js")
    combined = script + config
    assert "localStorage" not in combined
    assert "sessionStorage" not in combined
    assert "enabled: true" in config
    assert "https://bbpogcxacxchpxeqywga.supabase.co" in config
    assert "functionName: 'registrer-ryddeaksjon'" in config
    assert "CLEANUP_PIN" not in config
    assert "KYSTBLIKK_PIN" not in config
    assert "supabaseAnonKey" not in config
    assert "service_role" not in config.lower().replace("service_role key", "")
    assert "credentials: 'omit'" in script


def test_database_matches_live_norwegian_schema_and_pin_lock():
    sql = read("supabase/ryddeaksjoner.sql")
    assert "create table if not exists public.ryddeaksjoner" in sql
    assert "alter table public.ryddeaksjoner enable row level security" in sql
    assert "grant select on public.ryddeaksjoner to anon" in sql
    assert "grant select, insert on table public.ryddeaksjoner to service_role" in sql
    assert "ryddeaksjon_pin_forsok" in sql
    assert "latitude double precision" in sql
    assert "longitude double precision" in sql
    assert "tonn numeric" in sql
    assert "sjekk_pin_grense" in sql
    assert ">= 5" in sql
    assert "interval '15 minutes'" in sql


def test_edge_function_keeps_pin_server_side_and_enforces_lock_and_origin():
    edge = read("supabase/functions/registrer-ryddeaksjon/index.ts")
    assert 'Deno.env.get("KYSTBLIKK_PIN")' in edge
    assert 'Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")' in edge
    assert 'https://ronnytollaksen-hue.github.io' in edge
    assert "constantTimeEqual" in edge
    assert "sjekk_pin_grense" in edge
    assert "Retry-After" in edge
    assert '.from("ryddeaksjoner")' in edge
    assert "readAllActions" in edge
    assert 'request.method === "GET"' in edge
    assert "yearWeightTonnes" in edge
    assert "allWeightTonnes" in edge
    assert "tonn" in edge
    assert "latitude" in edge
    assert "longitude" in edge
    assert "localStorage" not in edge


def test_browser_client_uses_live_edge_function_for_reads_and_writes():
    script = read("ryddeaksjoner.js")
    assert "/functions/v1/" in script
    assert "method: 'GET'" in script
    assert "method: 'POST'" in script
    assert "dato: payload.action_date" in script
    assert "sted: payload.place_name" in script
    assert "tonn: payload.weight_tonnes" in script
    assert "/rest/v1/" not in script


def test_cleanup_banner_is_packaged_and_used_with_shared_hero_size():
    image = ROOT / "kystblikk-hero-ryddeaksjoner.jpg"
    page = read("ryddeaksjoner.html")
    styles = read("styles.css")
    assert image.is_file() and image.stat().st_size > 100_000
    assert "page-hero page-hero--cleanup wrap" in page
    assert "kystblikk-hero-ryddeaksjoner.jpg" in styles
    assert ".page-hero--cleanup" in styles
