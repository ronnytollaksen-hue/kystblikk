#!/usr/bin/env python3
"""Build Kystblikk's normalized map data from a Fiskeridirektoratet Tableau export.

The Tableau "Kart Funnet" crosstab is a matrix: one tool is repeated on four
rows (Depth, Latitude, Longitude and Rope). This script groups rows by the stable
ID field before counting or writing GeoJSON, so one tool is always one feature.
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
import tempfile
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT = ROOT / "data" / "source" / "Kart Funnet.csv"
DEFAULT_GEOJSON = ROOT / "data" / "gear.geojson"
DEFAULT_STATUS = ROOT / "data" / "status.json"
DEFAULT_CLUB = "Karmøy Sportsdykker klubb"
SOURCE_PAGE = (
    "https://www.fiskeridir.no/statistikk-tall-og-analyse/"
    "data-og-statistikk-om-turist--og-fritidsfiske/tapte-og-funne-reiskap"
)

GEAR_GROUP = {
    "LobsterTrap": "Teine",
    "FykeNet": "Ruse",
    "Net": "Garn",
    "Other": "Annet",
}
SEABED_CONDITION = {
    "Rocky": "Stein",
    "Sand": "Sand",
    "Mountain": "Fjell",
}
SEABED_LANDSCAPE = {
    "Slope": "Skrånende",
    "Steep slope": "Bratt skråning",
    "Flat": "Flatt",
}


def _norm(value: str) -> str:
    return " ".join((value or "").replace("\xa0", " ").split()).casefold()


def _decode(data: bytes) -> str:
    encodings = ["utf-16"] if data.startswith((b"\xff\xfe", b"\xfe\xff")) else []
    encodings += ["utf-8-sig", "cp1252", "latin-1"]
    for encoding in encodings:
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ValueError("CSV-en kunne ikke dekodes")


def _delimiter(text: str) -> str:
    sample = "\n".join(text.splitlines()[:5])
    try:
        return csv.Sniffer().sniff(sample, delimiters="\t;,").delimiter
    except csv.Error:
        return "\t" if "\t" in sample else ";"


def _number(value: str | None) -> float | None:
    if value is None:
        return None
    clean = value.strip().replace("\xa0", "").replace(" ", "").replace(",", ".")
    if not clean:
        return None
    try:
        return float(clean)
    except ValueError:
        return None


def _date(value: str) -> tuple[str, int]:
    value = (value or "").strip()
    for fmt in ("%d.%m.%Y %H:%M:%S", "%d.%m.%Y %H:%M", "%d.%m.%Y", "%Y-%m-%dT%H:%M:%S"):
        try:
            parsed = datetime.strptime(value, fmt)
            return parsed.isoformat(), parsed.year
        except ValueError:
            pass
    raise ValueError(f"Ugyldig funndato: {value!r}")


def _safe_id(row: dict[str, str], lat: float, lon: float) -> str:
    existing = row.get("ID", "").strip()
    if existing:
        return existing
    basis = "|".join(
        [
            row.get("Dykkarklubb", ""),
            row.get("FoundDate", ""),
            f"{lat:.8f}",
            f"{lon:.8f}",
            row.get("ToolType", ""),
        ]
    )
    return "fingerprint-" + hashlib.sha256(basis.encode("utf-8")).hexdigest()[:24]


def _gear_detail(row: dict[str, str], group: str) -> str:
    if group != "Teine":
        return group
    size = row.get("LobsterTrapSizeType", "")
    return {"Small": "Liten teine", "Large": "Stor teine"}.get(size, "Teine")


def _read_rows(data: bytes) -> tuple[list[list[str]], int, int]:
    text = _decode(data)
    rows = list(csv.reader(io.StringIO(text), delimiter=_delimiter(text)))
    if not rows:
        raise ValueError("CSV-en er tom")
    width = max(map(len, rows))
    rows = [row + [""] * (width - len(row)) for row in rows]
    header_index = next(
        (
            i
            for i, row in enumerate(rows[:20])
            if "ID" in row and any(_norm(cell) == _norm("Dykkarklubb") for cell in row)
        ),
        -1,
    )
    if header_index < 0:
        raise ValueError("CSV-en mangler feltene ID og Dykkarklubb")
    return rows, header_index, width


def parse_tableau_crosstab(data: bytes, club_name: str = DEFAULT_CLUB) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Return one normalized record per unique equipment ID."""
    rows, header_index, width = _read_rows(data)
    header = rows[header_index]
    indexes = {name: header.index(name) for name in header if name}
    required = {"Latitude", "Dykkarklubb", "FoundDate", "ToolType", "ID"}
    missing = sorted(required - indexes.keys())
    if missing:
        raise ValueError("CSV-en mangler felt: " + ", ".join(missing))

    id_index = indexes["ID"]
    metric_index = id_index + 1
    if metric_index >= width:
        raise ValueError("CSV-en mangler målekolonnen etter ID")

    grouped: dict[str, dict[str, str]] = {}
    raw_club_rows = 0
    for values in rows[header_index + 1 :]:
        if _norm(values[indexes["Dykkarklubb"]]) != _norm(club_name):
            continue
        raw_club_rows += 1
        base = {name: values[index] for name, index in indexes.items() if index <= id_index}
        raw_id = base.get("ID", "").strip()
        provisional = raw_id or f"row-{raw_club_rows}"
        record = grouped.setdefault(provisional, base)
        # Preserve the precise latitude from the dimension column. The measure
        # row named Latitude contains a rounded display value and must not win.
        record["_latitude_exact"] = base.get("Latitude", "")
        metric = values[metric_index].strip()
        populated = [(i, values[i].strip()) for i in range(metric_index + 1, width) if values[i].strip()]
        if populated:
            value_index, value = populated[0]
            record[metric] = value
            record["_longitude_exact"] = header[value_index].strip()

    normalized: dict[str, dict[str, Any]] = {}
    for raw in grouped.values():
        lat = _number(raw.get("_latitude_exact"))
        lon = _number(raw.get("_longitude_exact"))
        if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            continue
        found_iso, year = _date(raw.get("FoundDate", ""))
        item_id = _safe_id(raw, lat, lon)
        group = GEAR_GROUP.get(raw.get("ToolType", ""), raw.get("Redskap  (group)", "") or "Annet")
        condition = SEABED_CONDITION.get(raw.get("SeaBedConditionsType", ""), raw.get("SeaBedConditionsType", ""))
        landscape = SEABED_LANDSCAPE.get(raw.get("SeaBedLandscapeType", ""), raw.get("SeaBedLandscapeType", ""))
        seabed = " - ".join(part for part in (condition, landscape) if part) or "Ikke oppgitt"
        normalized[item_id] = {
            "id": item_id,
            "club": raw.get("Dykkarklubb", "").strip(),
            "foundDate": found_iso,
            "year": year,
            "gearGroup": group,
            "gearDetail": _gear_detail(raw, group),
            "depthMeters": _number(raw.get("Depth")),
            "seabedCondition": condition or None,
            "seabedLandscape": landscape or None,
            "seabed": seabed,
            "ropeConnectedToBuoy": _norm(raw.get("RopeConnectedToBuoy", "")) == "true",
            "locationName": raw.get("LocationName", "").strip() or None,
            "created": raw.get("Created", "").strip() or None,
            "lastUpdated": raw.get("LastUpdated", "").strip() or None,
            "latitude": lat,
            "longitude": lon,
        }

    records = sorted(normalized.values(), key=lambda item: (item["foundDate"], item["id"]), reverse=True)
    diagnostics = {
        "source_rows": len(rows) - header_index - 1,
        "club_rows": raw_club_rows,
        "candidate_ids": len(grouped),
        "unique_ids": len(records),
        "duplicate_rows_removed": max(0, raw_club_rows - len(records)),
    }
    if not records:
        raise ValueError(f"Fant ingen gyldige funn for {club_name}")
    return records, diagnostics


def to_geojson(records: Iterable[dict[str, Any]]) -> dict[str, Any]:
    features = []
    for item in records:
        properties = {key: value for key, value in item.items() if key not in {"latitude", "longitude"}}
        properties["source"] = "Fiskeridirektoratet / Fritidsfiskeappen"
        features.append(
            {
                "type": "Feature",
                "id": item["id"],
                "geometry": {
                    "type": "Point",
                    "coordinates": [item["longitude"], item["latitude"]],
                },
                "properties": properties,
            }
        )
    return {"type": "FeatureCollection", "features": features}


def build_status(
    records: list[dict[str, Any]],
    diagnostics: dict[str, int],
    source: dict[str, Any],
    now: datetime,
) -> dict[str, Any]:
    current_year = now.year
    years = Counter(item["year"] for item in records)
    current = [item for item in records if item["year"] == current_year]
    newest = max((item["foundDate"] for item in records), default=None)
    return {
        "generated_at": now.isoformat(),
        "club": DEFAULT_CLUB,
        "current_year": current_year,
        "current_year_count": len(current),
        "feature_count": len(records),
        "latest_found_date": newest,
        "year_counts": {str(year): years[year] for year in sorted(years)},
        "gear_counts_current_year": dict(sorted(Counter(item["gearGroup"] for item in current).items())),
        "gear_detail_counts_current_year": dict(
            sorted(Counter(item["gearDetail"] for item in current).items())
        ),
        "deduplication": diagnostics,
        "source": source,
        "automation": {
            "schedule": "daily",
            "tableau_url_configured": bool(os.getenv("KYSTBLIKK_TABLEAU_CSV_URL")),
            "source_page": SOURCE_PAGE,
        },
    }


def _download(url: str) -> bytes:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Kystblikk-data-bot/1.0 (+https://github.com/ronnytollaksen-hue/kystblikk)",
            "Accept": "text/csv,text/plain,*/*",
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read()
        content_type = response.headers.get("Content-Type", "")
    if not data or ("html" in content_type.lower() and b"<html" in data[:1000].lower()):
        raise ValueError("Tableau svarte ikke med en CSV-fil")
    return data


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
        temporary = Path(handle.name)
    temporary.replace(path)


def load_source(input_path: Path | None, source_url: str | None) -> tuple[bytes, dict[str, Any]]:
    checked = datetime.now(timezone.utc).isoformat()
    if source_url:
        try:
            return _download(source_url), {
                "status": "ok",
                "mode": "tableau",
                "url": source_url,
                "checked_at": checked,
            }
        except Exception as error:
            if not DEFAULT_INPUT.exists():
                raise
            print(f"Advarsel: Tableau-kilden feilet, bruker siste kontrollerte eksport: {error}", file=sys.stderr)
            return DEFAULT_INPUT.read_bytes(), {
                "status": "degraded",
                "mode": "seed-fallback",
                "message": str(error),
                "checked_at": checked,
            }
    chosen = input_path or DEFAULT_INPUT
    return chosen.read_bytes(), {
        "status": "ok",
        "mode": "local-export",
        "file": chosen.name,
        "checked_at": checked,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, help="Lokal Tableau CSV-eksport")
    parser.add_argument("--source-url", help="Stabil Tableau CSV-URL")
    parser.add_argument("--club", default=os.getenv("KYSTBLIKK_CLUB_NAME", DEFAULT_CLUB))
    parser.add_argument("--year", type=int, help="Overstyr året brukt på hovedsiden")
    parser.add_argument("--geojson", type=Path, default=DEFAULT_GEOJSON)
    parser.add_argument("--status", type=Path, default=DEFAULT_STATUS)
    args = parser.parse_args(argv)

    source_url = args.source_url or os.getenv("KYSTBLIKK_TABLEAU_CSV_URL") or None
    input_path = args.input or (Path(os.environ["KYSTBLIKK_CSV_PATH"]) if os.getenv("KYSTBLIKK_CSV_PATH") else None)
    data, source = load_source(input_path, source_url)
    records, diagnostics = parse_tableau_crosstab(data, args.club)
    now = datetime.now(timezone.utc)
    if args.year:
        now = now.replace(year=args.year)
    geojson = to_geojson(records)
    status = build_status(records, diagnostics, source, now)

    minimum = int(os.getenv("KYSTBLIKK_MIN_YEAR_COUNT", "1"))
    if status["current_year_count"] < minimum:
        raise SystemExit(
            f"Avbryter: fant bare {status['current_year_count']} funn i {status['current_year']}; minimum er {minimum}"
        )
    _write_json(args.geojson, geojson)
    _write_json(args.status, status)
    print(
        f"Skrev {len(records)} unike funn; {status['current_year_count']} gjelder {status['current_year']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
