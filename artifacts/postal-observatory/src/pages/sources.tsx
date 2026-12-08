import type { PostalDataset } from '@workspace/api-client-react';
import { ExternalLink, Database, BookOpen } from 'lucide-react';
import { DataGate, PageHeader, Panel, usePageMeta } from '@/components/observatory';
import { metricMeta, fmtFull } from '@/lib/postal';
import { cn } from '@/lib/utils';

export default function SourcesPage() {
  usePageMeta('Sources & methodology', 'Source catalog for the Postal Observatory: imported official statistics versus reference-only sources, coverage, frequency and comparison rules.');
  return <DataGate>{(ds) => <Sources ds={ds} />}</DataGate>;
}

const RULES = [
  ['UPU is the foundation', 'The UPU Country Facts extract provides the default annual series for designated operators across the available release years. National regulators complement it, never overwrite it.'],
  ['One source per comparison', 'Designated-operator figures (UPU) and whole-market or regulator figures (e.g. Ofcom, ARCEP) describe different things. Charts and subtotals always use a single source.'],
  ['Units are never mixed', 'Revenue in SDR, GBP and EUR is shown in its published unit. No currency conversion is applied and subtotals only add like units.'],
  ['Subtotals, not world totals', 'Aggregates are labelled reporting-countries or covered-markets subtotals. Countries that did not report are excluded, not estimated.'],
  ['Unavailable is not zero', 'A missing observation is shown as a dash or "unavailable". Nothing is imputed, interpolated or carried forward.'],
  ['Like-for-like change', 'Year-on-year change uses only countries reporting both years; trends use a balanced panel of countries reporting every year.'],
  ['Operator counts are not market shares', 'Postal operators (UPU 2.1) counts licensed, authorized or declared operators in the national market. Licensing regimes and reporting definitions differ widely; counts alone do not measure openness, effective competition or volume concentration.'],
  ['International flows, in items', 'Imports = items received from abroad, exports = items dispatched abroad, both by the designated operator. Net balance = exports minus imports in items, not money. Positive = net exporter, negative = net importer.'],
  ['Balances need both sides', 'A product balance exists only where both flows are reported. Totals need letters, parcels and express all reported; the total balance needs all six. Global flow sums use a matched cohort of countries reporting both flows, so totals from different reporters are never subtracted.'],
  ['Signed metrics get signed treatment', 'For net balances, map bubbles show absolute magnitude with colour for direction, charts use a zero line, shares and concentration are suppressed, and changes are absolute items. Percent changes and indexes are disabled because a balance can cross zero.'],
  ['Revenue by class, one source at a time', 'UPU 6.1–6.4 publish shares of operating revenue for letters, parcels & logistics, financial and other services. Amounts are derived as UPU 5.1 revenue x share / 100, only where the same country and year total exists; otherwise the share is shown alone. ARCEP class amounts (letters, parcels, press) are sums of published rounded cells in EUR, so they are marked derived and may differ from the exact published addressed total by about 1m; shares are taken against that exact total. Financial and other UPU classes are non-mail services kept for reconciliation to the operator total.'],
  ['Subsets and outside rows never join the mix', 'UPU philately (6.5) overlaps other classes and ARCEP unaddressed advertising sits outside the addressed market. Both are shown as separate rows and never added to the main composition.'],
  ['Express revenue is not separately reported', 'UPU publishes no separate express revenue and ARCEP includes express within parcels. No split is invented and revenue is never apportioned by volumes.'],
  ['Weighted composition, matched cohort', 'Regional mix = class totals / total revenue across countries reporting every main class plus the total in the same currency. Missing classes are not zero and shares are never averaged country by country. Published shares may sum slightly off 100 due to rounding; the actual difference is shown.'],
  ['Quarterly where published', 'Quarterly selection appears only for sources that publish quarterly series, and is never summed into annual figures.'],
];

function Sources({ ds }: { ds: PostalDataset }) {
  const stats = (id: string) => {
    const o = ds.observations.filter((x) => x.source === id);
    return { n: o.length, countries: new Set(o.map((x) => x.country)).size, periods: [...new Set(o.map((x) => x.period))].sort(), metrics: [...new Set(o.map((x) => x.metric))] };
  };
  const imported = ds.sources.filter((s) => stats(s.id).n > 0);
  const reference = ds.sources.filter((s) => stats(s.id).n === 0);

  return (
    <>
      <PageHeader kicker={`${ds.sources.length} sources · snapshot dataset`} title="Where every figure comes from.">
        This is a curated snapshot of official publications. It is refreshed manually; there is no automated sync.
        {ds.release && <span className="block mt-1 font-mono text-xs">Release {ds.release.name} · {ds.release.id} · imported {new Date(ds.release.importedAt).toLocaleDateString('en-GB')} · {ds.release.countryCount} countries · {ds.release.observationCount.toLocaleString()} observations · {ds.release.years.join(', ')}</span>}
      </PageHeader>

      <h2 className="font-mono text-[11px] uppercase tracking-[0.22em] text-muted-foreground mb-3 flex items-center gap-2"><Database className="h-3.5 w-3.5" /> Imported · {imported.length}</h2>
      <div className="grid md:grid-cols-2 gap-4 mb-10">
        {imported.map((s, i) => {
          const st = stats(s.id);
          return (
            <article key={s.id} className={cn('rise rounded-xl border bg-card p-5 relative overflow-hidden', i === 0 ? 'md:col-span-2 border-[hsl(8_78%_52%/.5)]' : 'border-card-border')} data-testid={`card-source-${s.id}`}>
              {i === 0 && <div className="airmail absolute top-0 left-0 right-0 h-1" />}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent-foreground">{s.id} · {s.frequency} · {s.status} · {ds.missingObservations.filter((m) => m.source === s.id).length} recorded gaps</p>
                  <h3 className="font-display text-xl font-semibold mt-1">{s.name}</h3>
                </div>
                <a href={s.url} target="_blank" rel="noreferrer" className="shrink-0 h-8 px-3 rounded-md border border-input text-xs inline-flex items-center gap-1.5 hover:bg-muted" data-testid={`link-source-${s.id}`}>Publisher <ExternalLink className="h-3 w-3" /></a>
              </div>
              <p className="text-sm text-muted-foreground mt-2 leading-relaxed">{s.description}</p>
              <p className="text-xs mt-2"><span className="text-muted-foreground">Coverage:</span> {s.coverage}</p>
              <dl className="grid grid-cols-3 gap-px bg-border rounded-md overflow-hidden mt-4 text-center">
                <div className="bg-muted/50 py-2"><dt className="text-[10px] font-mono uppercase text-muted-foreground">Observations</dt><dd className="font-display text-lg tnum">{fmtFull(st.n)}</dd></div>
                <div className="bg-muted/50 py-2"><dt className="text-[10px] font-mono uppercase text-muted-foreground">Countries</dt><dd className="font-display text-lg tnum">{st.countries}</dd></div>
                <div className="bg-muted/50 py-2"><dt className="text-[10px] font-mono uppercase text-muted-foreground">Periods</dt><dd className="font-display text-lg tnum">{st.periods.length > 1 ? `${st.periods[0]}–${st.periods[st.periods.length - 1]}` : st.periods[0]}</dd></div>
              </dl>
              <div className="flex flex-wrap gap-1 mt-3">{st.metrics.map((m) => <span key={m} className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-secondary">{m}</span>)}</div>
            </article>
          );
        })}
      </div>

      {reference.length > 0 && (
        <>
          <h2 className="font-mono text-[11px] uppercase tracking-[0.22em] text-muted-foreground mb-3 flex items-center gap-2"><BookOpen className="h-3.5 w-3.5" /> Reference only · not imported · {reference.length}</h2>
          <div className="grid md:grid-cols-2 gap-4 mb-10">
            {reference.map((s) => (
              <article key={s.id} className="perf rounded-xl p-5 bg-muted/30" data-testid={`card-source-${s.id}`}>
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{s.id} · {s.frequency} · {s.status}</p>
                <h3 className="font-display text-lg font-semibold mt-1">{s.name}</h3>
                <p className="text-sm text-muted-foreground mt-1.5">{s.description}</p>
                <p className="text-xs mt-2"><span className="text-muted-foreground">Coverage:</span> {s.coverage}</p>
                <a href={s.url} target="_blank" rel="noreferrer" className="mt-3 text-xs inline-flex items-center gap-1 underline underline-offset-2" data-testid={`link-source-${s.id}`}>Visit publisher <ExternalLink className="h-3 w-3" /></a>
              </article>
            ))}
          </div>
        </>
      )}

      <div className="grid lg:grid-cols-5 gap-5">
        <Panel title="Methodology" sub="Rules applied throughout the product" className="lg:col-span-3">
          <ol className="space-y-4">
            {RULES.map(([h, b], i) => (
              <li key={h} className="grid grid-cols-[2rem_1fr] gap-3">
                <span className="font-mono text-xs text-accent-foreground pt-0.5">{String(i + 1).padStart(2, '0')}</span>
                <div><p className="font-semibold text-sm">{h}</p><p className="text-sm text-muted-foreground leading-relaxed">{b}</p></div>
              </li>
            ))}
          </ol>
        </Panel>
        <div className="lg:col-span-2 space-y-5">
          <Panel title="Indicator catalog" sub={`${ds.indicators.length} UPU-first indicator definitions. Units are shown explicitly because one display concept can have distinct reporting metrics.`}>
            <dl className="space-y-3">
              {ds.indicators.map((d) => <div key={d.metric} className="border-b border-border/60 pb-2 last:border-0"><dt className="text-sm font-semibold">{d.name} <span className="font-mono text-[10px] text-muted-foreground">{d.code} · {d.unit}</span></dt><dd className="text-xs text-muted-foreground leading-relaxed">{metricMeta(ds, d.metric).explain} <span className="font-mono">Section: {d.section} · Group: {d.group} · Summary: {d.aggregation}</span></dd></div>)}
            </dl>
          </Panel>
          {ds.notes && <Panel title="Dataset notes"><p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line" data-testid="text-notes">{ds.notes}</p></Panel>}
        </div>
      </div>
    </>
  );
}
