#!/usr/bin/env python3
"""Fetch Mattilsynet's public shellfish warning and write a validated snapshot."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from html import unescape
import json
from pathlib import Path
import re
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen

SOURCE_URL = "https://www.mattilsynet.no/mat-og-drikke/forbrukere/blaskjellvarsel"
USER_AGENT = "Mozilla/5.0 (compatible; Kystblikk shellfish status updater/1.0)"
REGIONS = {"Østlandet", "Sørlandet", "Vestlandet", "Trøndelag", "Nord-Norge"}
TOKEN_RE = re.compile(
    r"""(?isx)<summary\b[^>]*>(?P<summary>.*?)</summary>|
        <a\b(?=[^>]*\bhref\s*=\s*["']\?bId=[^"']+["'])[^>]*>(?P<body>.*?)</a>"""
)
PLACE_RE = re.compile(r"(?is)<strong\b[^>]*>(.*?)</strong>")
DETAIL_RE = re.compile(r"(?is)<small\b[^>]*>(.*?)</small>")
HREF_RE = re.compile(r"""(?is)\bhref\s*=\s*["']([^"']+)["']""")
SEASON_RE = re.compile(r"(?is)<h2\b[^>]*>.*?sesongen.*?</h2>.*?<p\b[^>]*>(.*?)</p>")


def clean_text(value: str) -> str:
    without_tags = re.sub(r"(?s)<[^>]*>", " ", value)
    return re.sub(r"\s+", " ", unescape(without_tags)).strip()


def normalized_status(text: str) -> str:
    value = text.casefold()
    if "ikke målt" in value or "ingen er målt" in value:
        return "not_measured"
    if "ikke spis" in value or "begrens inntaket" in value:
        return "avoid"
    if "kan spises" in value:
        return "safe"
    return "unknown"


def parse_notice(source_html: str) -> tuple[list[dict], str]:
    region = ""
    locations: list[dict] = []
    for token in TOKEN_RE.finditer(source_html):
        summary = token.group("summary")
        if summary is not None:
            candidate = clean_text(summary)
            if candidate in REGIONS:
                region = candidate
            continue

        body = token.group("body") or ""
        place_match = PLACE_RE.search(body)
        detail_match = DETAIL_RE.search(body)
        href_match = HREF_RE.search(token.group(0))
        if not (region and place_match and detail_match and href_match):
            continue

        source_ids = parse_qs(urlparse(href_match.group(1)).query).get("bId")
        if not source_ids:
            continue
        place = clean_text(place_match.group(1))
        detail = clean_text(detail_match.group(1))
        separator = re.search(r"\s+[–-]\s+", place)
        if not separator or not detail:
            continue

        species, _, status_text = detail.partition(":")
        municipality = place[:separator.start()].strip()
        station = place[separator.end():].strip()
        if not municipality or not station or not status_text.strip():
            continue
        status_text = status_text.strip()
        locations.append({
            "region": region,
            "municipality": municipality,
            "station": station,
            "species": species.strip(),
            "status": normalized_status(status_text),
            "status_text": status_text,
            "sample_date": None,
            "valid_until": None,
            "source_id": source_ids[0],
        })

    season_match = SEASON_RE.search(source_html)
    season_message = clean_text(season_match.group(1)) if season_match else "Se Mattilsynets livevarsel for sesongstatus."
    return locations, season_message


def fetch_data() -> dict:
    request = Request(SOURCE_URL, headers={"User-Agent": USER_AGENT, "Accept": "text/html"})
    with urlopen(request, timeout=30) as response:
        if response.status != 200:
            raise RuntimeError(f"Mattilsynet svarte med HTTP {response.status}")
        content_type = response.headers.get_content_type()
        if content_type != "text/html":
            raise RuntimeError(f"Uventet innholdstype fra Mattilsynet: {content_type}")
        encoding = response.headers.get_content_charset() or "utf-8"
        source_html = response.read().decode(encoding)

    locations, season_message = parse_notice(source_html)
    if len(locations) < 20:
        title_match = re.search(r"(?is)<title\b[^>]*>(.*?)</title>", source_html)
        title = clean_text(title_match.group(1)) if title_match else "ukjent sidetittel"
        raise RuntimeError(
            f"Fant bare {len(locations)} målesteder; avviser ufullstendig svar "
            f"(siden var {title}, {len(source_html)} tegn)"
        )
    if len({location["source_id"] for location in locations}) != len(locations):
        raise RuntimeError("Mattilsynets svar inneholder dupliserte målesteder")

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    return {
        "source": {
            "name": "Mattilsynets blåskjellvarsel",
            "url": SOURCE_URL,
            "checked_at": now,
            "season_message": season_message,
            "access_test": {
                "automatic_access_confirmed": True,
                "result": f"Hentet direkte fra Mattilsynet; {len(locations)} målesteder kontrollert.",
            },
        },
        "validity_days": 7,
        "locations": locations,
    }


def main() -> None:
    argument_parser = argparse.ArgumentParser()
    argument_parser.add_argument("--output", default="data/shellfish-status.json")
    args = argument_parser.parse_args()
    snapshot = fetch_data()
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Hentet {len(snapshot['locations'])} målesteder fra Mattilsynet.")
    print(f"Sesongstatus: {snapshot['source']['season_message']}")
    for location in snapshot["locations"]:
        print(f"{location['region']}: {location['municipality']} – {location['station']}: {location['status_text']}")


if __name__ == "__main__":
    main()
