# Postal Observatory

Interactive global postal-sector analytics with official-source snapshots, country drill-downs and comparable market series.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the optional local compatibility API
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Postal Observatory's static site and Pages build do not require a database connection.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- Shared DB package: PostgreSQL + Drizzle ORM (not required by this static site)
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

Global and regional reporting-country subtotals, country profiles, up to four-country comparisons, source/metric/year/frequency filters, CSV exports and source methodology. Express volumes, national operator counts, and international dispatch/receipt and net balances are available by product. Net balance is exports minus imports in items, not monetary trade; combined balances require all six flows and global comparisons use matched country coverage.

The site is a static app for GitHub Pages and has no production database/API dependency. The compressed, normalized dataset is committed with the app; the raw UPU workbook is not shipped. GitHub Actions checks pull requests and publishes only after changes reach `main`. See `docs/data-updates.md` for the manual workbook review and release process. The Replit API artifact remains a local compatibility endpoint and reads the same static snapshot.

The current UPU Country Facts snapshot covers 2014–2024 and 214 reporting administrations. It is complemented by available national sources such as Ofcom, Arcep and Kenya PCK. Quarterly and annual series remain separate. Eurostat is currently reference-only. Never combine designated-operator figures with whole-market data or different currencies, or annual and quarterly frequencies.

Revenue analysis uses UPU 6.1–6.4 class shares and derives amounts from the same-year operating revenue; share-only records survive missing totals. Philately is an overlapping subset, never an extra additive class. Arcep revenue tables provide 2020–2024 letters, parcels and postal press, with unaddressed advertising outside the addressed-market total. Express revenue is not separately identified in the imported sources. Weighted revenue mixes must use matched reporting coverage and retain reporting/rounding differences instead of normalizing them away.

UPU workbook refreshes read `COUNTRY_FACTS`, `DIM_COUNTRY` and `DIM_INDICATOR`; six regional sheets duplicate country rows and must not be imported again. Keep workbook information markers, source notes, units and scopes. Do not guess mappings for undocumented labels: list them in the review report and exclude them until their meaning is verified.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
