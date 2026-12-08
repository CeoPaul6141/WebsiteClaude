"""Rebuild the curated snapshot from downloaded official UPU PDF text.

Usage: python scripts/import-postal-statistics.py /tmp/upu.txt /tmp/countries.json [output.json]
The PDF must first be converted with pdftotext -layout.
Unknown, negligible, non-applicable and footnoted values are not coerced to zero.
"""
import json
import re
import sys
from pathlib import Path

UPU = "https://www.upu.int/UPU/media/upu/publications/202512postalStatistics2024MainReport_EN_FR.pdf"
OF = "https://www.ofcom.org.uk/siteassets/resources/documents/research-and-data/data/statistics/2025/post-volumes-and-revenues/postal-volumes-and-revenues---financial-year-2024-25.csv?v=406583"
AR = "https://www.arcep.fr/cartes-et-donnees/nos-publications-chiffrees/observatoire-courrier-colis/marches-courrier-colis-activites-connexes-france-2024.html"
KE = "https://www.ca.go.ke/sites/default/files/2025-03/Sector%20Statistics%20Report%20Q2%202024-2025.pdf"

metadata = {c["cca2"]: c for c in json.loads(Path(sys.argv[2]).read_text())}
pages = Path(sys.argv[1]).read_text().split("\f")
countries = []
observations = []
revenue_breakdown = []
metrics = {"2.1": ("operators", "operators"),
           "3.1": ("employees", "people"), "4.1": ("offices", "offices"),
           "5.1": ("revenue", "SDR"),
           "6.1": ("share_letters", "percent"),
           "6.2": ("share_parcels_logistics", "percent"),
           "6.3": ("share_financial", "percent"),
           "6.4": ("share_other", "percent"),
           "6.5": ("share_philately", "percent"),
           "9.2": ("letters", "items"),
           "9.3": ("letters_exports", "items"), "9.4": ("letters_imports", "items"),
           "10.1": ("express", "items"), "10.2": ("express_exports", "items"),
           "10.3": ("express_imports", "items"), "10.4": ("parcels", "items"),
           "10.5": ("parcels_exports", "items"), "10.6": ("parcels_imports", "items")}
for i, page in enumerate(pages):
    if not re.search(r"^1 +GÉNÉRALITÉS", page, re.M):
        continue
    header = re.match(r"\s*([A-Z]{2})\s+([^\n]+)", page)
    if not header:
        continue
    code = header[1]
    meta = metadata.get(code)
    if not meta:
        continue
    region = meta["region"]
    if region == "Americas":
        region = "Latin America & Caribbean" if meta["subregion"] in ["South America", "Central America", "Caribbean"] else "North America"
    if region == "Asia":
        region = "Asia Pacific" if meta["subregion"] not in ["Western Asia", "Central Asia"] else "Europe & Central Asia"
    if region == "Oceania":
        region = "Asia Pacific"
    countries.append({"code": code, "name": meta["name"]["common"], "region": region,
                      "lat": meta["latlng"][0], "lon": meta["latlng"][1]})
    # Each country occupies two consecutive pages.
    for line in (page + "\n" + pages[i + 1]).splitlines():
        match = re.match(r"^(" + "|".join(re.escape(k) for k in metrics) + r")\s", line)
        if not match:
            continue
        cells = re.split(r"\s{2,}", line.strip())
        if len(cells) < 8:
            continue
        metric, unit = metrics[match[1]]
        # Strictly accept only the five unambiguous year columns.
        for year, cell in zip(range(2020, 2025), cells[2:7]):
            if not re.fullmatch(r"\d+(?: \d{3})*(?:,\d+)?", cell):
                continue
            value = float(cell.replace(" ", "").replace(",", "."))
            if metric.startswith("share_"):
                # Percentages are never placed among summable amount metrics.
                if not 0 <= value <= 100:
                    continue
                category = metric.removeprefix("share_")
                revenue_breakdown.append({
                    "country": code, "year": year, "period": str(year), "source": "upu",
                    "category": category, "share": value, "value": None, "unit": "SDR",
                    "basis": "share_only", "group": "subset" if category == "philately" else "main",
                    "scope": f"UPU {match[1]}: published percentage of designated-operator operating revenue; same-year total not available"
                })
                continue
            scope = "Designated operator; domestic service for traffic metrics"
            if metric == "operators":
                scope = "UPU 2.1: licensed, authorized or declared operators providing letter, parcel or express services; national regulatory scope, not just designated operators"
            elif metric.endswith("_imports"):
                scope = f"UPU {match[1]}: designated operator; international receipt (imports); item counts, not monetary trade"
            elif metric.endswith("_exports"):
                scope = f"UPU {match[1]}: designated operator; international dispatch (exports); item counts, not monetary trade"
            elif metric == "express":
                scope = "UPU 10.1: designated operator; domestic express items, separate from postal parcels"
            observations.append({"country": code, "year": year, "period": str(year),
                                 "frequency": "annual", "metric": metric, "value": value,
                                 "unit": unit, "source": "upu", "scope": scope})

# Derive international balances only from matching, explicitly reported flows.
# Zero is a reported value; a missing flow must never be treated as zero.
reported = {(o["country"], o["year"], o["metric"]): o for o in observations}
for row in revenue_breakdown:
    total = reported.get((row["country"], row["year"], "revenue"))
    if total is None or total["value"] < 0:
        continue
    # A missing class is not zero, and rounded shares are not normalized to 100.
    row["value"] = total["value"] * row["share"] / 100
    row["basis"] = "derived"
    subset = " Philately overlaps the main classes and must not be added to them." if row["group"] == "subset" else ""
    row["scope"] = (
        f"Derived {row['category']} revenue = UPU 5.1 operating revenue × published "
        f"UPU 6.x share ({row['share']}%) / 100, same designated operator/year; "
        "amount is not directly reported; source share is rounded, no normalization; "
        "domestic and international services combined, not domestic-only." + subset)
    observations.append({
        "country": row["country"], "year": row["year"], "period": row["period"],
        "frequency": "annual", "metric": "revenue_" + row["category"],
        "value": row["value"], "unit": "SDR", "source": "upu", "scope": row["scope"]
    })

for country in countries:
    for year in range(2020, 2025):
        for product in ["letters", "parcels", "express"]:
            inbound = reported.get((country["code"], year, product + "_imports"))
            outbound = reported.get((country["code"], year, product + "_exports"))
            if inbound is not None and outbound is not None:
                observations.append({**outbound, "metric": product + "_balance",
                                     "value": outbound["value"] - inbound["value"],
                                     "scope": f"Derived {product} net item balance = international dispatch minus receipt; positive = net exporter; both flows reported for same operator scope and year"})
        for flow in ["imports", "exports"]:
            parts = [reported.get((country["code"], year, p + "_" + flow)) for p in ["letters", "parcels", "express"]]
            if all(p is not None for p in parts):
                observations.append({**parts[0], "metric": flow,
                                     "value": sum(p["value"] for p in parts),
                                     "scope": f"Derived {flow}: sum of letter-post, postal parcels and express international items; all three products reported; designated operator only"})
        # Use identical product coverage on both sides of the total balance.
        parts = [reported.get((country["code"], year, p + "_" + flow))
                 for p in ["letters", "parcels", "express"] for flow in ["imports", "exports"]]
        if all(p is not None for p in parts):
            value = sum(reported[(country["code"], year, p + "_exports")]["value"] -
                        reported[(country["code"], year, p + "_imports")]["value"]
                        for p in ["letters", "parcels", "express"])
            observations.append({**parts[0], "metric": "balance", "value": value,
                                 "scope": "Derived total net item balance = exports minus imports across letters, postal parcels and express; all six flows reported for same designated operator/year; not monetary trade balance"})

# Published whole-market series remain separate from designated-operator totals.
for year, volume in zip(range(2020, 2025), [4044, 3810, 3628, 3936, 4214]):
    observations.append({"country": "GB", "year": year, "period": f"FY {year}-{str(year+1)[-2:]}",
                         "frequency": "annual", "metric": "parcels", "value": volume * 1_000_000,
                         "unit": "items", "source": "ofcom",
                         "scope": "Measured UK whole market including international; financial year April–March; 2024-25 release vintage"})
for metric, value, unit in [("parcels", 1_700_000_000, "items"), ("letters", 5_500_000_000, "items")]:
    observations.append({"country": "FR", "year": 2024, "period": "2024", "frequency": "annual",
                         "metric": metric, "value": value, "unit": unit, "source": "arcep",
                         "scope": "Rounded published headline; France and export; all surveyed operators; revenue for all addressed objects"})

# Arcep 2024 observatory, p.6/32: millions of EUR excluding VAT, 2020–2024.
# Preserve reported rounded cells rather than force class sums to match the total.
arcep_totals = [14967, 16159, 15817, 15466, 15537]
arcep_classes = {
    "letters": ([5817, 6008, 5691, 5154, 4980], [239, 261, 257, 237, 229]),
    "parcels": ([7265, 8084, 8021, 8158, 8389], [1307, 1467, 1533, 1551, 1586]),
    "press": ([325, 325, 300, 353, 340], [14, 14, 14, 14, 13]),
}
for index, year in enumerate(range(2020, 2025)):
    total = arcep_totals[index] * 1_000_000
    observations.append({
        "country": "FR", "year": year, "period": str(year), "frequency": "annual",
        "metric": "revenue", "value": total, "unit": "EUR", "source": "arcep",
        "scope": "Arcep 2024 observatory p.6/32: total addressed postal market, France (including imports) and exports; millions EUR excluding VAT converted to EUR; not operator-wide operating revenue"})
    for category, (france, export) in arcep_classes.items():
        amount = (france[index] + export[index]) * 1_000_000
        scope = ("Arcep 2024 observatory p.6/32: derived sum of published rounded France "
                 "(including imports) and export class revenues; millions EUR excluding VAT "
                 "converted to EUR. Class sums may differ from published total through rounding.")
        if category == "parcels":
            scope += " Includes ordinary parcels, express parcels and small packets; express is not separately reported."
        revenue_breakdown.append({
            "country": "FR", "year": year, "period": str(year), "source": "arcep",
            "category": category, "share": amount / total * 100, "value": amount,
            "unit": "EUR", "basis": "derived", "group": "main", "scope": scope})
        observations.append({
            "country": "FR", "year": year, "period": str(year), "frequency": "annual",
            "metric": "revenue_" + category, "value": amount, "unit": "EUR",
            "source": "arcep", "scope": scope})
    amount = [413, 489, 446, 351, 284][index] * 1_000_000
    scope = "Arcep 2024 observatory p.6/32: directly reported unaddressed-advertising revenue; outside addressed-market total, not an additive part of that mix; EUR excluding VAT"
    revenue_breakdown.append({
        "country": "FR", "year": year, "period": str(year), "source": "arcep",
        "category": "unaddressed", "share": None, "value": amount, "unit": "EUR",
        "basis": "reported", "group": "outside", "scope": scope})
    observations.append({
        "country": "FR", "year": year, "period": str(year), "frequency": "annual",
        "metric": "revenue_unaddressed", "value": amount, "unit": "EUR",
        "source": "arcep", "scope": scope})
for period, letters, parcels in [("2024 Q3", 806045, 542325), ("2024 Q4", 815075, 641262)]:
    for metric, value in [("letters", letters), ("parcels", parcels)]:
        observations.append({"country": "KE", "year": 2024, "period": period, "frequency": "quarterly",
                             "metric": metric, "value": value, "unit": "items", "source": "ca-kenya",
                             "scope": "PCK designated postal operator, domestic; calendar quarters; Table 14 (fiscal Q1/Q2 2024-25)"})
sources = [
    {"id": "upu", "name": "Universal Postal Union", "url": UPU, "frequency": "Annual", "status": "Imported snapshot", "coverage": f"{len(countries)} countries · 2020–2024", "description": "Postal Statistics 2024 country tables: domestic letters/parcels/express; international dispatch and receipt by product (9.3–9.4, 10.2–10.3, 10.5–10.6); licensed/authorized/declared operators (2.1); staff, permanent offices and revenue in SDR. Product net balance = dispatch minus receipt. All-product totals require all three products; total net balance requires all six flows. Missing/footnoted cells excluded. Operators reflect national regulatory definitions, not a competition/concentration measure. Collection cutoff 31 July 2025."},
    {"id": "ofcom", "name": "Ofcom · United Kingdom", "url": OF, "frequency": "Annual", "status": "Imported snapshot", "coverage": "United Kingdom · FY 2020-21–2024-25", "description": "Total measured parcels including international, operator returns / Ofcom estimates. Millions converted to items. Fiscal years April–March. Historical release vintage; later revisions may differ. Not comparable to UPU domestic operator-only volumes."},
    {"id": "arcep", "name": "Arcep · France", "url": AR, "frequency": "Annual", "status": "Imported snapshot", "coverage": "France · revenues 2020–2024; volumes 2024", "description": "Official 2024 postal observatory, published 14 October 2025. Revenue tables p.6/32 cover 2020–2024 in millions EUR excluding VAT (converted to EUR). Main classes: letter correspondence, parcels including express/small packets, postal press; class revenues sum the published France (including imports) and export cells. Unaddressed advertising is outside the addressed-market total. Express revenue is not separately reported. Published rounding can cause small total/mix differences. Annual, not quarterly."},
    {"id": "ca-kenya", "name": "Communications Authority of Kenya", "url": KE, "frequency": "Quarterly", "status": "Imported snapshot", "coverage": "Kenya · calendar Q3–Q4 2024", "description": "Sector Statistics Q2 FY 2024/25, Table 14: PCK domestic letters and parcels. Original fiscal Jul–Sep and Oct–Dec converted to calendar Q3/Q4. Private couriers not included. Releases may revise prior observations."},
    {"id": "eurostat", "name": "Eurostat · European Union", "url": "https://ec.europa.eu/eurostat", "frequency": "Varies by dataset", "status": "Reference only", "coverage": "European Union", "description": "Regional statistical organisation for future harmonised contextual indicators. No observations from Eurostat have been imported into this release."},
]
sources[0]["description"] += (
    " Revenue mix: UPU 6.1–6.4 reported percentages for letters, parcels/logistics, "
    "financial and other services. Class amounts derive from the same-year 5.1 total "
    "and rounded percentages, without normalization. Shares remain available if the "
    "total is missing. UPU 6.5 philately overlaps the main classes and is excluded "
    "from additive mixes. Express revenue is not separately identified in these tables.")
payload = {"countries": sorted(countries, key=lambda c: c["name"]),
           "observations": observations, "sources": sources, "revenueBreakdown": revenue_breakdown,
           "notes": "Curated published snapshot, not a live feed. Global/regional figures are sums of reporting countries, not UPU global estimates. Coverage varies by indicator and year; aggregate changes can reflect reporting changes. UPU data cover designated operators, not total postal markets. Sources, units, scopes and annual/quarterly frequencies are kept separate. Annual observations are never interpolated into quarters. Regional groupings are geographic presentation groups, not official UPU groupings. National and regional-source expansion and automated refresh remain future work."}
out = Path(sys.argv[3]) if len(sys.argv) > 3 else Path("artifacts/api-server/src/data/postal-dataset.json")
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
print(f"Imported {len(countries)} countries and {len(observations)} observations to {out}")
