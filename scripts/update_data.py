#!/usr/bin/env python3
"""Daily, defensive import of KSDK finds from Fiskeridirektoratet Tableau.

The importer never replaces valid map data when a download is malformed or
unexpectedly incomplete. It supports three source strategies, in this order:
1. An explicit KYSTBLIKK_TABLEAU_CSV_URL.
2. A Tableau view URL (explicit or discovered from the official page) through
   TableauScraper.
3. Tableau's documented .csv view endpoint.

It also parses the UTF-16 crosstab produced by Download -> Crosstab.
"""
from __future__ import annotations

import argparse
import csv
import html
import io
import json
import os
import re
import sys
import tempfile
import unicodedata
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import parse_qsl, quote, urlencode, urljoin, urlsplit, urlunsplit
from zoneinfo import ZoneInfo

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

OFFICIAL_PAGE_URL = (
    "https://www.fiskeridir.no/statistikk-tall-og-analyse/"
    "data-og-statistikk-om-turist--og-fritidsfiske/tapte-og-funne-reiskap"
)
DEFAULT_TABLEAU_VIEW_URL = (
    "https://tableau.fiskeridir.no/t/Internet/views/"
    "Funnet_Tapt_Redskap/Funnetredskapkart"
)
DEFAULT_CLUB = "Karmøy Sportsdykker klubb"
DEFAULT_STORY_POINT = "Reiskap i kart"
SOURCE_NAME = "Fritidsfiskeappen"
USER_AGENT = "Kystblikk/1.0 (+https://github.com/ronnytollaksen-hue/kystblikk)"
OSLO = ZoneInfo("Europe/Oslo")


class ImportFailure(RuntimeError):
    """A source failed validation; current published data must be preserved."""


@dataclass
class Find:
    id: str
    club: str
    found_date: str
    latitude: float
    longitude: float
    gear_type: str
    tool_type: str = ""
    trap_size: str = ""
    depth_m: float | None = None
    seabed_condition: str = ""
    seabed_landscape: str = ""
    growth: str = ""
    rope: float | None = None
    rope_connected_to_buoy: bool | None = None
    location_name: str = ""
    created: str = ""
    updated: str = ""
    source_row: dict[str, Any] = field(default_factory=dict, repr=False)

    @property
    def year(self) -> int:
        return datetime.fromisoformat(self.found_date.replace("Z", "+00:00")).year

    def to_feature(self) -> dict[str, Any]:
        gear_group = "Teine" if self.gear_type in {"Stor teine", "Liten teine", "Teine"} else self.gear_type
        props = {
            "id": self.id,
            "club": self.club,
            "dykkarklubb": self.club,
            "found_date": self.found_date,
            "foundDate": self.found_date,
            "date": self.found_date[:10],
            "year": self.year,
            "gear_type": self.gear_type,
            "type": self.gear_type,
            "category": self.gear_type,
            # Compatibility names used by the published Kystblikk app.
            "gearGroup": gear_group,
            "gearDetail": self.gear_type,
            "tool_type": self.tool_type,
            "trap_size": self.trap_size,
            "depth_m": self.depth_m,
            "depth": self.depth_m,
            "depthMeters": self.depth_m,
            "seabed_condition": self.seabed_condition,
            "seabed": self.seabed_condition,
            "seabedCondition": self.seabed_condition,
            "seabed_landscape": self.seabed_landscape,
            "seabedLandscape": self.seabed_landscape,
            "growth": self.growth,
            "rope": self.rope,
            "ropeConnectedToBuoy": self.rope_connected_to_buoy,
            "locationName": self.location_name,
            "created": self.created,
            "updated": self.updated,
            "lastUpdated": self.updated,
            "source": SOURCE_NAME,
        }
        return {
            "type": "Feature",
            "id": self.id,
            "geometry": {"type": "Point", "coordinates": [self.longitude, self.latitude]},
            "properties": props,
        }


def norm(value: Any) -> str:
    text = "" if value is None else str(value)
    text = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in text if not unicodedata.combining(ch)).casefold().strip()


def compact_key(value: Any) -> str:
    return re.sub(r"[^a-z0-9]", "", norm(value))


def parse_number(value: Any) -> float | None:
    if value is None:
        return None
    text = str(value).strip().replace("\u00a0", "").replace(" ", "")
    if not text:
        return None
    if text.count(",") == 1 and text.count(".") == 0:
        text = text.replace(",", ".")
    elif text.count(",") and text.count("."):
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    try:
        return float(text)
    except ValueError:
        return None


def parse_bool(value: Any) -> bool | None:
    text = norm(value)
    if text in {"true", "1", "yes", "ja"}:
        return True
    if text in {"false", "0", "no", "nei"}:
        return False
    return None


def parse_date(value: Any) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    candidates = (
        "%d.%m.%Y %H:%M:%S",
        "%d.%m.%Y %H:%M",
        "%d.%m.%Y",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d",
    )
    for fmt in candidates:
        try:
            dt = datetime.strptime(text, fmt)
            return dt.replace(tzinfo=OSLO).isoformat()
        except ValueError:
            pass
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=OSLO)
        return dt.isoformat()
    except ValueError:
        return ""


def gear_label(group: str, tool_type: str, trap_size: str) -> str:
    group_n, tool_n, size_n = norm(group), norm(tool_type), norm(trap_size)
    if "teine" in group_n or "lobstertrap" in tool_n:
        if size_n == "large":
            return "Stor teine"
        if size_n == "small":
            return "Liten teine"
        return "Teine"
    if "ruse" in group_n or "fykenet" in tool_n:
        return "Ruse"
    if "garn" in group_n or tool_n == "net":
        return "Garn"
    return "Annet"


def request_session() -> requests.Session:
    session = requests.Session()
    retry = Retry(
        total=4,
        connect=4,
        read=4,
        backoff_factor=1.5,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=frozenset({"GET"}),
    )
    session.mount("https://", HTTPAdapter(max_retries=retry))
    session.headers.update({"User-Agent": USER_AGENT, "Accept": "text/html,text/csv,*/*"})
    return session


def get_bytes(session: requests.Session, url: str, timeout: int = 90) -> bytes:
    response = session.get(url, timeout=timeout)
    response.raise_for_status()
    if not response.content:
        raise ImportFailure(f"Tomt svar fra {url}")
    return response.content


def clean_embedded_url(value: str, base_url: str) -> str:
    value = html.unescape(value).strip(" \'\"<>;,)")
    value = value.replace("\\/", "/").replace("\\u002F", "/").replace("\\u002f", "/")
    if value.startswith("//"):
        value = "https:" + value
    return urljoin(base_url, value)


def discover_tableau_views(page_html: str, base_url: str = OFFICIAL_PAGE_URL) -> list[str]:
    """Extract stable /views/workbook/view URLs from common Tableau embeds."""
    decoded = html.unescape(page_html).replace("\\/", "/")
    candidates: list[str] = []
    patterns = (
        r"(?:src|href|url)\s*=\s*[\"']([^\"']*tableau[^\"']*/views/[^\"']+)[\"']",
        r"https?://[^\s\"'<>]+/views/[^\s\"'<>]+",
        r"//[^\s\"'<>]*tableau[^\s\"'<>]*/views/[^\s\"'<>]+",
    )
    for pattern in patterns:
        for match in re.findall(pattern, decoded, flags=re.I):
            url = clean_embedded_url(match, base_url)
            parts = urlsplit(url)
            if "/views/" not in parts.path:
                continue
            # Remove transient bootstrap/session paths and keep normal view links.
            if "/vizql/" in parts.path or "/bootstrapSession/" in parts.path:
                continue
            query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
                     if k not in {":apiID", ":display_count", ":origin"}]
            url = urlunsplit((parts.scheme or "https", parts.netloc, parts.path.rstrip("/"), urlencode(query), ""))
            candidates.append(url)

    # Older embeds store host_url and name separately.
    host = re.search(r"host_url[^>\n]*value=[\"']([^\"']+)", decoded, flags=re.I)
    name = re.search(r"name[^>\n]*value=[\"']([^\"']+)", decoded, flags=re.I)
    if host and name:
        candidates.append(clean_embedded_url(host.group(1), base_url).rstrip("/") + "/views/" + name.group(1).lstrip("/"))

    unique: list[str] = []
    for url in candidates:
        if url not in unique:
            unique.append(url)
    return unique


def csv_candidates(view_url: str, year: int, club: str) -> list[str]:
    parts = urlsplit(view_url)
    path = parts.path.rstrip("/")
    if path.endswith(".csv"):
        base_path = path
    else:
        base_path = path + ".csv"
    original = dict(parse_qsl(parts.query, keep_blank_values=True))
    query_sets = [
        {**original, ":showVizHome": "no", "År": str(year), "Dykkarklubb": club},
        {**original, ":showVizHome": "no", "Year": str(year), "Dykkarklubb": club},
        {**original, ":showVizHome": "no"},
    ]
    # Tableau uses parameter names beginning with a literal colon. Keeping the
    # colon readable avoids servers that do not decode ``%3AshowVizHome``.
    return [
        urlunsplit((parts.scheme, parts.netloc, base_path, urlencode(q, safe=":"), ""))
        for q in query_sets
    ]


def unpack_download(data: bytes, filename: str = "") -> bytes:
    """Return a CSV payload from a Tableau browser download.

    Tableau normally returns one CSV file, but can package the result as a ZIP
    when the selected view contains more than one sheet.
    """
    if data.startswith(b"PK\x03\x04") or filename.casefold().endswith(".zip"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                names = [name for name in archive.namelist() if name.casefold().endswith((".csv", ".txt"))]
                if not names:
                    raise ImportFailure("Tableau-ZIP-filen inneholdt ingen CSV-fil")
                return archive.read(max(names, key=lambda name: archive.getinfo(name).file_size))
        except zipfile.BadZipFile as exc:
            raise ImportFailure("Tableau returnerte en ugyldig ZIP-fil") from exc
    return data


def _sheet_score(name: str) -> tuple[int, str]:
    key = compact_key(name)
    preferred = compact_key(os.getenv("KYSTBLIKK_TABLEAU_SHEET", "Funnetredskapkart"))
    if key == preferred:
        return (0, key)
    if "funnetredskapkart" in key or ("funnet" in key and "kart" in key):
        return (1, key)
    if "redskap" in key and "kart" in key:
        return (2, key)
    return (3, key)


def browser_crosstab(view_url: str, year: int, club: str) -> tuple[list[Find], dict[str, Any]]:
    """Download the worksheet crosstab through Tableau's supported API.

    The simple ``view.csv`` endpoint exports the dashboard summary, not the
    underlying map worksheet. This method performs the same crosstab export as
    Tableau's Download menu, using a short-lived headless Chromium session.
    """
    try:
        from playwright.sync_api import TimeoutError as PlaywrightTimeoutError
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise ImportFailure("Playwright er ikke installert") from exc

    parts = urlsplit(view_url)
    if parts.scheme not in {"http", "https"} or not parts.netloc or "/views/" not in parts.path:
        raise ImportFailure("Ugyldig Tableau-visningsadresse")

    clean_view = urlunsplit((parts.scheme, parts.netloc, parts.path.rstrip("/"), parts.query, ""))
    api_url = f"{parts.scheme}://{parts.netloc}/javascripts/api/tableau.embedding.3.latest.min.js"
    # Values are JSON encoded before interpolation so quotes and non-ASCII text
    # cannot break the module script.
    view_js = json.dumps(clean_view, ensure_ascii=False)
    api_js = json.dumps(api_url, ensure_ascii=False)
    page_html = f"""<!doctype html>
<html><head><meta charset=\"utf-8\"><title>Kystblikk Tableau export</title></head>
<body><div id=\"state\">Laster Tableau</div>
<script type=\"module\">
    import {{ TableauEventType, CrosstabFileFormat, FilterUpdateType }} from {api_js};
const state = document.getElementById('state');
const viz = document.createElement('tableau-viz');
viz.id = 'kystblikk-viz';
viz.src = {view_js};
viz.setAttribute('toolbar', 'hidden');
viz.setAttribute('hide-tabs', '');
viz.style.width = '1280px';
viz.style.height = '900px';

function sheetType(sheet) {{
  return String(sheet?.sheetType || '').toLowerCase();
}}

// exportCrosstabAsync accepts only worksheet names that belong to the active
// dashboard.  Passing the story or dashboard name itself is what caused the
// previous invalid-selection-sheet failure.
function collectWorksheets(sheet, output = []) {{
  if (!sheet) return output;
  const children = Array.from(sheet.worksheets || []);
  if (children.length) {{
    for (const child of children) collectWorksheets(child, output);
  }} else if (sheet.name && !sheetType(sheet).includes('story') &&
             !sheetType(sheet).includes('dashboard')) {{
    output.push(sheet.name);
  }}
  if (sheet.activeStoryPoint?.containedSheet) {{
    collectWorksheets(sheet.activeStoryPoint.containedSheet, output);
  }}
  return output;
}}

function currentStory() {{
  const active = viz.workbook.activeSheet;
  if (sheetType(active).includes('story')) return active;
  return active?.activeStoryPoint?.parentStory || null;
}}

function storyPoints() {{
  const story = currentStory();
  return Array.from(story?.storyPoints || []).map(point => ({{
    caption: String(point.caption || ''), index: point.index
  }}));
}}

function refresh() {{
  const active = viz.workbook.activeSheet;
  const published = Array.from(viz.workbook.publishedSheetsInfo || [])
    .map(info => String(info.name || '')).filter(Boolean);
  const names = [...new Set(collectWorksheets(active))];
  window.kystblikkTableau.state = {{
    activeName: String(active?.name || ''),
    activeType: sheetType(active),
    storyCaption: String(active?.activeStoryPoint?.caption || ''),
    names,
    published,
    storyPoints: storyPoints()
  }};
  state.textContent = 'Klar: ' + names.join(', ');
  return window.kystblikkTableau.state;
}}

function findWorksheet(sheet, name) {{
  if (!sheet) return null;
  for (const child of Array.from(sheet.worksheets || [])) {{
    if (child.name === name) return child;
    const nested = findWorksheet(child, name);
    if (nested) return nested;
  }}
  if (sheet.activeStoryPoint?.containedSheet) {{
    return findWorksheet(sheet.activeStoryPoint.containedSheet, name);
  }}
  return sheet.name === name && !sheetType(sheet).includes('story') &&
         !sheetType(sheet).includes('dashboard') ? sheet : null;
}}

async function applyFilters(name, year, club) {{
  const worksheet = findWorksheet(viz.workbook.activeSheet, name);
  if (!worksheet?.applyFilterAsync) return [];
  const applied = [];
  for (const field of ['År', 'Year']) {{
    try {{
      await worksheet.applyFilterAsync(field, String(year), FilterUpdateType.Replace);
      applied.push(field);
      break;
    }} catch (_) {{}}
  }}
  for (const field of ['Dykkarklubb', 'Dykkerklubb']) {{
    try {{
      await worksheet.applyFilterAsync(field, club, FilterUpdateType.Replace);
      applied.push(field);
      break;
    }} catch (_) {{}}
  }}
  return applied;
}}

async function activatePublished(name) {{
  await viz.workbook.activateSheetAsync(name);
  return refresh();
}}

async function activateStoryPoint(caption) {{
  const story = currentStory();
  const points = Array.from(story?.storyPoints || []);
  const wanted = String(caption).toLocaleLowerCase('nb-NO');
  const point = points.find(item => String(item.caption || '').toLocaleLowerCase('nb-NO') === wanted) ||
    points.find(item => String(item.caption || '').toLocaleLowerCase('nb-NO').includes(wanted));
  if (!point) return false;
  // Tableau versions expose story navigation on either the story object or the
  // point's parent.  Feature-detect both instead of assuming one server build.
  for (const owner of [story, point.parentStory]) {{
    if (owner && typeof owner.activateStoryPointAsync === 'function') {{
      await owner.activateStoryPointAsync(point.index);
      refresh();
      return true;
    }}
  }}
  return false;
}}

viz.addEventListener(TableauEventType.FirstInteractive, () => {{
  window.kystblikkTableau = {{
    ready: true,
    state: {{}},
    refresh,
    activatePublished,
    activateStoryPoint,
    applyFilters,
    exportSheet: async (name) => viz.exportCrosstabAsync(name, CrosstabFileFormat.CSV)
  }};
  refresh();
}});
for (const eventName of ['StoryPointSwitch', 'TabSwitch']) {{
  const eventType = TableauEventType[eventName];
  if (eventType) viz.addEventListener(eventType, () => refresh());
}}
window.addEventListener('error', event => {{ window.kystblikkError = String(event.message || event.error); }});
window.addEventListener('unhandledrejection', event => {{ window.kystblikkError = String(event.reason); }});
document.body.appendChild(viz);
</script></body></html>"""

    errors: list[str] = []
    with tempfile.TemporaryDirectory(prefix="kystblikk-tableau-") as temp_dir:
        with sync_playwright() as playwright:
            launch_options: dict[str, Any] = {
                "headless": True,
                "args": ["--no-sandbox", "--disable-dev-shm-usage"],
            }
            chromium_executable = os.getenv("KYSTBLIKK_CHROMIUM_EXECUTABLE", "").strip()
            if chromium_executable:
                launch_options["executable_path"] = chromium_executable
            browser = playwright.chromium.launch(**launch_options)
            context = browser.new_context(accept_downloads=True, locale="nb-NO")
            page = context.new_page()
            try:
                page.set_content(page_html, wait_until="domcontentloaded", timeout=60_000)
                page.wait_for_function(
                    "window.kystblikkTableau?.ready === true || Boolean(window.kystblikkError)",
                    timeout=150_000,
                )
                browser_error = page.evaluate("window.kystblikkError || ''")
                if browser_error:
                    raise ImportFailure(f"Tableau-visningen feilet i nettleseren: {browser_error}")
                requested = os.getenv("KYSTBLIKK_TABLEAU_SHEET", "").strip()

                def state() -> dict[str, Any]:
                    return page.evaluate("window.kystblikkTableau.refresh()") or {}

                def try_active(context_label: str) -> tuple[list[Find], dict[str, Any]] | None:
                    current = state()
                    raw_names = [str(name) for name in current.get("names", []) if str(name).strip()]
                    names = sorted(dict.fromkeys(raw_names), key=_sheet_score)
                    if requested and requested in names:
                        names.remove(requested)
                        names.insert(0, requested)
                    if not names:
                        errors.append(
                            f"{context_label}: ingen eksportbare regneark i aktiv visning "
                            f"{current.get('activeName', '')!r}"
                        )
                    for name in names:
                        try:
                            applied = page.evaluate(
                                "async args => await window.kystblikkTableau.applyFilters(args.name, args.year, args.club)",
                                {"name": name, "year": year, "club": club},
                            ) or []
                            with page.expect_download(timeout=120_000) as download_info:
                                page.evaluate(
                                    "async name => await window.kystblikkTableau.exportSheet(name)",
                                    name,
                                )
                            download = download_info.value
                            target = Path(temp_dir) / (download.suggested_filename or f"{compact_key(name)}.csv")
                            download.save_as(target)
                            payload = unpack_download(target.read_bytes(), target.name)
                            finds = parse_crosstab(payload)
                            if finds:
                                return finds, {
                                    "method": "tableau_crosstab_browser",
                                    "url": clean_view,
                                    "worksheet": name,
                                    "story_point": current.get("storyCaption") or context_label,
                                    "filters": applied,
                                    "download": download.suggested_filename,
                                }
                        except Exception as exc:
                            errors.append(f"{context_label} / {name}: {exc}")
                    return None

                result = try_active("start")
                if result:
                    return result

                story_caption = os.getenv("KYSTBLIKK_TABLEAU_STORY_POINT", DEFAULT_STORY_POINT).strip()
                navigated = False
                try:
                    navigated = bool(page.evaluate(
                        "async caption => await window.kystblikkTableau.activateStoryPoint(caption)",
                        story_caption,
                    ))
                except Exception as exc:
                    errors.append(f"story API {story_caption}: {exc}")

                # Some Tableau Server versions expose story metadata but not a
                # public activation method.  Clicking the visible story caption
                # is the same operation a user performs before Download ->
                # Crosstab, and Playwright can safely cross iframe boundaries.
                if not navigated:
                    for frame in page.frames:
                        try:
                            locator = frame.get_by_text(story_caption, exact=True)
                            for index in range(locator.count()):
                                candidate = locator.nth(index)
                                if candidate.is_visible():
                                    candidate.click(timeout=15_000, force=True)
                                    navigated = True
                                    break
                            if navigated:
                                break
                        except Exception:
                            continue
                if navigated:
                    page.wait_for_timeout(5_000)
                    result = try_active(story_caption)
                    if result:
                        return result
                else:
                    errors.append(f"Fant ikke story-punktet {story_caption!r}")

                # Last fallback: activate another published view in the same
                # workbook when the publisher exposed the map as its own tab.
                current = state()
                published = [str(name) for name in current.get("published", []) if str(name).strip()]
                for published_name in sorted(dict.fromkeys(published), key=_sheet_score):
                    if published_name == current.get("activeName"):
                        continue
                    key = compact_key(published_name)
                    if "kart" not in key and "reiskap" not in key and "redskap" not in key:
                        continue
                    try:
                        page.evaluate(
                            "async name => await window.kystblikkTableau.activatePublished(name)",
                            published_name,
                        )
                        page.wait_for_timeout(3_000)
                        result = try_active(f"publisert visning {published_name}")
                        if result:
                            return result
                    except Exception as exc:
                        errors.append(f"publisert visning {published_name}: {exc}")
            except PlaywrightTimeoutError as exc:
                errors.append(f"Tableau ble ikke klar innen tidsgrensen: {exc}")
            finally:
                context.close()
                browser.close()

    detail = " | ".join(errors[-6:]) if errors else "ingen nedlasting startet"
    raise ImportFailure("Crosstab-nedlasting i nettleser feilet. " + detail)


def decode_delimited(data: bytes) -> tuple[list[list[str]], str]:
    encodings = ["utf-16"] if data.startswith((b"\xff\xfe", b"\xfe\xff")) else ["utf-8-sig", "utf-16", "cp1252"]
    last_error: Exception | None = None
    for encoding in encodings:
        try:
            text = data.decode(encoding)
            sample = text[:10000]
            delimiter = "\t" if sample.count("\t") >= max(sample.count(";"), sample.count(",")) else ";"
            rows = list(csv.reader(io.StringIO(text), delimiter=delimiter))
            if rows:
                return rows, encoding
        except (UnicodeError, csv.Error) as exc:
            last_error = exc
    raise ImportFailure(f"Klarte ikke å lese CSV/crosstab: {last_error}")


def find_header(rows: list[list[str]]) -> int:
    for i, row in enumerate(rows[:30]):
        keys = {compact_key(cell) for cell in row}
        if "id" in keys and ({"dykkarklubb", "founddate"} & keys):
            return i
    raise ImportFailure("Filen mangler forventede felt som ID, Dykkarklubb og FoundDate")


def row_dict(headers: list[str], row: list[str]) -> dict[str, str]:
    result: dict[str, str] = {}
    for i, header in enumerate(headers):
        key = compact_key(header)
        if key and key not in result and i < len(row):
            result[key] = row[i].strip()
    return result


def getv(item: dict[str, Any], *aliases: str) -> Any:
    normalized = {compact_key(k): v for k, v in item.items()}
    for alias in aliases:
        key = compact_key(alias)
        if key in normalized and str(normalized[key]).strip() not in {"", "nan", "None"}:
            return normalized[key]
    # TableauScraper often appends -value or aggregation markers.
    for alias in aliases:
        target = compact_key(alias)
        for key, value in normalized.items():
            if target and target in key and str(value).strip() not in {"", "nan", "None"}:
                return value
    return ""


def build_find(item: dict[str, Any], measures: dict[str, Any] | None = None,
               exact_lat: Any = "", exact_lon: Any = "") -> Find | None:
    measures = measures or {}
    identity = str(getv(item, "ID", "Gear ID", "Reiskap ID")).strip()
    club = str(getv(item, "Dykkarklubb", "Dykkerklubb", "Club")).strip()
    found = parse_date(getv(item, "FoundDate", "Found Date", "Funndato", "Dato"))
    lat = parse_number(exact_lat or getv(item, "Latitude", "Latitude (generated)", "Breddegrad"))
    lon = parse_number(exact_lon or getv(item, "Longitude", "Longitude (generated)", "Lengdegrad"))
    if not identity or not found or lat is None or lon is None:
        return None
    tool = str(getv(item, "ToolType", "Tool Type", "Redskapstype")).strip()
    size = str(getv(item, "LobsterTrapSizeType", "Lobster Trap Size Type", "Teinestørrelse")).strip()
    group = str(getv(item, "Redskap (group)", "Redskap  (group)", "Redskap", "Gear group")).strip()
    depth = parse_number(measures.get("depth") or getv(item, "Depth", "Dybde"))
    rope = parse_number(measures.get("rope") or getv(item, "Rope", "Tau"))
    return Find(
        id=identity,
        club=club,
        found_date=found,
        latitude=lat,
        longitude=lon,
        gear_type=gear_label(group, tool, size),
        tool_type=tool,
        trap_size=size,
        depth_m=depth,
        seabed_condition=str(getv(item, "SeaBedConditionsType", "Sea Bed Conditions Type", "Bunnforhold")).strip(),
        seabed_landscape=str(getv(item, "SeaBedLandscapeType", "Sea Bed Landscape Type", "Bunnlandskap")).strip(),
        growth=str(getv(item, "GrowthType", "Growth Type", "Begroing")).strip(),
        rope=rope,
        rope_connected_to_buoy=parse_bool(getv(item, "RopeConnectedToBuoy", "Rope Connected To Buoy")),
        location_name=str(getv(item, "LocationName", "Location Name", "Stedsnavn")).strip(),
        created=parse_date(getv(item, "Created", "Opprettet")),
        updated=parse_date(getv(item, "LastUpdated", "Last Updated", "Oppdatert")),
        source_row=item,
    )


def parse_crosstab(data: bytes) -> list[Find]:
    rows, _encoding = decode_delimited(data)
    header_i = find_header(rows)
    headers = rows[header_i]
    header_map = {compact_key(v): i for i, v in enumerate(headers) if v.strip()}
    id_i = header_map["id"]
    measure_i = id_i + 1 if id_i + 1 < len(headers) and not headers[id_i + 1].strip() else None
    top_headers = rows[header_i - 1] if header_i > 0 else []

    grouped: dict[str, dict[str, Any]] = {}
    for row in rows[header_i + 1:]:
        item = row_dict(headers, row)
        identity = str(getv(item, "ID")).strip()
        if not identity:
            continue
        entry = grouped.setdefault(identity, {"item": item, "measures": {}, "lat": "", "lon": ""})
        entry["item"].update({k: v for k, v in item.items() if v})
        if measure_i is None or measure_i >= len(row):
            continue
        measure = compact_key(row[measure_i])
        value = ""
        value_i: int | None = None
        for i in range(measure_i + 1, len(row)):
            if row[i].strip():
                value, value_i = row[i].strip(), i
                break
        if measure and value:
            entry["measures"][measure] = value
        if value_i is not None:
            # The KSDK map crosstab has exact latitude in the first column and
            # exact longitude in the second header row at the mark's column.
            if row and parse_number(row[0]) is not None:
                entry["lat"] = row[0]
            if value_i < len(headers) and parse_number(headers[value_i]) is not None:
                entry["lon"] = headers[value_i]
            elif value_i < len(top_headers) and parse_number(top_headers[value_i]) is not None:
                entry["lon"] = top_headers[value_i]

    finds: list[Find] = []
    for entry in grouped.values():
        measures = entry["measures"]
        lat = entry["lat"] or measures.get("latitude", "")
        lon = entry["lon"] or measures.get("longitude", "")
        found = build_find(entry["item"], measures, lat, lon)
        if found:
            finds.append(found)
    return finds


def dataframe_finds(frame: Any) -> list[Find]:
    records = frame.to_dict(orient="records")
    finds: list[Find] = []
    for item in records:
        found = build_find(item)
        if found:
            finds.append(found)
    return finds


def scrape_tableau(view_url: str) -> tuple[list[Find], dict[str, Any]]:
    try:
        from tableauscraper import TableauScraper as TS
    except ImportError as exc:
        raise ImportFailure("TableauScraper er ikke installert") from exc

    ts = TS()
    # Supplying the embed parameters explicitly is required by newer Tableau
    # Server releases; without them the URL can return the normal landing page
    # instead of the bootstrap configuration.
    ts.loads(view_url, params={":embed": "y", ":showVizHome": "no"})
    workbook = ts.getWorkbook()
    diagnostics: list[dict[str, Any]] = []
    best: list[Find] = []
    best_name = ""

    def inspect(candidate: Any, context: str) -> None:
        nonlocal best, best_name
        for worksheet in getattr(candidate, "worksheets", []):
            frame = worksheet.data
            columns = [str(col) for col in getattr(frame, "columns", [])]
            parsed = dataframe_finds(frame)
            label = f"{context} / {worksheet.name}" if context else worksheet.name
            diagnostics.append({"name": label, "rows": len(frame), "columns": columns[:40], "parsed": len(parsed)})
            if len(parsed) > len(best):
                best, best_name = parsed, label

    inspect(workbook, "start")

    # The official dashboard is a Tableau story with tabs such as
    # "Oversikt", "Reiskap i kart" and "Funne reiskap". The point data is
    # normally available only after opening the map story point.
    try:
        story_info = workbook.getStoryPoints() or {}
        nested = story_info.get("storyPoints", []) if isinstance(story_info, dict) else []
        points: list[dict[str, Any]] = []
        for group in nested:
            if isinstance(group, list):
                points.extend(point for point in group if isinstance(point, dict))
            elif isinstance(group, dict):
                points.append(group)
        points.sort(key=lambda point: (0 if "reiskapikart" in compact_key(point.get("storyPointCaption", "")) else 1))
        # Inspect the map tab first, then other tabs only if no detailed rows
        # were found. This limits requests to Tableau.
        for point in points:
            caption = str(point.get("storyPointCaption", "")).strip()
            if best and "reiskapikart" not in compact_key(caption):
                continue
            point_id = point.get("storyPointId")
            if point_id is None:
                continue
            try:
                story_workbook = workbook.goToStoryPoint(storyPointId=int(point_id))
                inspect(story_workbook, caption or f"story {point_id}")
            except Exception as exc:
                diagnostics.append({"name": caption or f"story {point_id}", "error": str(exc)})
    except Exception as exc:
        diagnostics.append({"name": "story points", "error": str(exc)})

    if not best:
        names = ", ".join(item["name"] for item in diagnostics)
        raise ImportFailure(f"Ingen Tableau-ark inneholdt ID, dato og koordinater. Ark: {names}")
    return best, {"worksheet": best_name, "worksheets": diagnostics}


def dedupe_filter_validate(finds: Iterable[Find], club: str, year: int,
                           previous_count: int = 0, previous_years: set[int] | None = None) -> list[Find]:
    club_key = norm(club)
    unique: dict[str, Find] = {}
    for find in finds:
        if norm(find.club) != club_key or find.year != year:
            continue
        if not (55.0 <= find.latitude <= 72.5 and 3.0 <= find.longitude <= 32.0):
            continue
        unique[find.id] = find
    result = sorted(unique.values(), key=lambda item: (item.found_date, item.id), reverse=True)

    previous_years = previous_years or set()
    same_year_baseline = year in previous_years
    allow_shrink = os.getenv("KYSTBLIKK_ALLOW_SHRINK", "").strip() == "1"
    if same_year_baseline and previous_count and not allow_shrink:
        # Findings are historical cleanup records.  A normal daily refresh may
        # add records, but must never silently remove already published records.
        # A verified upstream correction can still be accepted explicitly with
        # KYSTBLIKK_ALLOW_SHRINK=1.
        minimum = previous_count
        if len(result) < minimum:
            raise ImportFailure(
                f"Kilden ga bare {len(result)} funn mot {previous_count} publiserte for {year}; "
                f"grensen er {minimum}. Eksisterende data beholdes."
            )
    return result


def dedupe_all_years_validate(finds: Iterable[Find], club: str,
                              previous_counts: Counter[int] | None = None) -> list[Find]:
    """Keep every valid KSDK year while protecting each published year from data loss."""
    club_key = norm(club)
    unique: dict[str, Find] = {}
    for find in finds:
        if norm(find.club) != club_key:
            continue
        if not (55.0 <= find.latitude <= 72.5 and 3.0 <= find.longitude <= 32.0):
            continue
        unique[find.id] = find

    result = sorted(unique.values(), key=lambda item: (item.found_date, item.id), reverse=True)
    counts = Counter(find.year for find in result)
    previous_counts = previous_counts or Counter()
    allow_shrink = os.getenv("KYSTBLIKK_ALLOW_SHRINK", "").strip() == "1"
    if not allow_shrink:
        for published_year, published_count in previous_counts.items():
            if counts[published_year] < published_count:
                raise ImportFailure(
                    f"Kilden ga bare {counts[published_year]} funn mot {published_count} publiserte for "
                    f"{published_year}. Eksisterende data beholdes."
                )
    return result


def read_previous(path: Path) -> tuple[int, set[int]]:
    if not path.exists():
        return 0, set()
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        features = doc.get("features", [])
        years = set()
        for feature in features:
            props = feature.get("properties", {})
            year = props.get("year")
            if not year:
                date = props.get("found_date") or props.get("foundDate") or props.get("date")
                try:
                    year = datetime.fromisoformat(str(date).replace("Z", "+00:00")).year
                except (TypeError, ValueError):
                    year = None
            if year:
                years.add(int(year))
        return len(features), years
    except (OSError, ValueError, TypeError):
        return 0, set()


def read_previous_year_counts(path: Path) -> Counter[int]:
    if not path.exists():
        return Counter()
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        counts: Counter[int] = Counter()
        for feature in doc.get("features", []):
            props = feature.get("properties", {})
            year = props.get("year")
            if not year:
                date = props.get("found_date") or props.get("foundDate") or props.get("date")
                try:
                    year = datetime.fromisoformat(str(date).replace("Z", "+00:00")).year
                except (TypeError, ValueError):
                    year = None
            if year:
                counts[int(year)] += 1
        return counts
    except (OSError, ValueError, TypeError):
        return Counter()


def atomic_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=False) + "\n"
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        handle.write(text)
        temp_name = handle.name
    Path(temp_name).replace(path)


def source_from_network(session: requests.Session, year: int, club: str,
                        page_url: str) -> tuple[list[Find], dict[str, Any]]:
    errors: list[str] = []
    explicit_csv = os.getenv("KYSTBLIKK_TABLEAU_CSV_URL", "").strip()
    if explicit_csv:
        try:
            finds = parse_crosstab(get_bytes(session, explicit_csv))
            if finds:
                return finds, {"method": "explicit_csv", "url": explicit_csv}
        except Exception as exc:  # continue to automatic discovery
            errors.append(f"explicit_csv: {exc}")

    views: list[str] = []
    explicit_view = os.getenv("KYSTBLIKK_TABLEAU_VIEW_URL", "").strip()
    if explicit_view:
        views.append(explicit_view)
    # This is the current stable worksheet behind the official page. Keep it as
    # a known starting point while still discovering future replacements.
    views.append(DEFAULT_TABLEAU_VIEW_URL)
    try:
        page = get_bytes(session, page_url).decode("utf-8", errors="replace")
        views.extend(discover_tableau_views(page, page_url))
    except Exception as exc:
        errors.append(f"discover: {exc}")

    views = list(dict.fromkeys(views))
    for view in views:
        try:
            finds, diagnostics = browser_crosstab(view, year, club)
            if finds:
                return finds, diagnostics
        except Exception as exc:
            errors.append(f"tableau_crosstab_browser {view}: {exc}")
        try:
            finds, diagnostics = scrape_tableau(view)
            if finds:
                return finds, {"method": "tableau_bootstrap", "url": view, **diagnostics}
        except Exception as exc:
            errors.append(f"tableau_bootstrap {view}: {exc}")
        for candidate in csv_candidates(view, year, club):
            try:
                finds = parse_crosstab(get_bytes(session, candidate))
                if finds:
                    return finds, {"method": "discovered_csv", "url": candidate}
            except Exception as exc:
                errors.append(f"csv {candidate}: {exc}")

    detail = " | ".join(errors[-8:]) if errors else "ingen Tableau-visning funnet i nettsiden"
    raise ImportFailure("Automatisk kilde ga ingen gyldige kartdata. " + detail)


def public_source_url(value: Any) -> str:
    """Remove filters, tickets and other query secrets before publishing status."""
    text = str(value or "").strip()
    if not text:
        return ""
    parts = urlsplit(text)
    if parts.scheme in {"http", "https"} and parts.netloc:
        return urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))
    return Path(text).name


def make_status(existing: dict[str, Any], *, now: str, year: int, club: str,
                count: int, source: dict[str, Any], categories: Counter[str],
                 latest_found_date: str = "", total_count: int | None = None,
                 year_counts: Counter[int] | None = None) -> dict[str, Any]:
    total_count = count if total_count is None else total_count
    year_counts = year_counts or Counter({year: count})
    status = dict(existing)
    status["generated_at"] = now
    status["feature_count"] = total_count
    status["year"] = year
    status["club"] = club
    status["current_year"] = year
    status["current_year_count"] = count
    status["latest_found_date"] = latest_found_date
    status["year_counts"] = {str(item_year): year_counts[item_year] for item_year in sorted(year_counts)}
    status["gear_detail_counts_current_year"] = dict(categories)
    grouped_categories: Counter[str] = Counter()
    for label, value in categories.items():
        grouped_categories["Teine" if label in {"Stor teine", "Liten teine", "Teine"} else label] += value
    status["gear_counts_current_year"] = dict(grouped_categories)
    sources = dict(status.get("sources") or {})
    sources["club_reports"] = {
        "status": "ok",
        "count": total_count,
        "club": club,
        "year": year,
        "year_counts": {str(item_year): year_counts[item_year] for item_year in sorted(year_counts)},
        "categories": dict(categories),
        "source": SOURCE_NAME,
        "method": source.get("method"),
        "url": public_source_url(source.get("url")),
        "worksheet": source.get("worksheet"),
        "story_point": source.get("story_point"),
        "filters": source.get("filters") or [],
        "checked_at": now,
    }
    status["sources"] = sources
    return status


def run(args: argparse.Namespace) -> int:
    now_dt = datetime.now(timezone.utc)
    year = args.year or datetime.now(OSLO).year
    geo_path, status_path = Path(args.output), Path(args.status)
    previous_count, previous_years = read_previous(geo_path)
    previous_year_counts = read_previous_year_counts(geo_path)

    if args.input:
        raw_finds = parse_crosstab(Path(args.input).read_bytes())
        source = {"method": "local_crosstab", "url": str(Path(args.input).name)}
    else:
        raw_finds, source = source_from_network(request_session(), year, args.club, args.page_url)

    if args.all_years:
        finds = dedupe_all_years_validate(raw_finds, args.club, previous_year_counts)
    else:
        finds = dedupe_filter_validate(raw_finds, args.club, year, previous_count, previous_years)
    # A successful non-empty source can legitimately yield zero in a new year.
    if not raw_finds:
        raise ImportFailure("Kilden inneholdt ingen lesbare registreringer")

    geojson = {
        "type": "FeatureCollection",
        "name": "KSDK funn",
        "generated_at": now_dt.isoformat(),
        "year": year,
        "years": sorted({find.year for find in finds}),
        "source": SOURCE_NAME,
        "features": [find.to_feature() for find in finds],
    }
    existing_status: dict[str, Any] = {}
    if status_path.exists():
        try:
            existing_status = json.loads(status_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            pass
    current_year_finds = [find for find in finds if find.year == year]
    categories = Counter(find.gear_type for find in current_year_finds)
    year_counts = Counter(find.year for find in finds)
    status = make_status(
        existing_status,
        now=now_dt.isoformat(),
        year=year,
        club=args.club,
        count=len(current_year_finds),
        source=source,
        categories=categories,
        latest_found_date=max((find.found_date for find in finds), default=""),
        total_count=len(finds),
        year_counts=year_counts,
    )
    atomic_json(geo_path, geojson)
    atomic_json(status_path, status)
    print(json.dumps({
        "status": "ok",
        "year": year,
        "club": args.club,
        "count": len(finds),
        "current_year_count": len(current_year_finds),
        "year_counts": {str(item_year): year_counts[item_year] for item_year in sorted(year_counts)},
        "categories": dict(categories),
        "method": source.get("method"),
        "output": str(geo_path),
    }, ensure_ascii=False))
    return 0


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(description=__doc__)
    result.add_argument("--input", help="Lokal UTF-16/UTF-8 Tableau-crosstab for kontroll eller reservekjøring")
    result.add_argument("--output", default="data/gear.geojson", help="GeoJSON som appen leser")
    result.add_argument("--status", default="data/status.json", help="Statusfil som appen/arbeidsflyten leser")
    result.add_argument("--club", default=os.getenv("KYSTBLIKK_CLUB", DEFAULT_CLUB))
    result.add_argument("--year", type=int, default=None, help="Standard er inneværende år i Norge")
    result.add_argument(
        "--all-years",
        action="store_true",
        help="Behold alle funnår i kartet; --year styrer fortsatt hvilket år som vises i årstallet",
    )
    result.add_argument("--page-url", default=OFFICIAL_PAGE_URL)
    return result


if __name__ == "__main__":
    try:
        raise SystemExit(run(parser().parse_args()))
    except ImportFailure as exc:
        print(f"DATAIMPORT FEILET: {exc}", file=sys.stderr)
        raise SystemExit(2)
