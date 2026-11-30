#!/usr/bin/env python3
"""Daglig, defensiv import for Kystblikk.

Kilder:
1) Fiskeridirektoratets ArcGIS-tjeneste for opprenskingstokt.
2) Publisert CSV fra statistikken for tapte/funne fritidsfiskeredskaper.

Skriptet erstatter bare data fra en kilde når akkurat den kilden er lest uten feil.
Dermed slettes ikke gårsdagens data ved midlertidig nettverksfeil.
"""
from __future__ import annotations
import argparse, csv, hashlib, io, json, os, re, sys, tempfile, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ARCGIS_BASE = os.getenv("FISKERIDIR_ARCGIS_URL", "https://gis.fiskeridir.no/server/rest/services/Yggdrasil/Tapte_redskap/MapServer")
# Tableau-eksporten som er koblet fra Fiskeridirektoratets statistikkside. Kan overstyres.
DEFAULT_CLUB_CSV = "https://public.tableau.com/views/InteractiveVisualization_0/Dashboard3.csv?:showVizHome=no"
CLUB_CSV_URL = os.getenv("KSDK_CSV_URL", DEFAULT_CLUB_CSV)
CLUB_TARGETS = ("karmoy sportsdykker klubb", "karmoy sportsdykkerklubb", "karmoy sportsdykker")
USER_AGENT = os.getenv("KYSTBLIKK_USER_AGENT", "Kystblikk/0.7 (daily public-data sync; contact: set KYSTBLIKK_USER_AGENT)")
TIMEOUT = int(os.getenv("KYSTBLIKK_TIMEOUT", "45"))


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

def norm(value: Any) -> str:
    text = str(value or "").strip().casefold().replace("ø", "o").replace("å", "a").replace("æ", "ae")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()

def first(row: dict[str, Any], candidates: tuple[str, ...], default: Any = None) -> Any:
    keyed = {norm(k).replace(" ", "_"): v for k, v in row.items()}
    for candidate in candidates:
        key = norm(candidate).replace(" ", "_")
        if key in keyed and keyed[key] not in (None, ""):
            return keyed[key]
    for candidate in candidates:
        needle = norm(candidate).replace(" ", "_")
        for key, value in keyed.items():
            if needle in key and value not in (None, ""):
                return value
    return default

def parse_number(value: Any) -> float | None:
    if value in (None, ""): return None
    try: return float(str(value).strip().replace(" ", "").replace(",", "."))
    except ValueError: return None

def stable_id(prefix: str, *parts: Any) -> str:
    raw = "|".join(str(p or "") for p in parts)
    return f"{prefix}-{hashlib.sha256(raw.encode('utf-8')).hexdigest()[:18]}"

def request_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json,text/csv;q=0.9,*/*;q=0.5"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as response:
        return response.read()

def request_json(url: str) -> dict[str, Any]:
    return json.loads(request_bytes(url).decode("utf-8-sig"))

def fixture_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))

def query_url(layer_id: int, offset: int) -> str:
    params = {"where":"1=1","outFields":"*","returnGeometry":"true","outSR":"4326","f":"geojson","resultOffset":str(offset),"resultRecordCount":"2000"}
    return f"{ARCGIS_BASE}/{layer_id}/query?{urllib.parse.urlencode(params)}"

def normalize_official(feature: dict[str, Any], layer: dict[str, Any], stamp: str) -> dict[str, Any]:
    p = feature.get("properties") or {}
    geom = feature.get("geometry")
    gear = first(p, ("redskap_type1","redskapstype","redskap_type","type"), "Redskapsfunn")
    date = first(p, ("date_created","dato","registreringsdato","date"))
    quantity = first(p, ("antall","quantity","count"), 1)
    oid = first(p, ("objectid","fid","id"))
    coords = (geom or {}).get("coordinates") or []
    ident = stable_id("fdir", layer.get("id"), oid, date, gear, *coords[:2])
    return {"type":"Feature","id":ident,"geometry":geom,"properties":{
        "id":ident,"source":"fiskeridirektoratet","source_kind":"official_cleanup","source_label":"Fiskeridirektoratet",
        "source_layer":layer.get("name"),"source_url":ARCGIS_BASE,"gear_type":gear,"quantity":quantity,
        "date":date,"status":"recovered","year":re.sub(r"\D", "", str(layer.get("name", ""))) or None,
        "updated_at":stamp}}

def fetch_official(fixture_dir: Path | None, stamp: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    metadata = fixture_json(fixture_dir/"mapserver.json") if fixture_dir else request_json(f"{ARCGIS_BASE}?f=pjson")
    layers = [x for x in metadata.get("layers", []) if x.get("type") == "Feature Layer"]
    output: list[dict[str, Any]] = []
    for layer in layers:
        offset = 0
        while True:
            if fixture_dir:
                path = fixture_dir/f"layer_{layer['id']}.geojson"
                page = fixture_json(path) if path.exists() else {"type":"FeatureCollection","features":[]}
            else:
                page = request_json(query_url(int(layer["id"]), offset))
            if page.get("error"): raise RuntimeError(f"ArcGIS layer {layer['id']}: {page['error']}")
            features = page.get("features") or []
            output.extend(normalize_official(f, layer, stamp) for f in features)
            if fixture_dir or len(features) < 2000: break
            offset += len(features)
    dedup = {f["properties"]["id"]: f for f in output}
    return list(dedup.values()), {"status":"ok","count":len(dedup),"layers":[{"id":x.get("id"),"name":x.get("name")} for x in layers],"url":ARCGIS_BASE,"checked_at":stamp}

def decode_csv(data: bytes) -> str:
    for encoding in ("utf-8-sig","utf-16","cp1252","latin-1"):
        try: return data.decode(encoding)
        except UnicodeDecodeError: pass
    raise UnicodeDecodeError("csv", data, 0, 1, "Ukjent tegnsett")

def csv_rows(data: bytes) -> list[dict[str, str]]:
    text = decode_csv(data)
    sample = text[:4096]
    try: dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
    except csv.Error: dialect = csv.excel
    return list(csv.DictReader(io.StringIO(text), dialect=dialect))

def club_column(headers: list[str]) -> str | None:
    exact = {norm(h): h for h in headers}
    for key in ("dykkeklubb","klubb","club","organisasjon","forening"):
        if key in exact: return exact[key]
    for h in headers:
        nh = norm(h)
        if "klubb" in nh or "club" in nh: return h
    return None

def normalize_club(row: dict[str, Any], stamp: str, index: int) -> dict[str, Any]:
    lat = parse_number(first(row,("latitude","lat","breddegrad","y")))
    lon = parse_number(first(row,("longitude","lon","lng","lengdegrad","x")))
    geom = {"type":"Point","coordinates":[lon,lat]} if lat is not None and lon is not None and -90<=lat<=90 and -180<=lon<=180 else None
    gear = first(row,("redskapstype","redskap","gear_type","type"),"Redskapsfunn")
    date = first(row,("dato","date","registreringsdato","funndato"))
    qty = first(row,("antall","quantity","count"),1)
    club = first(row,("dykkeklubb","klubb","club","organisasjon","forening"),"Karmøy Sportsdykker Klubb")
    fingerprint = json.dumps(row, ensure_ascii=False, sort_keys=True)
    ident = stable_id("ksdk", first(row,("id","objectid","rapport_id")), date, gear, lat, lon, fingerprint)
    return {"type":"Feature","id":ident,"geometry":geom,"properties":{
        "id":ident,"source":"fritidsfiske_csv","source_kind":"club_report","source_label":"Fritidsfiskeappen",
        "source_url":CLUB_CSV_URL,"club":club,"gear_type":gear,"quantity":qty,"date":date,
        "status":"found","updated_at":stamp}}

def fetch_club(fixture_dir: Path | None, stamp: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    data = (fixture_dir/"club.csv").read_bytes() if fixture_dir else request_bytes(CLUB_CSV_URL)
    rows = csv_rows(data)
    headers = list(rows[0].keys()) if rows else []
    col = club_column(headers)
    if not col:
        raise RuntimeError("CSV-en mangler et felt for dykkeklubb. Tilgjengelige felt: " + ", ".join(headers[:20]))
    selected = [row for row in rows if any(target in norm(row.get(col)) for target in CLUB_TARGETS)]
    features = [normalize_club(row, stamp, i) for i,row in enumerate(selected)]
    dedup = {f["properties"]["id"]: f for f in features}
    return list(dedup.values()), {"status":"ok","count":len(dedup),"rows_scanned":len(rows),"club_field":col,"url":CLUB_CSV_URL,"checked_at":stamp,
      "message":"Klubbfilter bekreftet i publisert CSV" if selected else "CSV lest, men ingen rader matchet klubbnavnet"}

def read_previous(path: Path) -> list[dict[str, Any]]:
    try: return json.loads(path.read_text(encoding="utf-8")).get("features",[])
    except (FileNotFoundError, json.JSONDecodeError): return []

def atomic_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd,tmp=tempfile.mkstemp(prefix=path.name,dir=path.parent)
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as f: json.dump(payload,f,ensure_ascii=False,separators=(",",":")); f.write("\n")
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)

def run(output_dir: Path, fixture_dir: Path | None = None) -> int:
    stamp=now_iso(); geo_path=output_dir/"gear.geojson"; status_path=output_dir/"status.json"
    previous=read_previous(geo_path); keep_by_source={"official_cleanup":[],"club_report":[]}
    for f in previous:
        kind=(f.get("properties") or {}).get("source_kind")
        if kind in keep_by_source: keep_by_source[kind].append(f)
    source_status: dict[str,Any]={}; successes=0
    try:
        keep_by_source["official_cleanup"], source_status["fiskeridirektoratet"] = fetch_official(fixture_dir,stamp); successes+=1
    except Exception as exc:
        source_status["fiskeridirektoratet"]={"status":"error","message":str(exc),"preserved":len(keep_by_source["official_cleanup"]),"checked_at":stamp,"url":ARCGIS_BASE}
    try:
        keep_by_source["club_report"], source_status["club_reports"] = fetch_club(fixture_dir,stamp); successes+=1
    except Exception as exc:
        source_status["club_reports"]={"status":"error","message":str(exc),"preserved":len(keep_by_source["club_report"]),"checked_at":stamp,"url":CLUB_CSV_URL}
    other=[f for f in previous if (f.get("properties") or {}).get("source_kind") not in keep_by_source]
    features=other+keep_by_source["official_cleanup"]+keep_by_source["club_report"]
    features.sort(key=lambda f: str((f.get("properties") or {}).get("date") or ""), reverse=True)
    atomic_json(geo_path,{"type":"FeatureCollection","features":features,"metadata":{"generated_at":stamp,"feature_count":len(features)}})
    atomic_json(status_path,{"generated_at":stamp,"feature_count":len(features),"sources":source_status})
    print(json.dumps({"generated_at":stamp,"features":len(features),"sources":source_status},ensure_ascii=False,indent=2))
    return 0 if successes else 2

def main() -> int:
    parser=argparse.ArgumentParser(description="Oppdater Kystblikk-data")
    parser.add_argument("--output-dir",type=Path,default=Path(os.getenv("KYSTBLIKK_DATA_DIR",Path(__file__).resolve().parents[1]/"data")))
    parser.add_argument("--fixture-dir",type=Path)
    args=parser.parse_args()
    return run(args.output_dir,args.fixture_dir)
if __name__=="__main__": raise SystemExit(main())
