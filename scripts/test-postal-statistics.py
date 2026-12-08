"""Regression checks for official-flow extraction and complete-case balances."""
import json
import gzip
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class PostalStatisticsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with gzip.open("artifacts/postal-observatory/public/data/postal-dataset.json.gz", "rt", encoding="utf-8") as stream:
            cls.dataset = json.load(stream)
        cls.values = {(o["country"], o["year"], o["metric"]): o["value"]
                      for o in cls.dataset["observations"] if o["source"] == "upu"}

    def test_original_series_preserved(self):
        self.assertEqual(self.values[("CH", 2024, "letters")], 1422500000)
        self.assertEqual(self.values[("CH", 2024, "parcels")], 169400000)

    def test_switzerland_official_values_and_sign(self):
        self.assertEqual(self.values[("CH", 2024, "operators")], 207)
        self.assertEqual(self.values[("CH", 2024, "express")], 10800000)
        self.assertEqual(self.values[("CH", 2024, "imports")], 115100000)
        self.assertEqual(self.values[("CH", 2024, "exports")], 43200000)
        self.assertEqual(self.values[("CH", 2024, "balance")], -71900000)

    def test_every_product_balance_requires_both_flows(self):
        for (country, year, metric), value in self.values.items():
            if metric.endswith("_balance"):
                product = metric.removesuffix("_balance")
                self.assertEqual(value, self.values[(country, year, product + "_exports")] -
                                 self.values[(country, year, product + "_imports")])

    def test_revenue_classes_follow_published_shares_without_normalization(self):
        rows = [r for r in self.dataset["revenueBreakdown"]
                if r["source"] == "upu" and r["country"] == "CH" and r["year"] == 2024]
        self.assertEqual({r["category"]: r["share"] for r in rows},
                         {"letters": 27, "parcels_logistics": 22.6, "financial": 23.8, "other": 26.6})
        for row in self.dataset["revenueBreakdown"]:
            if row["source"] != "upu":
                continue
            self.assertGreaterEqual(row["share"], 0)
            self.assertLessEqual(row["share"], 100)
            total = self.values.get((row["country"], row["year"], "revenue"))
            if total is None:
                self.assertIsNone(row["value"])
                self.assertEqual(row["basis"], "share_only")
            else:
                self.assertAlmostEqual(row["value"], total * row["share"] / 100, places=3)
                self.assertEqual(row["basis"], "derived")
                self.assertEqual(row["unit"], "SDR")
            self.assertEqual(row["group"], "subset" if row["category"] == "philately" else "main")

    def test_arcep_class_revenue_and_nonadditive_outside_category(self):
        rows = {r["category"]: r for r in self.dataset["revenueBreakdown"]
                if r["source"] == "arcep" and r["year"] == 2024}
        self.assertEqual(rows["letters"]["value"], 5209000000)
        self.assertEqual(rows["parcels"]["value"], 9975000000)
        self.assertEqual(rows["press"]["value"], 353000000)
        self.assertEqual(rows["unaddressed"]["value"], 284000000)
        self.assertIsNone(rows["unaddressed"]["share"])
        self.assertEqual(rows["unaddressed"]["group"], "outside")
        self.assertEqual(rows["unaddressed"]["basis"], "reported")
        self.assertEqual(sum(r["value"] for r in rows.values() if r["group"] == "main"), 15537000000)
        self.assertNotIn("express", rows)
        self.assertFalse(any(o["metric"] == "revenue_express" for o in self.dataset["observations"]))

    def test_complete_case_total_and_no_missing_as_zero(self):
        for country in self.dataset["countries"]:
            for year in range(2020, 2025):
                c = country["code"]
                keys = [(c, year, p + "_" + f) for p in ["letters", "parcels", "express"]
                        for f in ["imports", "exports"]]
                complete = all(k in self.values for k in keys)
                self.assertEqual((c, year, "balance") in self.values, complete)
                for flow in ["imports", "exports"]:
                    flow_keys = [(c, year, p + "_" + flow) for p in ["letters", "parcels", "express"]]
                    self.assertEqual((c, year, flow) in self.values, all(k in self.values for k in flow_keys))
                    if all(k in self.values for k in flow_keys):
                        self.assertEqual(self.values[(c, year, flow)], sum(self.values[k] for k in flow_keys))
                if complete:
                    self.assertEqual(self.values[(c, year, "balance")],
                                     self.values[(c, year, "exports")] - self.values[(c, year, "imports")])

    def test_parser_keeps_zero_and_rejects_missing_and_footnotes(self):
        # Fixture uses the source's two-page layout and five year columns.
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            rows = ["CH  Suisse", "1  GÉNÉRALITÉS"]
            for item, cells in [
                ("2.1", ["0", "7", "ND", "NA", "8a"]),
                ("10.1", ["0", "100", "ND", "...", "4 000"]),
                ("9.3", ["0", "20", "30", "40", "50"]),
                ("9.4", ["0", "25", "ND", "0", "0"]),
                ("10.2", ["0"] * 5), ("10.3", ["0"] * 5),
                ("10.5", ["0"] * 5), ("10.6", ["0"] * 5),
                ("5.1", ["1 000", "0", "ND", "500", "2 000"]),
                ("6.1", ["40,00", "0", "25", "ND", "101"]),
                ("6.2", ["30", "100", "ND", "20", "70"]),
                ("6.3", ["20", "0", "NA", "30", "20"]),
                ("6.4", ["10", "0", "ND", "50", "10"]),
                ("6.5", ["5", "0", "NA", "ND", "1"]),
            ]:
                rows.append("  ".join([item, "Label", *cells, "English label"]))
            (root / "source.txt").write_text("\n".join(rows) + "\fCH  Switzerland")
            (root / "countries.json").write_text(json.dumps([{
                "cca2": "CH", "name": {"common": "Switzerland"}, "region": "Europe",
                "subregion": "Western Europe", "latlng": [47, 8]}]))
            subprocess.run([sys.executable, "scripts/import-postal-statistics.py",
                            str(root / "source.txt"), str(root / "countries.json"),
                            str(root / "output.json")], check=True, capture_output=True)
            parsed = json.loads((root / "output.json").read_text())
            values = {(o["year"], o["metric"]): o["value"]
                      for o in parsed["observations"]
                      if o["country"] == "CH"}
            self.assertEqual(values[(2020, "operators")], 0)
            self.assertNotIn((2024, "operators"), values)
            self.assertNotIn((2022, "express"), values)
            self.assertEqual(values[(2024, "express")], 4000)
            self.assertEqual(values[(2020, "balance")], 0)
            self.assertEqual(values[(2021, "balance")], -5)
            self.assertNotIn((2022, "balance"), values)
            self.assertEqual(values[(2023, "balance")], 40)
            mix = {(r["year"], r["category"]): r for r in parsed["revenueBreakdown"] if r["country"] == "CH"}
            self.assertEqual(values[(2020, "revenue_letters")], 400)
            self.assertEqual(values[(2021, "revenue_letters")], 0)
            self.assertEqual(mix[(2022, "letters")]["basis"], "share_only")
            self.assertEqual(mix[(2022, "letters")]["share"], 25)
            self.assertIsNone(mix[(2022, "letters")]["value"])
            self.assertNotIn((2023, "letters"), mix)
            self.assertNotIn((2024, "letters"), mix)  # 101% is invalid.
            self.assertEqual(mix[(2020, "philately")]["group"], "subset")
            self.assertEqual(sum(r["value"] for r in mix.values()
                                 if r["year"] == 2020 and r["group"] == "main"), 1000)


if __name__ == "__main__":
    unittest.main()
