#!/usr/bin/env python3
"""Safe full-data importer for Fiskeridirektoratet's Tableau view "Funne reiskap".

The downloader deliberately leaves Tableau filters at År=Alle and Månad=Alle,
then downloads the *Full Data* CSV. Filtering by club and calendar year happens
locally. Every KSDK finding is deduplicated by source ID. A database promotion is
one transaction and never deletes historical rows.

Dry-run is the default. No database write is possible without --commit.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import re
import sys
import time
import unicodedata
from collections import Counter
from dataclasses import asdict, dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urljoin

import pandas as pd
import requests

PAGE_URL = (
    "https://www.fiskeridir.no/statistikk-tall-og-analyse/"
    "data-og-statistikk-om-turist--og-fritidsfiske/tapte-og-funne-reiskap"
)
CLUB_CANONICAL = "Karmøy Sportsdykkerklubb"
CATEGORY_KEYS = ("small_pots", "large_pots", "lines", "nets", "fyke_nets", "other")

FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "source_id": (
        "id", "unik id", "unique id", "funn id", "funnid", "registrering id",
        "registreringsid", "redskap id", "reiskap id", "objectid", "globalid",
    ),
    "found_date": (
        "dato", "funndato", "funn dato", "registreringsdato", "registrert dato",
        "dato funnet", "dato funne", "created date", "date",
    ),
    "club_name": ("dykkarklubb", "dykkerklubb", "klubb", "club"),
    "gear_type": (
        "reiskap", "redskap", "reiskapstype", "redskapstype", "type reiskap",
        "type redskap", "gear type",
    ),
    "latitude": ("breddegrad", "latitude", "lat", "y", "nord"),
    "longitude": ("lengdegrad", "longitude", "lon", "lng", "x", "øst", "ost"),
}

OPTIONAL_FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "quantity": ("antall", "mengde", "quantity", "number", "tal", "tall"),
}

CATEGORY_ALIASES: dict[str, tuple[str, ...]] = {
    "small_pots": ("liten teine", "små teiner", "sma teiner"),
    "large_pots": ("stor teine", "store teiner"),
    "lines": ("line", "liner"),
    "nets": ("garn",),
    "fyke_nets": ("ruse", "ruser"),
    "other": ("anna", "annet", "andre", "other"),
}


class ImportSafetyError(RuntimeError):
    """Raised when the source file cannot be proven safe to import."""


@dataclass(frozen=True)
class Finding:
    source_id: str
    found_date: str
    found_year: int
    club_name: str
    gear_type: str
    category: str
    quantity: int
    latitude: float
    longitude: float
    raw_payload: dict[str, Any]


@dataclass(frozen=True)
class ImportSummary:
    full_file_rows: int
    ksdk_unique_history: int
    ksdk_historical_items: int
    ksdk_current_year_items: int
    current_year: int
    duplicate_source_ids_removed: int
    category_counts: dict[str, int]


def normalize_text(value: Any) -> str:
    text = "" if value is None else str(value)
    text = unicodedata.normalize("NFKC", text).casefold().replace("\xa0", " ")
    return re.sub(r"[^0-9a-zæøå]+", " ", text).strip()


def compact(value: Any) -> str:
    return normalize_text(value).replace(" ", "")


def parse_coordinate(value: Any, name: str) -> float:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        raise ImportSafetyError(f"Missing {name}")
    text = unicodedata.normalize("NFKC", str(value)).replace("\xa0", " ").strip()
    text = text.replace(" ", "").replace(",", ".")
    try:
        number = float(text)
    except ValueError as exc:
        raise ImportSafetyError(f"Invalid {name}: {value!r}") from exc
    if name == "latitude" and not -90 <= number <= 90:
        raise ImportSafetyError(f"Latitude out of range: {number}")
    if name == "longitude" and not -180 <= number <= 180:
        raise ImportSafetyError(f"Longitude out of range: {number}")
    return number


def parse_date(value: Any) -> date:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        raise ImportSafetyError("Missing finding date")
    if isinstance(value, (datetime, pd.Timestamp)):
        return value.date()
    if isinstance(value, date):
        return value
    text = unicodedata.normalize("NFKC", str(value)).strip()
    for dayfirst in (True, False):
        parsed = pd.to_datetime(text, errors="coerce", dayfirst=dayfirst)
        if not pd.isna(parsed):
            return parsed.date()
    raise ImportSafetyError(f"Invalid finding date: {value!r}")


def read_full_data(path: Path) -> pd.DataFrame:
    if not path.exists() or path.stat().st_size < 50:
        raise ImportSafetyError(f"Full-data file is missing or unexpectedly small: {path}")
    if path.suffix.casefold() in {".xlsx", ".xls"}:
        frames = pd.read_excel(path, sheet_name=None, dtype=object)
        if not frames:
            raise ImportSafetyError("Workbook has no worksheets")
        return max(frames.values(), key=len)
    raw = path.read_bytes()
    text = None
    for encoding in ("utf-8-sig", "utf-16", "cp1252", "latin-1"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise ImportSafetyError("Unable to decode the downloaded full-data file")
    try:
        delimiter = csv.Sniffer().sniff(text[:16384], delimiters=";,\t,").delimiter
    except csv.Error:
        delimiter = ";" if text[:16384].count(";") >= text[:16384].count(",") else ","
    return pd.read_csv(io.StringIO(text), sep=delimiter, dtype=object, keep_default_na=False)


def resolve_fields(columns: Iterable[Any]) -> dict[str, str]:
    normalized_to_original: dict[str, str] = {}
    for column in columns:
        normalized_to_original.setdefault(normalize_text(column), str(column))
    resolved: dict[str, str] = {}
    for field, aliases in FIELD_ALIASES.items():
        for alias in aliases:
            original = normalized_to_original.get(normalize_text(alias))
            if original is not None:
                resolved[field] = original
                break
    missing = [field for field in FIELD_ALIASES if field not in resolved]
    if missing:
        visible = ", ".join(map(str, columns))
        raise ImportSafetyError(
            "Full Data is missing required fields " + ", ".join(missing) + f". Received columns: {visible}"
        )
    if len(set(resolved.values())) != len(resolved):
        raise ImportSafetyError(f"One source column matched multiple required fields: {resolved}")
    for field, aliases in OPTIONAL_FIELD_ALIASES.items():
        for alias in aliases:
            original = normalized_to_original.get(normalize_text(alias))
            if original is not None:
                resolved[field] = original
                break
    return resolved


def parse_quantity(value: Any) -> int:
    if value is None or (isinstance(value, float) and pd.isna(value)) or str(value).strip() == "":
        return 1
    text = unicodedata.normalize("NFKC", str(value)).replace("\xa0", " ").strip()
    text = text.replace(" ", "").replace(",", ".")
    try:
        number = float(text)
    except ValueError as exc:
        raise ImportSafetyError(f"Invalid quantity: {value!r}") from exc
    if not number.is_integer() or number < 1:
        raise ImportSafetyError(f"Quantity must be a positive integer: {value!r}")
    return int(number)


def classify_gear(value: Any) -> str:
    normalized = normalize_text(value)
    for category, aliases in CATEGORY_ALIASES.items():
        if normalized in {normalize_text(alias) for alias in aliases}:
            return category
    raise ImportSafetyError(f"Unknown KSDK gear type {value!r}; import stopped for manual review")


def json_safe_value(value: Any) -> Any:
    if value is None or (not isinstance(value, (list, dict)) and pd.isna(value)):
        return None
    if isinstance(value, (datetime, date, pd.Timestamp)):
        return value.isoformat()
    if hasattr(value, "item"):
        try:
            return value.item()
        except (ValueError, AttributeError):
            pass
    if isinstance(value, (str, int, float, bool, list, dict)):
        return value
    return str(value)


def extract_ksdk_findings(frame: pd.DataFrame) -> tuple[list[Finding], int]:
    if frame.empty:
        raise ImportSafetyError("Downloaded Full Data contains no rows")
    fields = resolve_fields(frame.columns)
    target_club = compact(CLUB_CANONICAL)
    by_id: dict[str, Finding] = {}
    duplicate_count = 0
    for _, row in frame.iterrows():
        if compact(row[fields["club_name"]]) != target_club:
            continue
        source_id = str(row[fields["source_id"]]).strip()
        if not source_id:
            raise ImportSafetyError("A KSDK row has no unique source ID")
        found = parse_date(row[fields["found_date"]])
        gear_type = str(row[fields["gear_type"]]).strip()
        raw = {str(column): json_safe_value(value) for column, value in row.to_dict().items()}
        finding = Finding(
            source_id=source_id,
            found_date=found.isoformat(),
            found_year=found.year,
            club_name=CLUB_CANONICAL,
            gear_type=gear_type,
            category=classify_gear(gear_type),
            quantity=parse_quantity(row[fields["quantity"]]) if "quantity" in fields else 1,
            latitude=parse_coordinate(row[fields["latitude"]], "latitude"),
            longitude=parse_coordinate(row[fields["longitude"]], "longitude"),
            raw_payload=raw,
        )
        existing = by_id.get(source_id)
        if existing:
            duplicate_count += 1
            if existing != finding:
                raise ImportSafetyError(f"Source ID {source_id!r} occurs with conflicting data")
            continue
        by_id[source_id] = finding
    if not by_id:
        raise ImportSafetyError("No rows matched Karmøy Sportsdykkerklubb")
    return sorted(by_id.values(), key=lambda item: (item.found_date, item.source_id)), duplicate_count


def summarize(frame: pd.DataFrame, findings: list[Finding], duplicates: int, current_year: int) -> ImportSummary:
    category_counts: Counter[str] = Counter()
    for item in findings:
        category_counts[item.category] += item.quantity
    return ImportSummary(
        full_file_rows=len(frame),
        ksdk_unique_history=len(findings),
        ksdk_historical_items=sum(item.quantity for item in findings),
        ksdk_current_year_items=sum(item.quantity for item in findings if item.found_year == current_year),
        current_year=current_year,
        duplicate_source_ids_removed=duplicates,
        category_counts={key: int(category_counts.get(key, 0)) for key in CATEGORY_KEYS},
    )


def load_baseline(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def validate_baseline(summary: ImportSummary, baseline: dict[str, Any], strict: bool = False) -> None:
    expected = baseline["all_history"]
    checks = {"total": summary.ksdk_historical_items, **summary.category_counts}
    for key, actual in checks.items():
        minimum = int(expected[key])
        if strict and actual != minimum:
            raise ImportSafetyError(f"Strict verified baseline mismatch for {key}: {actual} != {minimum}")
        if not strict and actual < minimum:
            raise ImportSafetyError(f"Downloaded history is below verified baseline for {key}: {actual} < {minimum}")
    if sum(summary.category_counts.values()) != summary.ksdk_historical_items:
        raise ImportSafetyError("Category item count does not equal the deduplicated KSDK historical item total")


def validate_previous(findings: list[Finding], previous_rows: list[dict[str, Any]]) -> None:
    previous_ids = {str(row["source_id"]) for row in previous_rows}
    new_ids = {item.source_id for item in findings}
    missing = previous_ids - new_ids
    if missing:
        sample = ", ".join(sorted(missing)[:10])
        raise ImportSafetyError(
            f"Downloaded Full Data is missing {len(missing)} previously imported source IDs; sample: {sample}"
        )


def _find_tableau_frame(page, timeout_ms: int):
    deadline = time.monotonic() + timeout_ms / 1000
    while time.monotonic() < deadline:
        for frame in page.frames:
            url = frame.url.casefold()
            if "tableau" in url or "/views/" in url:
                return frame
        page.wait_for_timeout(500)
    raise ImportSafetyError("Tableau iframe did not load")


def _click_first(frame, selectors: list[str], timeout_ms: int = 4000) -> bool:
    for selector in selectors:
        try:
            locator = frame.locator(selector).first
            if locator.count() and locator.is_visible():
                locator.click(timeout=timeout_ms)
                return True
        except Exception:
            continue
    return False


def _set_all_filters(frame) -> None:
    year_filter_seen = False
    month_filter_seen = False
    selects = frame.locator("select")
    for index in range(selects.count()):
        select = selects.nth(index)
        labels = [label.strip() for label in select.locator("option").all_inner_texts()]
        years = [label for label in labels if re.fullmatch(r"20\d{2}", label)]
        months = {normalize_text(label) for label in labels} & {
            "januar", "februar", "mars", "april", "mai", "juni", "juli", "august",
            "september", "oktober", "november", "desember",
        }
        all_label = next((label for label in labels if normalize_text(label) in {"alle", "all"}), None)
        if years:
            year_filter_seen = True
            if all_label:
                select.select_option(label=all_label)
        elif months:
            month_filter_seen = True
            if all_label:
                select.select_option(label=all_label)
    if not year_filter_seen or not month_filter_seen:
        raise ImportSafetyError("Could not verify both Tableau filters År=Alle and Månad=Alle")
    frame.page.wait_for_timeout(1500)


def _wait_download(page, downloads: list[Any], timeout_ms: int):
    deadline = time.monotonic() + timeout_ms / 1000
    while time.monotonic() < deadline:
        if downloads:
            return downloads[-1]
        page.wait_for_timeout(250)
    return None


def _download_full_data(page, frame, target_dir: Path) -> Path:
    downloads: list[Any] = []
    page.on("download", lambda download: downloads.append(download))
    if not _click_first(frame, [
        '[aria-label*="Choose a format to download" i]', '[title*="Choose a format to download" i]',
        '[aria-label*="download" i]', '[title*="download" i]', '[data-tb-test-id*="download" i]',
    ], 7000):
        raise ImportSafetyError("Could not find Tableau's download menu")
    page.wait_for_timeout(500)
    if not _click_first(frame, [
        'text=/^Data$/i', 'text=/^Dataene$/i', 'text=/^Dataa$/i', '[data-tb-test-id*="download-data" i]',
    ], 7000):
        raise ImportSafetyError("Could not choose Data in Tableau's download menu")
    page.wait_for_timeout(750)
    if not _click_first(frame, [
        'text=/^Full Data$/i', 'text=/^Fullstendige data$/i', 'text=/^Alle data$/i',
        '[role="tab"]:has-text("Full Data")', '[data-tb-test-id*="full-data" i]',
    ], 7000):
        raise ImportSafetyError("Data dialog opened, but Full Data was not available")
    page.wait_for_timeout(500)
    # Select the data table/sheet if Tableau asks. Never select the visible aggregate Crosstab.
    _click_first(frame, [
        'text=/^Funne reiskap$/i', 'text=/^Underlying Data$/i', 'text=/^Data$/i',
    ], 3000)
    if not _click_first(frame, [
        'button:has-text("Download all rows as a text file")',
        'button:has-text("Download all rows")',
        'button:has-text("Last ned alle rader")',
        'button:has-text("Download")', 'button:has-text("Last ned")',
        '[data-tb-test-id*="download-all" i]',
    ], 7000):
        raise ImportSafetyError("Full Data dialog did not expose a download-all-rows button")
    download = _wait_download(page, downloads, 30000)
    if download is None:
        raise ImportSafetyError("Tableau did not produce the Full Data file")
    suggested = download.suggested_filename
    suffix = Path(suggested).suffix or ".csv"
    target = target_dir / f"fiskeridir_funne_reiskap_full{suffix}"
    download.save_as(str(target))
    if download.failure():
        raise ImportSafetyError(f"Tableau Full Data download failed: {download.failure()}")
    if target.stat().st_size < 100:
        raise ImportSafetyError("Downloaded Full Data file is unexpectedly small")
    return target


def download_live_full_data(page_url: str, output_dir: Path, headed: bool = False) -> tuple[Path, date | None]:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        raise ImportSafetyError("Playwright is required for live download") from exc
    output_dir.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        launch_options: dict[str, Any] = {"headless": not headed}
        executable = os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE")
        if executable:
            launch_options["executable_path"] = executable
        browser = playwright.chromium.launch(**launch_options)
        page = browser.new_page(accept_downloads=True, locale="nb-NO", viewport={"width": 1600, "height": 1200})
        try:
            response = page.goto(page_url, wait_until="domcontentloaded", timeout=90000)
            if response and response.status >= 400:
                raise ImportSafetyError(f"Source page returned HTTP {response.status}")
            frame = _find_tableau_frame(page, 90000)
            try:
                frame.get_by_text("Funne reiskap", exact=True).click(timeout=15000)
                page.wait_for_timeout(1500)
            except Exception:
                pass
            _set_all_filters(frame)
            body = frame.locator("body").inner_text(timeout=30000)
            match = re.search(r"Oppdatert\s*:\s*(\d{2}\.\d{2}\.\d{4})", body, re.I)
            source_date = datetime.strptime(match.group(1), "%d.%m.%Y").date() if match else None
            return _download_full_data(page, frame, output_dir), source_date
        finally:
            browser.close()


def supabase_headers(service_key: str) -> dict[str, str]:
    return {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }


def fetch_previous(supabase_url: str, service_key: str) -> list[dict[str, Any]]:
    url = urljoin(
        supabase_url.rstrip("/") + "/",
        "rest/v1/fiskeridir_gear_findings?select=source_id&order=source_id.asc",
    )
    page_size = 1000
    offset = 0
    rows: list[dict[str, Any]] = []
    while True:
        headers = supabase_headers(service_key)
        headers["Range-Unit"] = "items"
        headers["Range"] = f"{offset}-{offset + page_size - 1}"
        response = requests.get(url, headers=headers, timeout=60)
        response.raise_for_status()
        batch = response.json()
        rows.extend(batch)
        if len(batch) < page_size:
            return rows
        offset += page_size


def commit_payload(supabase_url: str, service_key: str, payload: dict[str, Any], digest: str) -> Any:
    url = urljoin(supabase_url.rstrip("/") + "/", "rest/v1/rpc/promote_fiskeridir_gear_import")
    response = requests.post(
        url, headers=supabase_headers(service_key),
        json={"p_payload": payload, "p_sha256": digest}, timeout=120,
    )
    response.raise_for_status()
    return response.json()


def build_payload(findings: list[Finding], summary: ImportSummary, source_date: date | None) -> dict[str, Any]:
    return {
        "schema_version": 2,
        "source": "Fiskeridirektoratet/Fritidsfiskeappen/Funne reiskap/Full Data",
        "source_page": PAGE_URL,
        "source_updated_at": source_date.isoformat() if source_date else None,
        "downloaded_at": datetime.now(timezone.utc).isoformat(),
        "summary": asdict(summary),
        "findings": [asdict(item) for item in findings],
    }


def canonical_hash(payload: dict[str, Any]) -> str:
    stable = json.loads(json.dumps(payload))
    stable.pop("downloaded_at", None)
    return hashlib.sha256(
        json.dumps(stable, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--page-url", default=PAGE_URL)
    parser.add_argument("--year", type=int, default=date.today().year)
    parser.add_argument("--output-dir", type=Path, default=Path("artifacts/fiskeridir"))
    parser.add_argument("--baseline", type=Path, default=Path("config/verified_baseline.json"))
    parser.add_argument("--fixture-full", type=Path, help="Skip browser and parse this Full Data file")
    parser.add_argument("--source-date", help="Override source update date (YYYY-MM-DD)")
    parser.add_argument("--strict-baseline", action="store_true")
    parser.add_argument("--headed", action="store_true")
    parser.add_argument("--commit", action="store_true", help="Atomically upsert validated findings into Supabase")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    source_date = date.fromisoformat(args.source_date) if args.source_date else None
    if args.fixture_full:
        full_path = args.fixture_full
    else:
        full_path, detected_date = download_live_full_data(args.page_url, args.output_dir, args.headed)
        source_date = source_date or detected_date
    frame = read_full_data(full_path)
    findings, duplicates = extract_ksdk_findings(frame)
    summary = summarize(frame, findings, duplicates, args.year)
    validate_baseline(summary, load_baseline(args.baseline), args.strict_baseline)
    payload = build_payload(findings, summary, source_date)
    digest = canonical_hash(payload)
    payload["payload_sha256"] = digest
    snapshot = args.output_dir / "validated_ksdk_full_snapshot.json"
    snapshot.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")

    if args.commit:
        supabase_url = os.environ.get("SUPABASE_URL")
        service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        if not supabase_url or not service_key:
            raise ImportSafetyError("--commit requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY")
        previous = fetch_previous(supabase_url, service_key)
        validate_previous(findings, previous)
        result = commit_payload(supabase_url, service_key, payload, digest)
        status = {"status": "committed", "result": result, "summary": asdict(summary)}
    else:
        status = {"status": "validated-dry-run", "snapshot": str(snapshot), "summary": asdict(summary)}
    print(json.dumps(status, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ImportSafetyError, requests.RequestException, ValueError) as exc:
        print(f"IMPORT REFUSED: {exc}", file=sys.stderr)
        raise SystemExit(2)
