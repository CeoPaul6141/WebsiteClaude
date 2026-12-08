---
name: UPU workbook import semantics
description: Non-obvious ingestion constraints found by inspecting the user's country-facts Excel extract.
---

Use `COUNTRY_FACTS` as the observation source, with the country and indicator dimension sheets as lookup tables. Do not append the six regional sheets.

**Why:** The supplied regional sheets repeat the country-facts records, with identical values. Appending them double-counts observations.

**How to apply:** Validate each future workbook's structure and duplicate keys before accepting it. Determine available years from the observations, not the filename.

Match the full textual indicator identifier together with its unit, not the floating-point indicator-number column.

**Why:** The workbook distinguishes operating revenue in SDR from operating revenue in local currency using full labels, while the displayed indicator numbering is ambiguous and its numeric metadata contains floating-point artifacts.

**How to apply:** Preserve source identifiers; map explicit aliases in a versioned indicator dictionary. Flag unknown identifiers for review instead of guessing or silently discarding them.

Retain the `Info`, `Remark`, and `Ref.` fields independently of the numeric value. Preserve blank values as missing rather than zero.

**Why:** The workbook records ND, NA, NG and VR markers and cross-references in separate fields. Scope remarks can restrict ostensibly market-wide indicators to the designated operator.

**How to apply:** Keep source qualifiers visible in validation, exports and analytical coverage rules. Resolve cross-referenced values explicitly, without assuming a reference supplies a numeric value.

Treat country classification metadata and operator/regulator directories as separately sourced reference information.

**Why:** Their presence in the supplied workbook does not establish that every enrichment is a UPU statistic, historically applicable, or a count of all licensed operators.

**How to apply:** Verify provenance and reference dates before using enrichment fields in published analysis; use the actual operator-count indicator for market counts.
