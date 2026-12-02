#!/usr/bin/env python3
"""Fetch the public Mattilsynet shellfish notice and write a validated snapshot."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen


SOURCE_URL = "https://www.mattilsynet.no/mat-og-drikke/forbrukere/blaskjellvarsel"
USER_AGENT = "Mozilla/5.0 (compatible; Kystblikk shellfish status updater/1.0)"


def clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def normalized_status(text: str) -> str:
    value = text.casefold()
    if "ikke mÃ¥lt" in value or "ingen er mÃ¥lt" in value:
        return "not_measured"
    if "ikke spis" in value or "begrens inntaket" in value:
        return "avoid"
    if "kan spises" in value:
        return "safe"
    return "unknown"


class NoticeParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.region = ""
        self.summary_parts: list[str] = []
        self.in_summary = False
        self.heading_parts: list[str] = []
        self.in_heading = False
        self.last_heading = ""
        self.season_parts: list[str] = []
        self.in_season = False
        self.current: dict | None = None
        self.current_field: str | None = None
        self.locations: list[dict] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag == "summary":
            self.in_summary = True
            self.summary_parts = []
        elif tag == "h2":
            self.in_heading = True
            self.heading_parts = []
        elif tag == "p" and self.last_heading.casefold().startswith("sesongen"):
            self.in_season = True
            self.season_parts = []
        elif tag == "a":
            query = parse_qs(urlparse(attributes.get("href") or "").query)
            source_ids = query.get("bId")
            if source_ids:
                self.current = {"source_id": source_ids[0], "place": [], "detail": []}
        elif self.current is not None and tag in ("strong", "small"):
            self.current_field = "place" if tag == "strong" else "detail"

    def handle_data(self, data: str) -> None:
        if self.in_summary:
            self.summary_parts.append(data)
        if self.in_heading:
            self.heading_parts.append(data)
        if self.in_season:
            self.season_parts.append(data)
        if self.current is not None and self.current_field:
            self.current[self.current_field].append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "summary" and self.in_summary:
            self.region = clean_text(" ".join(self.summary_parts))
            self.in_summary = False
        elif tag == "h2" and self.in_heading:
            self.last_heading = clean_text(" ".join(self.heading_parts))
            self.in_heading = False
        elif tag == "p" and self.in_season:
            self.season_message = clean_text(" ".join(self.season_parts))
            self.in_season = False
        elif tag in ("strong", "small"):
            self.current_field = None
        elif tag == "a" and self.current is not None:
            place = clean_text(" ".join(self.current["place"]))
            detail = clean_text(" ".join(self.current["detail"]))
            separator = re.search(r"\s+[â€“-]\s+", place)
            if separator and detail and self.region:
                species = detail.split(":", 1)[0].strip()
                status_text = detail.split(":", 1)[1].strip() if ":" in detail else detail
                municipality = place[:separator.start()].strip()
                station = place[separator.end():].strip()
                self.locations.append({
                    "region": self.region,
                    "municipality": municipality,
                    "station": station,
                    "species": species,
                    "status": normalized_status(status_text),
                    "status_text": status_text,
                    "sample_date": None,
                    "valid_until": None,
                    "source_id": self.current["source_id"],
                })
            self.current = None
            self.current_field = None


def fetch_data() -> dict:
    request = Request(SOURCE_URL, headers={"User-Agent": USER_AGENT, "Accept": "text/html"})
    with urlopen(request, timeout=30) as response:
        if response.status != 200:
            raise RuntimeError(f"Mattilsynet svarte med HTTP {response.status}")
        content_type = response.headers.get_content_type()
        if content_type != "text/html":
            raise RuntimeError(f"Uventet innholdstype fra Mattilsynet: {content_type}")
        html = response.read().decode("utf-8")

    parser = NoticeParser()
    parser.feed(html)
    if len(parser.locations) < 20:
        raise RuntimeError(f"Fant bare {len(parser.locations)} mÃ¥lesteder; avviser ufullstendig svar")
    if len({location["source_id"] for location in parser.locations}) != len(parser.locations):
        raise RuntimeError("Mattilsynets svar inneholder dupliserte mÃ¥lesteder")
    if not all(location["region"] and location["station"] and location["status_text"] for location in parser.locations):
        raise RuntimeError("Minst ett mÃ¥lested mangler omrÃ¥de, navn eller status")

    now = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    return {
        "source": {
            "name": "Mattilsynets blÃ¥skjellvarsel",
            "url": SOURCE_URL,
            "checked_at": now,
            "season_message": getattr(parser, "season_message", "Se Mattilsynets livevarsel for sesongstatus."),
            "access_test": {
                "automatic_access_confirmed": True,
                "result": f"Hentet direkte fra Mattilsynet; {len(parser.locations)} mÃ¥lesteder kontrollert.",
            },
        },
        "validity_days": 7,
        "locations": parser.locations,
    }


def main() -> None:
    argument_parser = argparse.ArgumentParser()
    argument_parser.add_argument("--output", default="data/shellfish-status.json")
    args = argument_parser.parse_args()
    snapshot = fetch_data()
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Hentet {len(snapshot['locations'])} mÃ¥lesteder fra Mattilsynet.")
    print(f"Sesongstatus: {snapshot['source']['season_message']}")
    for location in snapshot["locations"]:
        print(f"{location['region']}: {location['municipality']} â€“ {location['station']}: {location['status_text']}")


if __name__ == "__main__":
    main()

