from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_app_has_update_button_and_guided_update_page():
    index = (ROOT / "redskapsfunn.html").read_text(encoding="utf-8")
    page = (ROOT / "oppdater.html").read_text(encoding="utf-8")

    assert 'href="oppdater.html"' in index
    assert "Oppdater data" in index
    assert "Download → Crosstab → CSV" in page
    assert "kystblikk/upload/main/data/source" in page
    assert "data/source/Kart Funnet.csv" in page


def test_workflow_is_triggered_by_manual_csv_upload_only():
    workflow = (ROOT / ".github" / "workflows" / "update-data.yml").read_text(encoding="utf-8")

    assert "push:" in workflow
    assert '"data/source/Kart Funnet.csv"' in workflow
    assert '--input "data/source/Kart Funnet.csv"' in workflow
    assert "--all-years" in workflow
    assert "schedule:" not in workflow
    assert "playwright install" not in workflow
    assert "method != \"local_crosstab\"" in workflow
