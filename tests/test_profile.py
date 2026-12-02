from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGES = ["index.html", "sjokart.html", "skjellsanking.html", "ryddeaksjoner.html", "redskapsfunn.html", "mine-steder.html", "profil.html", "slett-data.html"]


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def test_every_page_links_to_the_profile_from_the_header():
    for page_name in PAGES:
        page = read(page_name)
        header = page[page.index("<header"):page.index("</header>")]
        assert 'class="update-button account-link' in header, page_name
        assert 'href="profil.html"' in header, page_name
        assert 'src="konto.js?v=20261202-1"' in page, page_name


def test_profile_page_loads_pinned_supabase_with_integrity():
    page = read("profil.html")
    assert "page-hero--profil" in page
    assert 'src="https://unpkg.com/@supabase/supabase-js@2.119.0/dist/umd/supabase.js"' in page
    assert 'integrity="sha384-' in page
    for element_id in ["login-panel", "login-buttons", "profile-form", "account-card", "sign-out"]:
        assert f'id="{element_id}"' in page


def test_browser_config_holds_only_the_publishable_key():
    config = read("supabase-config.js")
    assert "sb_publishable_" in config
    assert "sb_secret_" not in config
    assert "service_role" not in config.split("*/", 1)[1]


def test_profiles_are_private_to_each_user():
    sql = read("sql/004_profiles.sql")
    assert "enable row level security" in sql
    assert sql.count("(select auth.uid()) = id") >= 3
    assert "revoke all on public.profiles from anon, authenticated" in sql
    assert "grant update (display_name, avatar_url, dive_club, home_area, bio)" in sql
    assert "after insert on auth.users" in sql


def test_data_deletion_page_explains_and_deletes_own_account_only():
    page = read("slett-data.html")
    script = read("slett-data.js")
    sql = read("sql/005_delete_my_account.sql")
    assert "Apper og nettsteder" in page
    assert 'id="delete-confirm-button"' in page
    assert 'href="slett-data.html"' in read("profil.html")
    assert "client.rpc('delete_my_account')" in script
    assert "delete from auth.users where id = v_user" in sql
    assert "grant execute on function public.delete_my_account() to authenticated" in sql
    assert "from public, anon" in sql
