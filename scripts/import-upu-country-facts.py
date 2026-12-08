#!/usr/bin/env python3
"""Import UPU Country Facts XLSX into the Observatory's reviewed static snapshot.

Usage:
  python scripts/import-upu-country-facts.py workbook.xlsx output.json
    [--compare previous.json] [--report release-report.md]

Uses only the Python standard library. The six regional sheets are intentionally
ignored because they duplicate COUNTRY_FACTS.
"""
from __future__ import annotations

import argparse
import hashlib
import gzip
import json
import math
import os
import re
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS_PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
TAG_ROW = f"{{{NS_MAIN}}}row"
BASE_COUNTRY_METRICS = {
    ("2.1", "number"): "operators",
    ("3.1", "number"): "employees",
    ("4.1", "number"): "offices",
    ("5.1", "sdr"): "revenue",
    ("5.1", "currency"): "revenue_local_currency",
    ("9.2", "number"): "letters",
    ("9.3", "number"): "letters_exports",
    ("9.4", "number"): "letters_imports",
    ("10.1", "number"): "express",
    ("10.2", "number"): "express_exports",
    ("10.3", "number"): "express_imports",
    ("10.4", "number"): "parcels",
    ("10.5", "number"): "parcels_exports",
    ("10.6", "number"): "parcels_imports",
}
REVENUE_SHARE_METRICS = {
    "6.1": ("revenue_share_letters", "letters", "Letter post"),
    "6.2": ("revenue_share_parcels_logistics", "parcels_logistics", "Parcels and logistics"),
    "6.3": ("revenue_share_financial", "financial", "Postal financial services"),
    "6.4": ("revenue_share_other", "other", "Other products"),
    "6.5": ("revenue_share_philately", "philately", "Philately"),
}
REVENUE_AMOUNT_METRICS = {
    "letters": "revenue_letters",
    "parcels_logistics": "revenue_parcels_logistics",
    "financial": "revenue_financial",
    "other": "revenue_other",
    "philately": "revenue_philately",
}
GROUPS = {
    "GENERAL INFORMATION": "general",
    "REGULATORY INFORMATION": "market",
    "STAFF": "market",
    "POSTAL ESTABLISHMENTS": "network",
    "POSTAL ESTABLISHMENTS ": "network",
    "FINANCIAL RESULTS": "revenue",
    "INCOME PER POSTAL PRODUCT": "revenue",
    "COLLECTION": "network",
    "DELIVERY": "service",
    "LETTER POST": "mail",
    "EXPRESS ITEMS AND POSTAL PARCELS": "mail",
    "OTHER TRAFFIC INFORMATION": "mail",
    "POSTAL FINANCIAL SERVICES": "financial",
}


def local_name(cell_ref: str) -> str:
    return "".join(ch for ch in cell_ref if ch.isalpha())


def shared_strings(archive: zipfile.ZipFile) -> list[str]:
    root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
    return ["".join(node.itertext()) for node in root]


def workbook_sheets(archive: zipfile.ZipFile, strings: list[str]) -> dict[str, str]:
    workbook = ET.fromstring(archive.read("xl/workbook.xml"))
    rels = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
    targets = {item.attrib["Id"]: item.attrib["Target"] for item in rels}
    found = {}
    for sheet in workbook.findall(f".//{{{NS_MAIN}}}sheet"):
        target = targets[sheet.attrib[f"{{{NS_REL}}}id"]].lstrip("/")
        if not target.startswith("xl/"):
            target = "xl/" + target
        found[sheet.attrib["name"]] = target
    required = {"DIM_COUNTRY", "DIM_INDICATOR", "COUNTRY_FACTS"}
    missing = required - found.keys()
    if missing:
        raise ValueError(f"Workbook is missing required sheets: {', '.join(sorted(missing))}")
    return found


def iter_sheet_rows(archive: zipfile.ZipFile, sheet_path: str, strings: list[str]):
    with archive.open(sheet_path) as stream:
        for _, row in ET.iterparse(stream, events=("end",)):
            if row.tag != TAG_ROW:
                continue
            record = {}
            for cell in row:
                if cell.tag != f"{{{NS_MAIN}}}c":
                    continue
                ref = cell.attrib.get("r", "")
                value_node = cell.find(f"{{{NS_MAIN}}}v")
                if value_node is None or value_node.text is None:
                    inline = cell.find(f"{{{NS_MAIN}}}is")
                    value = "".join(inline.itertext()) if inline is not None else None
                else:
                    value = value_node.text
                    if cell.attrib.get("t") == "s":
                        value = strings[int(value)]
                if value is not None:
                    record[local_name(ref)] = value
            yield record
            row.clear()


def read_sheet(archive, path, strings):
    iterator = iter_sheet_rows(archive, path, strings)
    try:
        header = next(iterator)
    except StopIteration:
        return []
    return [({header.get(col, col): value for col, value in row.items()}) for row in iterator]


def indicator_code(full_label: str) -> str:
    match = re.match(r"^\s*(\d+(?:\.\d+)?[a-z]?)\b", full_label, re.I)
    return match.group(1).lower() if match else ""


def unit_key(unit: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", unit.casefold())


def slug(value: str) -> str:
    value = value.casefold().replace("²", "2").replace("%", "percent")
    return re.sub(r"[^a-z0-9]+", "_", value).strip("_")[:60]


def aggregator(indicator: dict) -> str:
    unit = indicator["unit"].casefold()
    kind = indicator["type"].casefold()
    name = indicator["name"].casefold()
    if unit in {"percentage", "percent"} or any(word in kind for word in ("average", "conversion", "quality", "tariff", "tarrif")):
        return "median"
    if "average" in name or "percentage" in name or "rate of exchange" in name or "tariff" in name or "target" in name or "performance level" in name or "quality standard" in name:
        return "median"
    return "sum"


def geography(value: str | None) -> str:
    region = (value or "").split("(", 1)[0].strip().casefold()
    if region == "africa":
        return "Africa"
    if region == "europe":
        return "Europe"
    if region in {"latin america & caribbean", "latin america and caribbean"}:
        return "Latin America & Caribbean"
    if region in {"americas", "north america"}:
        return "North America"
    if region == "oceania":
        return "Asia Pacific"
    if region == "asia":
        subregion = value.partition("(")[2].rstrip(")").casefold()
        return "Europe & Central Asia" if subregion in {"western asia", "central asia"} else "Asia Pacific"
    return "Unassigned"


def numeric(value: str | None):
    if value is None or not value.strip():
        return None
    try:
        parsed = float(value.replace(",", "").strip())
        return parsed if math.isfinite(parsed) else None
    except ValueError:
        return None


def indicator_metric(indicator: dict) -> str:
    code = indicator["code"]
    unit = unit_key(indicator["unit"])
    known = BASE_COUNTRY_METRICS.get((code, unit))
    if known:
        return known
    for share_code, (metric, _, _) in REVENUE_SHARE_METRICS.items():
        if code == share_code:
            return metric
    return f"upu_{slug(code)}_{slug(indicator['unit'])}"


def load_workbook(path: Path):
    with zipfile.ZipFile(path) as archive:
        strings = shared_strings(archive)
        sheets = workbook_sheets(archive, strings)
        countries_rows = read_sheet(archive, sheets["DIM_COUNTRY"], strings)
        indicator_rows = read_sheet(archive, sheets["DIM_INDICATOR"], strings)
        facts_rows = read_sheet(archive, sheets["COUNTRY_FACTS"], strings)
        props = {}
        if "docProps/core.xml" in archive.namelist():
            core = ET.fromstring(archive.read("docProps/core.xml"))
            for node in core.iter():
                if node.tag.endswith("}modified") and node.text:
                    props["modified"] = node.text
                    break
    countries = {}
    for row in countries_rows:
        name, code = row.get("Country"), row.get("ISO-2")
        if not name or not code or name == "Country":
            continue
        code = code.upper().strip()
        if not re.fullmatch(r"[A-Z]{2}", code):
            continue
        countries[name.strip()] = {
            "code": code,
            "name": name.strip(),
            "region": geography(row.get("Geographic Region")),
            "currency": (row.get("Currency") or "").strip() or None,
        }
    indicators = {}
    definition_duplicates = []
    for row in indicator_rows:
        label = (row.get("Indicator Code") or "").strip()
        if not label or label == "Indicator Code":
            continue
        entry = {
            "code": indicator_code(label),
            "label": label,
            "name": (row.get("Indicator Name") or label).strip(),
            "section": (row.get("Indicator Scope") or "Unclassified").strip(),
            "type": (row.get("Indicator Type") or "Unclassified").strip(),
            "unit": (row.get("Unit") or "Unspecified").strip(),
        }
        if label in indicators:
            definition_duplicates.append(label)
        indicators[label] = entry
    return countries, indicators, facts_rows, props


def build_dataset(workbook_path: Path, previous_path: Path | None):
    country_dim, indicator_dim, facts, workbook_props = load_workbook(workbook_path)
    if previous_path:
        if previous_path.suffix == ".gz":
            with gzip.open(previous_path, "rt", encoding="utf-8") as stream:
                previous = json.load(stream)
        else:
            previous = json.loads(previous_path.read_text())
    else:
        previous = {"countries": [], "observations": [], "sources": [], "revenueBreakdown": []}
    base_countries = {country["code"]: country for country in previous.get("countries", [])}
    countries = {}
    for code, old in base_countries.items():
        countries[code] = dict(old)
    admin_codes = set()
    for entry in country_dim.values():
        code = entry["code"]
        existing = base_countries.get(code, {})
        countries[code] = {
            "code": code,
            "name": entry["name"],
            "region": entry["region"],
            "lat": existing.get("lat"),
            "lon": existing.get("lon"),
        }

    definitions = {}
    for label, dim in indicator_dim.items():
        key = indicator_metric(dim)
        definitions[label] = key
    indicators = []
    for label, dim in indicator_dim.items():
        metric = definitions[label]
        indicators.append({
            "metric": metric,
            "code": dim["code"] or label,
            "name": dim["name"],
            "section": dim["section"],
            "type": dim["type"],
            "unit": dim["unit"],
            "group": GROUPS.get(dim["section"].upper(), "other"),
            "aggregation": aggregator(dim),
        })
    # Unmatched workbook labels are excluded from the catalog and listed in the
    # review report until their meaning and units are verified.

    observations = [o for o in previous.get("observations", []) if o.get("source") != "upu"]
    missing = [o for o in previous.get("missingObservations", []) if o.get("source") != "upu"]
    revenue_breakdown = [r for r in previous.get("revenueBreakdown", []) if r.get("source") != "upu"]
    sources = [s for s in previous.get("sources", [])]
    upu_source = next((s for s in sources if s["id"] == "upu"), None)
    if upu_source is None:
        upu_source = {
            "id": "upu",
            "name": "Universal Postal Union",
            "url": "https://www.upu.int/en/Postal-Solutions/Programmes-Services/Postal-statistics",
            "frequency": "Annual",
            "status": "Imported workbook",
            "coverage": "",
            "description": "",
        }
        sources.insert(0, upu_source)

    mapped_by_key = {}
    missing_by_key = {}
    unmapped_rows = Counter()
    country_name_misses = Counter()
    duplicate_keys = Counter()
    nonnumeric_rows = Counter()
    year_rows = Counter()
    facts_rows = 0
    marker_counts = Counter()
    for row in facts:
        name = (row.get("Administrations") or "").strip()
        year_text = (row.get("Years") or "").strip()
        label = (row.get("Items") or "").strip()
        if not name or not label or not year_text:
            continue
        try:
            year = int(float(year_text))
        except ValueError:
            nonnumeric_rows[f"Invalid year: {year_text}"] += 1
            continue
        facts_rows += 1
        year_rows[year] += 1
        country = country_dim.get(name)
        if country is None:
            country_name_misses[name] += 1
            continue
        admin_codes.add(country["code"])
        dim = indicator_dim.get(label)
        value = numeric(row.get("Value"))
        info = (row.get("Info") or "").strip() or None
        remark = (row.get("Remark") or "").strip() or None
        reference = (row.get("Ref.") or "").strip() or None
        if info:
            marker_counts[info] += 1
        if dim is None:
            unmapped_rows[(label, "numeric" if value is not None else (info or "blank"))] += 1
            continue
        metric = definitions[label]
        unit = dim["unit"]
        if unit.casefold() == "currency":
            unit = country.get("currency") or "Local currency (unspecified)"
        key = (country["code"], year, metric)
        if key in mapped_by_key or key in missing_by_key:
            duplicate_keys[key] += 1
            continue
        if value is None:
            missing_by_key[key] = {
                "country": country["code"], "year": year, "period": str(year),
                "metric": metric, "source": "upu", "info": info,
                "remark": remark, "reference": reference,
            }
            if row.get("Value") not in (None, ""):
                nonnumeric_rows[(label, row.get("Value"))] += 1
            continue
        observation = {
            "country": country["code"], "year": year, "period": str(year),
            "frequency": "annual", "metric": metric, "value": value,
            "unit": unit, "source": "upu",
            "scope": remark or f"UPU {dim['section']}; see indicator definition and reference notes",
            "indicatorCode": dim["code"] or label,
            "indicatorLabel": dim["name"],
            "info": info, "remark": remark, "reference": reference,
        }
        mapped_by_key[key] = observation

    observations.extend(mapped_by_key.values())
    missing.extend(missing_by_key.values())
    numeric_by_key = {(o["source"], o["country"], o["year"], o["metric"]): o for o in observations}

    # UPU international totals are complete-case derived totals, never treating
    # a missing product flow as zero.
    observed_pairs = sorted({(o["country"], o["year"]) for o in observations if o["source"] == "upu"})
    for code, year in observed_pairs:
        for direction in ("imports", "exports"):
            pieces = [numeric_by_key.get(("upu", code, year, f"{product}_{direction}"))
                      for product in ("letters", "parcels", "express")]
            if all(pieces):
                values_by_unit = defaultdict(list)
                for piece in pieces:
                    values_by_unit[piece["unit"]].append(piece)
                if len(values_by_unit) == 1:
                    unit, values = next(iter(values_by_unit.items()))
                    metric = direction
                    derived = {
                        "country": code, "year": year, "period": str(year), "frequency": "annual",
                        "metric": metric, "value": sum(p["value"] for p in values), "unit": unit,
                        "source": "upu", "scope": "Derived total from letter-post, parcel and express international flows; all components reported for the same designated operator/year.",
                        "indicatorCode": "derived", "indicatorLabel": "Complete-case international flow total",
                        "info": None, "remark": None, "reference": None,
                    }
                    observations.append(derived)
                    numeric_by_key[("upu", code, year, metric)] = derived
        inbound = numeric_by_key.get(("upu", code, year, "imports"))
        outbound = numeric_by_key.get(("upu", code, year, "exports"))
        if inbound and outbound and inbound["unit"] == outbound["unit"]:
            balance = {
                "country": code, "year": year, "period": str(year), "frequency": "annual",
                "metric": "balance", "value": outbound["value"] - inbound["value"],
                "unit": outbound["unit"], "source": "upu",
                "scope": "Derived international net balance = total exports minus total imports; all six product flows reported for the same designated operator/year.",
                "indicatorCode": "derived", "indicatorLabel": "Complete-case international net balance",
                "info": None, "remark": None, "reference": None,
            }
            observations.append(balance)
            numeric_by_key[("upu", code, year, "balance")] = balance
        for product in ("letters", "parcels", "express"):
            inbound = numeric_by_key.get(("upu", code, year, f"{product}_imports"))
            outbound = numeric_by_key.get(("upu", code, year, f"{product}_exports"))
            if inbound and outbound and inbound["unit"] == outbound["unit"]:
                metric = f"{product}_balance"
                observations.append({
                    "country": code, "year": year, "period": str(year), "frequency": "annual",
                    "metric": metric, "value": outbound["value"] - inbound["value"],
                    "unit": outbound["unit"], "source": "upu",
                    "scope": f"Derived {product} net balance = exports minus imports; both flows reported for the same designated operator/year.",
                    "indicatorCode": "derived", "indicatorLabel": f"Derived {product} net balance",
                    "info": None, "remark": None, "reference": None,
                })

    # UPU class shares and derived SDR amounts use reported 6.1–6.5 shares and
    # same-year 5.1 SDR revenue. The 6.5 philately share is an overlapping subset.
    upu_base_indicators = {i["metric"]: i for i in indicators}
    for share_code, (share_metric, category, label) in REVENUE_SHARE_METRICS.items():
        for o in [x for x in observations if x["source"] == "upu" and x.get("indicatorCode") == share_code]:
            share = o["value"]
            if not 0 <= share <= 100:
                continue
            total = numeric_by_key.get(("upu", o["country"], o["year"], "revenue"))
            amount = total["value"] * share / 100 if total else None
            group = "subset" if category == "philately" else "main"
            scope = o["scope"]
            if amount is not None:
                scope += " Class amount is derived from same-year UPU operating revenue (SDR) multiplied by the published share; rounded shares are not normalized."
                amount_observation = {
                    "country": o["country"], "year": o["year"], "period": o["period"],
                    "frequency": "annual", "metric": REVENUE_AMOUNT_METRICS[category],
                    "value": amount, "unit": "SDR", "source": "upu",
                    "scope": scope, "indicatorCode": share_code,
                    "indicatorLabel": f"Derived {label} revenue",
                    "info": o.get("info"), "remark": o.get("remark"),
                    "reference": o.get("reference"),
                }
                observations.append(amount_observation)
                numeric_by_key[("upu", o["country"], o["year"], amount_observation["metric"])] = amount_observation
            revenue_breakdown.append({
                "country": o["country"], "year": o["year"], "period": o["period"],
                "source": "upu", "category": category, "share": share, "value": amount,
                "unit": "SDR", "basis": "derived" if amount is not None else "share_only",
                "group": group, "scope": scope if amount is not None else
                f"UPU {share_code}: published {label} revenue share; no same-year operating revenue available to derive an amount.",
            })

    derived_indicators = [
        ("imports", "International imports (letters, parcels and express)", "EXPRESS ITEMS AND POSTAL PARCELS", "Items", "Number", "mail", "sum"),
        ("exports", "International exports (letters, parcels and express)", "EXPRESS ITEMS AND POSTAL PARCELS", "Items", "Number", "mail", "sum"),
        ("balance", "International net balance (exports minus imports)", "EXPRESS ITEMS AND POSTAL PARCELS", "Items", "Number", "mail", "sum"),
        ("letters_balance", "Letter-post net balance", "LETTER POST", "Items", "Number", "mail", "sum"),
        ("parcels_balance", "Parcel net balance", "EXPRESS ITEMS AND POSTAL PARCELS", "Items", "Number", "mail", "sum"),
        ("express_balance", "Express net balance", "EXPRESS ITEMS AND POSTAL PARCELS", "Items", "Number", "mail", "sum"),
        ("revenue_letters", "Derived letter-post revenue (SDR)", "INCOME PER POSTAL PRODUCT", "Derived amount", "SDR", "revenue", "sum"),
        ("revenue_parcels_logistics", "Derived parcels and logistics revenue (SDR)", "INCOME PER POSTAL PRODUCT", "Derived amount", "SDR", "revenue", "sum"),
        ("revenue_financial", "Derived postal financial services revenue (SDR)", "INCOME PER POSTAL PRODUCT", "Derived amount", "SDR", "revenue", "sum"),
        ("revenue_other", "Derived other postal revenue (SDR)", "INCOME PER POSTAL PRODUCT", "Derived amount", "SDR", "revenue", "sum"),
        ("revenue_philately", "Derived philately revenue (SDR, subset)", "INCOME PER POSTAL PRODUCT", "Derived amount", "SDR", "revenue", "sum"),
    ]
    existing_indicator_metrics = {i["metric"] for i in indicators}
    for metric, name, section, kind, unit, group, aggregation in derived_indicators:
        if metric not in existing_indicator_metrics:
            indicators.append({"metric": metric, "code": "derived", "name": name,
                               "section": section, "type": kind, "unit": unit,
                               "group": group, "aggregation": aggregation})

    years = sorted(year_rows)
    admin_names_by_code = {v["code"]: v["name"] for v in country_dim.values()}
    upu_source["coverage"] = f"{len(admin_codes)} reporting administrations · {years[0]}–{years[-1]}"
    upu_source["description"] = (
        f"Owner-provided UPU Country Facts extract, imported from COUNTRY_FACTS ({years[0]}–{years[-1]}). "
        "The six regional tabs duplicate this sheet and are not added. Numeric values retain the full "
        "indicator, unit and row notes; blank cells and ND/NA/NG markers remain unavailable. "
        "Local-currency figures retain each administration's currency. The two undocumented/error-like "
        "labels are excluded and listed in the importer review report.")

    digest = hashlib.sha256(workbook_path.read_bytes()).hexdigest()
    release = {
        "id": digest[:16],
        "name": workbook_path.name,
        "importedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "years": years,
        "countryCount": len(admin_codes),
        "observationCount": sum(o.get("source") == "upu" for o in observations),
    }
    notes = previous.get("notes", "")
    notes = (
        f"Curated snapshot · UPU Country Facts release {release['id']} imported from "
        f"{workbook_path.name}; years {years[0]}–{years[-1]}. UPU observations preserve row "
        "notes and missing-value status; no regional-sheet duplication. Other sources remain "
        "separate snapshots. Country coordinates are shown only where the existing reference "
        "data provides them. Aggregates are reporting-country subtotals, not UPU world estimates."
    )
    dataset = {
        "countries": sorted(countries.values(), key=lambda c: c["name"]),
        "observations": observations,
        "sources": sources,
        "notes": notes,
        "revenueBreakdown": revenue_breakdown,
        "indicators": indicators,
        "missingObservations": missing,
        "release": release,
    }
    report = make_report(dataset, previous, facts_rows, year_rows, admin_codes,
                         unmapped_rows, country_name_misses, duplicate_keys,
                         nonnumeric_rows, marker_counts)
    return dataset, report


def make_report(dataset, previous, facts_rows, year_rows, admin_codes,
                unmapped_rows, country_name_misses, duplicate_keys,
                nonnumeric_rows, marker_counts):
    old = {(o.get("country"), o.get("year"), o.get("metric")): o.get("value")
           for o in previous.get("observations", []) if o.get("source") == "upu"}
    new = {(o.get("country"), o.get("year"), o.get("metric")): o.get("value")
           for o in dataset["observations"] if o.get("source") == "upu"}
    overlap = old.keys() & new.keys()
    revised = [(key, old[key], new[key]) for key in overlap
               if not math.isclose(float(old[key]), float(new[key]), rel_tol=1e-10, abs_tol=1e-9)]
    by_metric = Counter(key[2] for key, _, _ in revised)
    unknown = Counter()
    for (label, state), n in unmapped_rows.items():
        unknown[(label, state)] += n
    years = sorted(year_rows)
    rows = [
        "# UPU workbook import review",
        "",
        f"- Release: `{dataset['release']['id']}` · {dataset['release']['name']}",
        f"- Years present: {years[0]}–{years[-1]} ({len(years)} years)",
        f"- Source rows: {facts_rows:,}",
        f"- Reporting administrations: {len(admin_codes):,}",
        f"- Mapped indicator definitions: {len(dataset['indicators']):,}",
        f"- Numeric observations (all sources in output): {len(dataset['observations']):,}",
        f"- Preserved missing UPU rows: {sum(1 for m in dataset['missingObservations'] if m.get('source') == 'upu'):,}",
        "",
        "## Review warnings",
        "",
        f"- Duplicate keys excluded: {sum(duplicate_keys.values()):,}",
        f"- Country names not matched to DIM_COUNTRY: {sum(country_name_misses.values()):,}",
        f"- Unmapped indicator rows excluded: {sum(unmapped_rows.values()):,}",
        f"- Non-numeric value cells: {sum(nonnumeric_rows.values()):,}",
        f"- Existing UPU values revised: {len(revised):,} across {len(by_metric):,} metrics",
    ]
    for (label, state), count in sorted(unmapped_rows.items()):
        rows.append(f"  - `{label}` ({state}): {count:,} rows")
    if nonnumeric_rows:
        for (label, value), count in nonnumeric_rows.most_common(10):
            rows.append(f"  - `{label}` value `{value}`: {count:,} rows")
    if country_name_misses:
        for name, count in country_name_misses.most_common(10):
            rows.append(f"  - Country `{name}`: {count:,} rows")
    if duplicate_keys:
        for (country, year, metric), count in duplicate_keys.most_common(10):
            rows.append(f"  - {country} {year} {metric}: {count:,} duplicate rows")
    if marker_counts:
        rows += ["", "## Source information markers", ""]
        rows += [f"- `{marker}`: {count:,} records" for marker, count in sorted(marker_counts.items())]
    if by_metric:
        rows += ["", "## Largest revision counts by metric", ""]
        rows += [f"- `{metric}`: {count:,}" for metric, count in by_metric.most_common(15)]
    if not previous.get("observations"):
        rows += ["", "No prior snapshot was provided for revision comparison."]
    rows += ["", "This report is a review aid. Resolve unmapped indicators, mismatched countries, duplicate keys, and unexpected revisions before publishing."]
    return "\n".join(rows) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--compare", type=Path, help="previous normalized dataset for change comparison")
    parser.add_argument("--report", type=Path, help="write a Markdown review report")
    args = parser.parse_args()
    if not args.workbook.is_file():
        parser.error(f"Workbook not found: {args.workbook}")
    try:
        dataset, report = build_dataset(args.workbook, args.compare)
    except (zipfile.BadZipFile, ET.ParseError, KeyError, ValueError) as error:
        print(f"Import failed: {error}", file=sys.stderr)
        return 2
    args.output.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(dataset, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
    with tempfile.NamedTemporaryFile("wb", dir=args.output.parent, delete=False) as temp:
        temp.write(gzip.compress(payload, compresslevel=9, mtime=0) if args.output.suffix == ".gz" else payload)
        temp_path = Path(temp.name)
    os.replace(temp_path, args.output)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(report, encoding="utf-8")
    print(f"Imported {len(dataset['indicators'])} indicator definitions, "
          f"{len(dataset['observations']):,} observations, "
          f"{len(dataset['missingObservations']):,} missing records, "
          f"{dataset['release']['countryCount']} administrations and "
          f"{len(dataset['release']['years'])} years to {args.output}")
    if args.report:
        print(f"Review report: {args.report}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
