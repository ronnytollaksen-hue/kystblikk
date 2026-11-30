"""End-to-end browser test for the Tableau crosstab download path.

A small local server emulates the public Tableau embedding API.  Chromium must
navigate from the initial summary story point, apply the two filters, download a
real CSV file, and parse the verified 213-row KSDK fixture.  No production files
are touched.
"""
from __future__ import annotations

import importlib.util
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "update_data.py"
FIXTURE = ROOT / "tests" / "fixtures" / "kart_funnet.csv"
CLUB = "Karmøy Sportsdykker klubb"


def load_update_module():
    spec = importlib.util.spec_from_file_location("kystblikk_browser_update", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


FAKE_TABLEAU_MODULE = r"""
export const TableauEventType = {
  FirstInteractive: 'firstinteractive',
  StoryPointSwitch: 'storypointswitch',
  TabSwitch: 'tabswitch'
};
export const CrosstabFileFormat = { CSV: 'csv' };
export const FilterUpdateType = { Replace: 'replace' };

function worksheet(name) {
  return {
    name,
    sheetType: 'worksheet',
    applied: [],
    async applyFilterAsync(field, value) { this.applied.push([field, value]); }
  };
}

class FakeTableauViz extends HTMLElement {
  constructor() {
    super();
    const summary = {
      name: 'Side 1', sheetType: 'dashboard',
      worksheets: [worksheet('Funnet redskap (kpi)'), worksheet('Funnet redskap (pie)')]
    };
    const map = {
      name: 'Reiskap i kart', sheetType: 'dashboard',
      worksheets: [worksheet('Kart Funnet')]
    };
    const story = {
      name: 'Funnet redskap kart', sheetType: 'story', storyPoints: []
    };
    const first = { caption: 'Oversikt', index: 0, containedSheet: summary, parentStory: story };
    const second = { caption: 'Reiskap i kart', index: 1, containedSheet: map, parentStory: story };
    story.storyPoints = [first, second];
    story.activeStoryPoint = first;
    story.activateStoryPointAsync = async index => {
      story.activeStoryPoint = story.storyPoints[index];
      this.dispatchEvent(new Event('storypointswitch'));
    };
    this.workbook = {
      activeSheet: story,
      publishedSheetsInfo: [],
      activateSheetAsync: async () => { throw new Error('no published fallback'); }
    };
  }

  connectedCallback() {
    setTimeout(() => this.dispatchEvent(new Event('firstinteractive')), 10);
  }

  async exportCrosstabAsync(name) {
    let blob;
    if (name === 'Kart Funnet') {
      blob = await (await fetch(new URL('/fixture', import.meta.url))).blob();
    } else {
      blob = new Blob(['label,value\nsummary,213\n'], { type: 'text/csv' });
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
}
customElements.define('tableau-viz', FakeTableauViz);
"""

FAKE_TABLEAU_MODULE_DOM_CLICK = FAKE_TABLEAU_MODULE.replace(
    """    story.storyPoints = [first, second];
    story.activeStoryPoint = first;
    story.activateStoryPointAsync = async index => {
      story.activeStoryPoint = story.storyPoints[index];
      this.dispatchEvent(new Event('storypointswitch'));
    };""",
    """    story.storyPoints = [];
    story.activeStoryPoint = first;
    this.mapStoryPoint = second;""",
).replace(
    """  connectedCallback() {
    setTimeout(() => this.dispatchEvent(new Event('firstinteractive')), 10);
  }""",
    """  connectedCallback() {
    const button = document.createElement('button');
    button.textContent = 'Reiskap i kart';
    button.addEventListener('click', () => {
      this.workbook.activeSheet.activeStoryPoint = this.mapStoryPoint;
      this.dispatchEvent(new Event('storypointswitch'));
    });
    this.appendChild(button);
    setTimeout(() => this.dispatchEvent(new Event('firstinteractive')), 10);
  }""",
)


class TableauHandler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 - BaseHTTPRequestHandler API
        if self.path == "/javascripts/api/tableau.embedding.3.latest.min.js":
            payload = self.server.tableau_module.encode("utf-8")
            content_type = "text/javascript; charset=utf-8"
        elif self.path == "/fixture":
            payload = FIXTURE.read_bytes()
            content_type = "text/csv"
        else:
            payload = b"fake tableau view"
            content_type = "text/plain"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, _format, *_args):
        return


def run_browser_test(monkeypatch, tableau_module: str):
    update = load_update_module()
    executable = Path("/opt/pw-browsers/chromium-current/chrome-linux64/chrome")
    if not executable.exists():
        pytest.skip("Chromium is not installed in this environment")
    monkeypatch.setenv("KYSTBLIKK_CHROMIUM_EXECUTABLE", str(executable))

    server = ThreadingHTTPServer(("127.0.0.1", 0), TableauHandler)
    server.tableau_module = tableau_module
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f"http://127.0.0.1:{server.server_port}/views/book/story"
        finds, diagnostics = update.browser_crosstab(url, 2026, CLUB)
    finally:
        server.shutdown()
        thread.join(timeout=5)
        server.server_close()

    return finds, diagnostics


def assert_verified_download(finds, diagnostics):
    assert len(finds) == 213
    assert len({find.id for find in finds}) == 213
    assert diagnostics["method"] == "tableau_crosstab_browser"
    assert diagnostics["worksheet"] == "Kart Funnet"
    assert diagnostics["story_point"] == "Reiskap i kart"
    assert set(diagnostics["filters"]) == {"År", "Dykkarklubb"}


def test_browser_navigates_story_api_and_downloads_verified_crosstab(monkeypatch):
    assert_verified_download(*run_browser_test(monkeypatch, FAKE_TABLEAU_MODULE))


def test_browser_clicks_story_caption_when_story_api_is_unavailable(monkeypatch):
    assert_verified_download(*run_browser_test(monkeypatch, FAKE_TABLEAU_MODULE_DOM_CLICK))
