import gzip
import json
import math
import unittest
from collections import Counter
from pathlib import Path

DATA = Path("artifacts/postal-observatory/public/data/postal-dataset.json.gz")


class PostalSnapshotTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with gzip.open(DATA, "rt", encoding="utf-8") as stream:
            cls.dataset = json.load(stream)
        cls.observations = cls.dataset["observations"]
        cls.values = {
            (o["source"], o["country"], o["year"], o["metric"]): o["value"]
            for o in cls.observations
        }

    def test_release_range_and_country_coverage(self):
        release = self.dataset["release"]
        self.assertEqual(release["years"], list(range(2014, 2025)))
        self.assertEqual(release["countryCount"], 214)
        self.assertEqual(len(self.dataset["countries"]), 224)
        self.assertEqual(release["observationCount"],
                         sum(o["source"] == "upu" for o in self.observations))
        self.assertTrue(any(c["lat"] is None or c["lon"] is None
                            for c in self.dataset["countries"]))

    def test_unique_observation_keys_and_dynamic_indicator_catalog(self):
        keys = [(o["source"], o["country"], o["period"], o["frequency"], o["metric"])
                for o in self.observations]
        self.assertEqual(len(keys), len(set(keys)))
        metrics = [i["metric"] for i in self.dataset["indicators"]]
        self.assertEqual(len(metrics), len(set(metrics)))
        observed_upu = {o["metric"] for o in self.observations if o["source"] == "upu"}
        self.assertTrue({"operators", "express", "parcels", "revenue",
                         "revenue_local_currency", "revenue_share_letters",
                         "letters_imports", "letters_exports", "imports", "exports",
                         "balance"}.issubset(observed_upu))
        self.assertTrue(all(o["metric"] in metrics or o["metric"] in {
            "letters_imports", "letters_exports", "letters_balance",
            "parcels_imports", "parcels_exports", "parcels_balance",
            "express_imports", "express_exports", "express_balance",
            "imports", "exports", "balance", "revenue_letters",
            "revenue_parcels_logistics", "revenue_financial", "revenue_other",
            "revenue_philately"
        } for o in self.observations if o["source"] == "upu"))

    def test_swiss_values_match_workbook_and_flow_balances(self):
        expected = {
            "operators": 207, "express": 10_800_000, "imports": 115_100_000,
            "exports": 43_200_000, "balance": -71_900_000,
        }
        for metric, value in expected.items():
            self.assertEqual(self.values[("upu", "CH", 2024, metric)], value)
        for (source, country, year, metric), value in self.values.items():
            if source != "upu" or not metric.endswith("_balance"):
                continue
            product = metric.removesuffix("_balance")
            exports = self.values.get((source, country, year, product + "_exports"))
            imports = self.values.get((source, country, year, product + "_imports"))
            if exports is not None or imports is not None:
                self.assertIsNotNone(exports)
                self.assertIsNotNone(imports)
                self.assertAlmostEqual(value, exports - imports)

    def test_remarks_markers_and_missing_values_are_kept_separately(self):
        self.assertTrue(self.dataset["missingObservations"])
        markers = Counter(m["info"] for m in self.dataset["missingObservations"] if m["source"] == "upu")
        for marker in ("ND", "NA", "NG", "VR"):
            self.assertGreater(markers[marker], 0)
        for o in self.observations:
            if o["source"] == "upu" and o.get("indicatorCode") != "derived":
                self.assertIn("remark", o)
                self.assertIn("reference", o)
            if o["source"] == "upu":
                self.assertNotIn("nan", str(o["value"]).lower())
                self.assertTrue(math.isfinite(o["value"]))

    def test_revenue_share_values_and_derived_amounts(self):
        shares = {r["category"]: r for r in self.dataset["revenueBreakdown"]
                  if r["source"] == "upu" and r["country"] == "CH" and r["year"] == 2024}
        self.assertEqual(shares["letters"]["share"], 27)
        self.assertAlmostEqual(shares["letters"]["value"], 6_517_948_717.949 * .27)
        philately_missing = next(m for m in self.dataset["missingObservations"]
                                 if m["source"] == "upu" and m["country"] == "CH"
                                 and m["year"] == 2024 and m["metric"] == "revenue_share_philately")
        self.assertEqual(philately_missing["info"], "NA")
        for row in self.dataset["revenueBreakdown"]:
            if row["source"] == "upu":
                self.assertTrue(0 <= row["share"] <= 100)
                if row["value"] is None:
                    self.assertEqual(row["basis"], "share_only")
                else:
                    self.assertEqual(row["basis"], "derived")
                    self.assertEqual(row["unit"], "SDR")


if __name__ == "__main__":
    unittest.main()
