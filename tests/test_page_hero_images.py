import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


PAGE_HEROES = {
    "index.html": "page-hero--dykk",
    "sjokart.html": "page-hero--sjokart",
    "skjellsanking.html": "page-hero--skjellsanking",
    "ryddeaksjoner.html": "page-hero--cleanup",
    "redskapsfunn.html": "page-hero--redskapsfunn",
    "mine-steder.html": "page-hero--mine-steder",
    "oppdater.html": "page-hero--update",
}


HERO_IMAGES = {
    "kystblikk-hero-underwater.jpg",
    "kystblikk-hero-sjokart.jpg",
    "kystblikk-hero-skjellsanking.jpg",
    "kystblikk-hero-redskapsfunn.jpg",
    "kystblikk-hero-mine-steder.jpg",
    "kystblikk-hero-ryddeaksjoner.jpg",
}


def test_every_page_uses_the_shared_responsive_hero():
    for filename, page_class in PAGE_HEROES.items():
        html = (ROOT / filename).read_text(encoding="utf-8")
        assert "page-hero" in html
        assert page_class in html
        assert "styles.css?v=20261201-17" in html


def test_all_hero_images_are_packaged_and_nonempty():
    for filename in HERO_IMAGES:
        image = ROOT / filename
        assert image.is_file()
        assert image.stat().st_size > 100_000


def test_styles_reference_every_hero_image():
    css = (ROOT / "styles.css").read_text(encoding="utf-8")
    for filename in HERO_IMAGES:
        assert filename in css
    assert "min-height: 330px" in css
    assert "min-height: 210px" in css


def test_desktop_heroes_keep_the_same_centered_width_as_main_content():
    css = (ROOT / "styles.css").read_text(encoding="utf-8")
    hero_rule = re.search(r"\.page-hero\s*\{(?P<body>.*?)\n\}", css, re.S)
    assert hero_rule
    assert "width: 100%" not in hero_rule.group("body")
    assert ".wrap { width: min(1160px, calc(100% - 32px)); margin-inline: auto; }" in css

    for filename in ("index.html", "sjokart.html", "skjellsanking.html", "ryddeaksjoner.html", "redskapsfunn.html", "mine-steder.html"):
        html = (ROOT / filename).read_text(encoding="utf-8")
        hero_tag = re.search(r"<section[^>]*page-hero[^>]*>", html)
        assert hero_tag and "wrap" in hero_tag.group(0)

    update_html = (ROOT / "oppdater.html").read_text(encoding="utf-8")
    assert '<main class="update-page wrap">' in update_html


def test_redskapsfunn_uses_the_lifting_image_instead_of_old_inline_art():
    html = (ROOT / "redskapsfunn.html").read_text(encoding="utf-8")
    assert "page-hero--redskapsfunn" in html
    assert "diver-art" not in html