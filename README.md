# Postal Observatory

Postal Observatory is a static dashboard for exploring postal-sector statistics. The approved compressed dataset is bundled with the web app, so the published site does not depend on a production API or database.

## Local development

Install workspace dependencies with `pnpm install`, then start the dashboard with:

```sh
pnpm --filter @workspace/postal-observatory run dev
```

## Data releases

See [docs/data-updates.md](docs/data-updates.md) for the workbook review, validation, and GitHub Pages release process. The Pages workflow builds pull requests for review and publishes successful builds from `main`.
