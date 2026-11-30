import json
import tempfile
import unittest
from collections import Counter
from pathlib import Path

from scripts.update_data import DEFAULT_INPUT, build_status, parse_tableau_crosstab, to_geojson
from datetime import datetime, timezone


class TableauImportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = DEFAULT_INPUT.read_bytes()
        cls.records, cls.diagnostics = parse_tableau_crosstab(cls.data)

    def test_one_feature_per_unique_id(self):
        self.assertEqual(213, len(self.records))
        self.assertEqual(213, len({item["id"] for item in self.records}))
        self.assertEqual(852, self.diagnostics["club_rows"])
        self.assertEqual(639, self.diagnostics["duplicate_rows_removed"])

    def test_current_year_categories(self):
        counts = Counter(item["gearDetail"] for item in self.records if item["year"] == 2026)
        self.assertEqual(
            {"Stor teine": 84, "Liten teine": 73, "Ruse": 31, "Garn": 22, "Annet": 3},
            dict(counts),
        )

    def test_geojson_has_required_popup_fields(self):
        collection = to_geojson(self.records)
        self.assertEqual("FeatureCollection", collection["type"])
        self.assertEqual(213, len(collection["features"]))
        for feature in collection["features"]:
            self.assertEqual("Point", feature["geometry"]["type"])
            props = feature["properties"]
            for field in ("foundDate", "gearDetail", "depthMeters", "seabed"):
                self.assertIn(field, props)

    def test_2026_homepage_count(self):
        status = build_status(
            self.records,
            self.diagnostics,
            {"status": "ok", "mode": "test"},
            datetime(2026, 11, 30, tzinfo=timezone.utc),
        )
        self.assertEqual(2026, status["current_year"])
        self.assertEqual(213, status["current_year_count"])
        self.assertEqual(213, status["feature_count"])


if __name__ == "__main__":
    unittest.main()
