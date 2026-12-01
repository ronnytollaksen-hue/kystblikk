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
    assert "enabled: false" in config
    assert "CLEANUP_PIN" not in config
    assert "service_role" not in config.lower().replace("service_role key", "")
    assert "credentials: 'omit'" in script


def test_database_hides_raw_rows_and_exposes_only_tonnage_summary():
    sql = read("supabase/cleanup_actions.sql")
    assert "alter table public.cleanup_actions enable row level security" in sql
    assert "revoke all on public.cleanup_actions from anon, authenticated" in sql
    assert "grant execute on function public.cleanup_public_summary() to anon, authenticated" in sql
    assert "total_weight_tonnes" in sql
    assert "weight_kg" not in sql
    assert "waste_type" not in sql
    assert "cleanup_pin_attempts" in sql
    assert "latitude double precision" in sql
    assert "longitude double precision" in sql
    assert "cleanup_public_actions()" in sql
    assert "grant execute on function public.cleanup_public_actions() to anon, authenticated" in sql
    assert ">= 5" in sql
    assert "interval '15 minutes'" in sql


def test_edge_function_keeps_pin_server_side_and_enforces_lock_and_origin():
    edge = read("supabase/functions/register-cleanup-action/index.ts")
    assert "Deno.env.get('CLEANUP_PIN')" in edge
    assert "Deno.env.get('PIN_PEPPER')" in edge
    assert "Deno.env.get('ALLOWED_ORIGIN')" in edge
    assert "constantTimeEqual" in edge
    assert "cleanup_record_pin_failure" in edge
    assert "cleanup_pin_status" in edge
    assert "Retry-After" in edge
    assert "weight_tonnes" in edge
    assert "latitude" in edge
    assert "longitude" in edge
    assert "localStorage" not in edge


def test_cleanup_banner_is_packaged_and_used_with_shared_hero_size():
    image = ROOT / "kystblikk-hero-ryddeaksjoner.jpg"
    page = read("ryddeaksjoner.html")
    styles = read("styles.css")
    assert image.is_file() and image.stat().st_size > 100_000
    assert "page-hero page-hero--cleanup wrap" in page
    assert "kystblikk-hero-ryddeaksjoner.jpg" in styles
    assert ".page-hero--cleanup" in styles
