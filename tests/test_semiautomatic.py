from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_manual_update_button_is_removed_from_redskapsfunn():
    index = (ROOT / "redskapsfunn.html").read_text(encoding="utf-8")

    assert 'href="oppdater.html"' not in index
    assert "Oppdater data" not in index


def test_workflow_is_triggered_by_manual_csv_upload_only():
    workflow = (ROOT / ".github" / "workflows" / "update-data.yml").read_text(encoding="utf-8")

    assert "push:" in workflow
    assert '"data/source/Kart Funnet.csv"' in workflow
    assert '--input "data/source/Kart Funnet.csv"' in workflow
    assert "--all-years" in workflow
    assert "schedule:" not in workflow
    assert "playwright install" not in workflow
    assert "method != \"local_crosstab\"" in workflow
