# Updating Postal Observatory data

Postal Observatory is a static site. It has no production database and does not need a live API server. The approved, normalized snapshot is bundled as a compressed public data asset; the source workbook is not part of the site build.

## Review and release a new UPU workbook

1. Save the new UPU Country Facts workbook locally. Do not copy the raw workbook into the published site folder.
2. From the repository root, run:

   ```bash
   python scripts/import-upu-country-facts.py /path/to/new-upu-workbook.xlsx \
     artifacts/postal-observatory/public/data/postal-dataset.json.gz \
     --compare artifacts/postal-observatory/public/data/postal-dataset.json.gz \
     --report data-releases/upu-import-review.md
   ```

   The importer reads only `COUNTRY_FACTS`, `DIM_COUNTRY`, and `DIM_INDICATOR`. It deliberately skips the six duplicate regional tabs. The original snapshot is read for comparison before the compressed asset is replaced.
3. Review `data-releases/upu-import-review.md`. Resolve unmatched countries, duplicate keys, unmapped labels, invalid values and unexpected revisions. In particular, the extract received in December 2026 contained the undocumented label `9.9b` and the error-like label `ERR_CCPFEM[AN]`; these are reported and excluded rather than guessed.
4. Review the normalized data change and release report, then commit both in a pull request. Do not include the raw workbook.
5. Let the Pages workflow validate and build the pull request. After review and merge to `main`, the workflow publishes the static site. Configure repository Pages to use **GitHub Actions** and require pull-request review on `main` if deployment should always have an explicit human approval.
6. To restore a release, revert the commit that updated the compressed snapshot and report, then merge the revert through the same review process.

The app reads the available years and indicator catalog from the selected snapshot. New years therefore do not require hand-editing a year list. New indicators with unknown definitions remain excluded until their meaning and unit are verified and added to the importer mapping.

## Local development

The Replit preview also reads the same static snapshot. The API artifact is retained as a development compatibility endpoint and decompresses that same file; it is not required by the GitHub Pages site.
