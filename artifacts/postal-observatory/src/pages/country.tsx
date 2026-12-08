import { useMemo, useState } from 'react';
import { Link, useParams } from 'wouter';
import type { PostalDataset } from '@workspace/api-client-react';
import { Bar, BarChart, CartesianGrid, Cell, Line, ReferenceLine, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowLeft, Download, GitCompare, MapPin } from 'lucide-react';
import { DataGate, PageHeader, Panel, EmptyNote, tooltipStyle, usePageMeta, useFilters } from '@/components/observatory';
import { WorldMap } from '@/components/world-map';
import { CountryFlows } from '@/components/international-flows';
import { CountryRevenue } from '@/components/revenue-analysis';
import {
  CORE_METRICS, annualSeries, isSigned, fmtSigned, POS, NEG, downloadCsv, fmtCompact, fmtFull, fmtPct, pctChange, sliceObs, sourceLabel, type Metric,
  metricMeta, yearsFor, yearsInDataset, indicator, unitsFor, preferredUnit,
} from '@/lib/postal';
import { cn } from '@/lib/utils';

export default function CountryPage() {
  const { code = '' } = useParams<{ code: string }>();
  return <DataGate>{(ds) => <CountryView ds={ds} code={code.toUpperCase()} />}</DataGate>;
}

function CountryView({ ds, code }: { ds: PostalDataset; code: string }) {
  const country = ds.countries.find((c) => c.code === code);
  usePageMeta(country ? `${country.name} postal profile` : 'Country not found', country ? `Official postal indicators for ${country.name}, ${ds.release.years[0]}–${ds.release.years.at(-1)}, with source provenance.` : 'Unknown country code.');
  const { filters: f, set } = useFilters();
  const obs = useMemo(() => ds.observations.filter((o) => o.country === code), [ds, code]);
  const srcs = useMemo(() => [...new Set([...obs.map((o) => o.source), ...ds.missingObservations.filter((m) => m.country === code).map((m) => m.source)])], [obs, ds, code]);
  const [src, setSrc] = useState<string | null>(null);
  const source = src && srcs.includes(src) ? src : srcs.includes(f.source) ? f.source : srcs[0];
  const [metric, setMetric] = useState<Metric>(f.metric);
  const [unitSelection, setUnitSelection] = useState('');
  const [qSel, setQSel] = useState<string | null>(null);

  if (!country)
    return (
      <div className="py-16 max-w-md mx-auto"><EmptyNote title={`No country with code ${code}`}><Link href="/countries" className="underline">Back to directory</Link></EmptyNote></div>
    );

  const srcObs = obs.filter((o) => o.source === source);
  const annual = srcObs.filter((o) => o.frequency === 'annual');
  const quarterly = srcObs.filter((o) => o.frequency === 'quarterly');
  const metricsHere = [...new Set([...annual, ...quarterly].map((o) => o.metric))];
  const catalogMetrics = [...new Set([...(ds.indicators ?? []).map((i) => i.metric), ...metricsHere])];
  const activeMetric = catalogMetrics.includes(metric) ? metric : metricsHere[0];
  const activeUnits = activeMetric ? unitsFor(ds, source, activeMetric, 'annual') : [];
  const activeUnit = activeUnits.includes(unitSelection) ? unitSelection : activeMetric ? (preferredUnit(ds, code, activeMetric, source) || activeUnits[0] || '') : '';
  const series = activeMetric ? annualSeries(ds, code, activeMetric, source, activeUnit) : [];
  const profileYears = activeMetric ? yearsFor(ds, source, activeMetric).filter((y) => ds.observations.some((o) => o.country === code && o.source === source && o.metric === activeMetric && o.frequency === 'annual' && o.year === y && o.unit === activeUnit)) : [];
  const metricYears = activeMetric ? yearsFor(ds, source, activeMetric) : [];
  const profileYearButtons = metricYears.length ? metricYears : yearsInDataset(ds, source);
  const year = profileYears.includes(f.year) ? f.year : profileYears.at(-1) ?? metricYears.at(-1) ?? yearsInDataset(ds, source).at(-1) ?? f.year;
  const unit = series.find((s) => s.unit)?.unit ?? '';
  const signed = activeMetric ? isSigned(activeMetric) : false;
  // Quarterly: one metric (and therefore one unit) at a time, never mixed on one axis
  const qMetrics = [...new Set(quarterly.map((o) => o.metric))];
  const qMetric = (qSel && qMetrics.includes(qSel as Metric) ? qSel : activeMetric && qMetrics.includes(activeMetric) ? activeMetric : qMetrics[0]) as Metric | undefined;
  const qObs = quarterly.filter((o) => o.metric === qMetric);
  const qUnit = qObs[0]?.unit ?? '';
  const qPeriods = [...new Set(qObs.filter((o) => o.unit === qUnit).map((o) => o.period))].sort();
  const qRows = qPeriods.map((p) => ({ period: p, value: qObs.find((o) => o.period === p && o.unit === qUnit)?.value ?? null }));
  const qMissingActive = activeMetric && quarterly.length > 0 && !qMetrics.includes(activeMetric);
  const coreMetricsHere = CORE_METRICS.filter((m) => metricsHere.includes(m));
  const catalogSections = [...new Set(catalogMetrics.filter((m) => !coreMetricsHere.includes(m)).map((m) => indicator(ds, m)?.section || 'Other indicators'))];
  const missingCurrent = activeMetric ? ds.missingObservations.filter((m) => m.country === code && m.source === source && m.metric === activeMetric && m.year === year) : [];

  const rank = (() => {
    if (!activeMetric) return null;
    const s = sliceObs(ds, { ...f, source, metric: activeMetric, year, frequency: 'annual', region: 'all', unit: activeUnit || 'all' });
    const mine = s.find((o) => o.country === code);
    if (!mine) return null;
    const same = s.filter((o) => o.unit === mine.unit).sort((a, b) => b.value - a.value);
    return { pos: same.findIndex((o) => o.country === code) + 1, of: same.length, value: mine.value };
  })();

  return (
    <>
      <Link href="/countries" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4" data-testid="link-back-directory"><ArrowLeft className="h-4 w-4" /> Directory</Link>
      <PageHeader
        kicker={`${country.code} · ${country.region}`}
        title={country.name}
        aside={
          <div className="flex gap-2 flex-wrap">
            <Link href="/compare" onClick={() => localStorage.setItem('postal-observatory:compare-add', code)} className="h-10 px-4 rounded-md border border-input text-sm inline-flex items-center gap-2 hover:bg-muted" data-testid="link-compare-country">
              <GitCompare className="h-4 w-4" /> Compare
            </Link>
              <button disabled={!obs.length} onClick={() => downloadCsv(`postal-${code}.csv`, [['country', 'period', 'frequency', 'metric', 'indicator_code', 'indicator_label', 'value', 'unit', 'source', 'scope', 'info', 'remark', 'reference'], ...obs.map((o) => [o.country, o.period, o.frequency, o.metric, o.indicatorCode, o.indicatorLabel, o.value, o.unit, o.source, o.scope, o.info, o.remark, o.reference])])}
              className="h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm inline-flex items-center gap-2 disabled:opacity-40" data-testid="button-download-country">
              <Download className="h-4 w-4" /> CSV ({obs.length})
            </button>
          </div>
        }
      >
        <span className="inline-flex items-center gap-1.5 text-sm"><MapPin className="h-3.5 w-3.5" />{country.lat != null && country.lon != null ? `${country.lat.toFixed(1)}°, ${country.lon.toFixed(1)}° · ` : ''}{obs.length} observations across {srcs.length} source{srcs.length === 1 ? '' : 's'}</span>
      </PageHeader>

      {!obs.length ? (
        <EmptyNote title="No numeric observations imported for this country">
          The country is in the reference list but values remain unavailable, not zero.
          {ds.missingObservations.filter((m) => m.country === code).length > 0 && <span className="block mt-2">The release records {ds.missingObservations.filter((m) => m.country === code).length} missing source observations: {ds.missingObservations.filter((m) => m.country === code).slice(0, 4).map((m) => `${m.year} ${m.metric}${m.info || m.remark ? ` — ${m.info ?? m.remark}` : ''}`).join(' · ')}.</span>}
        </EmptyNote>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-5" role="tablist" aria-label="Source">
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mr-1">Source</span>
            {srcs.map((s) => (
              <button key={s} role="tab" aria-selected={s === source} onClick={() => setSrc(s)} data-testid={`tab-source-${s}`}
                className={cn('h-8 px-3 rounded-full text-xs border transition-all', s === source ? 'bg-primary text-primary-foreground border-primary' : 'border-input hover:bg-muted')}>
                {sourceLabel(ds, s)}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-2 text-xs">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Year</span>
              {[...new Set(profileYearButtons.concat(profileYears))].sort((a, b) => b - a).map((y) => (
                <button key={y} onClick={() => set({ year: y })} data-testid={`button-year-${y}`} className={cn('h-7 px-2 rounded font-mono tnum', y === year ? 'bg-accent text-accent-foreground' : 'hover:bg-muted')}>{y}</button>
              ))}
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 mb-5">
            {coreMetricsHere.map((m) => {
              const s = annualSeries(ds, code, m, source);
              const cur = s.find((x) => x.year === year);
              const prev = s.find((x) => x.year === year - 1);
              const ch = pctChange(cur?.value, prev?.value);
              const has = s.some((x) => x.value != null);
              return (
                <button key={m} onClick={() => has && setMetric(m)} disabled={!has} data-testid={`card-metric-${m}`}
                  className={cn('text-left rounded-xl border p-4 transition-all bg-card disabled:opacity-50 disabled:cursor-not-allowed', activeMetric === m ? 'border-[hsl(8_78%_52%)] ring-2 ring-[hsl(8_78%_52%/.2)] -translate-y-0.5' : 'border-card-border hover:-translate-y-0.5')}>
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{metricMeta(ds, m).label}</p>
                  <p className="font-display text-2xl font-semibold mt-1.5 tnum">{cur?.value != null ? fmtCompact(cur.value) : '—'}</p>
                  <p className="text-[11px] text-muted-foreground font-mono">{cur?.unit ?? (has ? `not reported ${year}` : 'not reported')}</p>
                  <div className="flex items-end justify-between mt-2 gap-2">
                    <span className={cn('text-xs font-mono tnum', ch == null ? 'text-muted-foreground' : ch >= 0 ? 'text-[hsl(168_45%_30%)]' : 'text-[hsl(8_78%_44%)]')}>{fmtPct(ch)}</span>
                    <div className="h-7 w-20">
                      {has && (
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={s}><Line dataKey="value" stroke="hsl(222 55% 26%)" strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} /></LineChart>
                        </ResponsiveContainer>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <details className="mb-5 rounded-lg border border-card-border bg-card/60">
            <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between text-sm font-semibold">
              <span>Indicator catalogue <span className="ml-2 text-xs font-normal text-muted-foreground">{catalogMetrics.length} definitions · availability for {sourceLabel(ds, source)}</span></span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Open catalogue</span>
            </summary>
            <div className="border-t border-border px-4 py-4 space-y-4">
              {catalogSections.map((section) => (
                <div key={section}>
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">{section}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {catalogMetrics.filter((m) => !coreMetricsHere.includes(m) && (indicator(ds, m)?.section || 'Other indicators') === section).map((m) => {
                      const available = srcObs.some((o) => o.metric === m);
                      return <button key={m} onClick={() => setMetric(m)} data-testid={`button-catalog-metric-${m}`}
                        className={cn('h-8 px-2.5 rounded-md text-xs border transition-colors', activeMetric === m ? 'bg-primary text-primary-foreground border-primary' : 'border-input hover:bg-muted')}>
                        {metricMeta(ds, m).short}{indicator(ds, m)?.unit ? <span className="ml-1.5 opacity-70">{indicator(ds, m)?.unit}</span> : null}
                        <span className="ml-1.5 font-mono text-[9px] opacity-65">{available ? 'reported' : 'no data'}</span>
                      </button>;
                    })}
                  </div>
                </div>
              ))}
            </div>
          </details>

          <div className="grid lg:grid-cols-3 gap-5 mb-5">
        <Panel title={activeMetric ? `${metricMeta(ds, activeMetric).label}${profileYears.length ? `, ${profileYears[0]}–${profileYears.at(-1)}` : ''}` : 'Annual series'} sub={activeMetric ? `${sourceLabel(ds, source)} · ${unit}. Gaps are unreported years.` : undefined} className="lg:col-span-2"
          actions={activeUnits.length > 1 ? <label className="flex items-center gap-2 text-xs"><span className="text-muted-foreground font-mono uppercase">Unit</span><select value={activeUnit} onChange={(e) => setUnitSelection(e.target.value)} className="h-8 max-w-40 rounded-md border border-input bg-card px-2" data-testid="select-country-unit">{activeUnits.map((u) => <option key={u} value={u}>{u}</option>)}</select></label> : undefined}>
              {activeMetric && series.some((s) => s.value != null) ? (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={series.map((s) => ({ ...s, year: String(s.year) }))} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="hsl(38 22% 86%)" vertical={false} />
                      <XAxis dataKey="year" tick={{ fontSize: 12 }} stroke="hsl(222 14% 50%)" />
                      <YAxis tickFormatter={(v) => (signed ? fmtSigned(Number(v)) : fmtCompact(Number(v)))} tick={{ fontSize: 12 }} width={60} stroke="hsl(222 14% 50%)" />
                      {signed && <ReferenceLine y={0} stroke="hsl(222 55% 20%)" />}
                      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(40 28% 90% / .6)' }} formatter={(v) => [`${signed ? fmtSigned(Number(v), false) : fmtFull(Number(v))} ${unit}`, metricMeta(ds, activeMetric).short]} />
                      <Bar dataKey="value" fill="hsl(222 55% 26%)" radius={signed ? 3 : [4, 4, 0, 0]}>
                        {series.map((s) => <Cell key={s.year} fill={signed ? ((s.value ?? 0) >= 0 ? POS : NEG) : 'hsl(222 55% 26%)'} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyNote title="No annual series from this source" />}
              {activeMetric && <p className="text-xs text-muted-foreground mt-3">{metricMeta(ds, activeMetric).explain}</p>}
              {missingCurrent.length > 0 && <p className="text-xs mt-3 rounded-md bg-accent/60 text-accent-foreground px-3 py-2"><strong>Not reported in {year}.</strong> {missingCurrent.map((m) => [m.info, m.remark, m.reference].filter(Boolean).join(' · ')).filter(Boolean).join(' / ') || 'The source catalog records a missing observation; no value is plotted.'}</p>}
            </Panel>
            <Panel title="Position" sub={activeMetric ? (signed ? `Rank by net balance, ${year}: #1 = largest net exporter` : `Rank among reporting countries, ${year}`) : undefined}>
              {rank ? (
                <p className="mb-4"><span className="font-display text-5xl font-semibold text-[hsl(8_78%_46%)] tnum">#{rank.pos}</span> <span className="text-muted-foreground text-sm">of {rank.of} reporting{signed ? ` · ${fmtSigned(rank.value)} ${unit}` : ''}</span></p>
              ) : <p className="text-sm text-muted-foreground mb-4">Not ranked for {year}: no observation.</p>}
              <WorldMap countries={ds.countries.filter((c) => c.region === country.region && c.lat != null && c.lon != null)} obs={activeMetric ? sliceObs(ds, { ...f, source, metric: activeMetric, year, frequency: 'annual', region: country.region, unit: activeUnit || 'all' }) : []} highlight={code} signed={signed} />
              <p className="text-[11px] text-muted-foreground mt-2">{country.region} peers</p>
            </Panel>
          </div>

          {qRows.length > 0 && (
              <Panel title="Quarterly detail" sub={`${sourceLabel(ds, source)} · ${qMetric ? metricMeta(ds, qMetric).label : ''} in ${qUnit} · ${qPeriods[0]} – ${qPeriods[qPeriods.length - 1]}. One metric at a time so units never share an axis; not combined with annual figures.`} className="mb-5"
              actions={qMetrics.length > 1 ? (
                <div className="flex gap-1 flex-wrap justify-end">
                  {qMetrics.map((m) => (
                    <button key={m} onClick={() => setQSel(m)} className={cn('h-7 px-2.5 rounded-full text-[11px] border', m === qMetric ? 'bg-primary text-primary-foreground border-primary' : 'border-input hover:bg-muted')} data-testid={`button-quarter-metric-${m}`}>{metricMeta(ds, m).short}</button>
                  ))}
                </div>
              ) : undefined}>
              {qMissingActive && <p className="text-xs text-muted-foreground mb-2">{metricMeta(ds, activeMetric!).label}: no quarterly series published by this source. Quarterly unavailable.</p>}
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={qRows} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="hsl(38 22% 86%)" vertical={false} />
                    <XAxis dataKey="period" tick={{ fontSize: 12 }} stroke="hsl(222 14% 50%)" />
                    <YAxis tickFormatter={(v) => fmtCompact(Number(v))} tick={{ fontSize: 12 }} width={60} stroke="hsl(222 14% 50%)" />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${fmtFull(Number(v))} ${qUnit}`, qMetric ? metricMeta(ds, qMetric).short : '']} />
                    <Line dataKey="value" stroke="hsl(8 78% 52%)" strokeWidth={2.5} dot={{ r: 5 }} connectNulls={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          )}

          <CountryRevenue key={`rev-${code}-${source}-${year}`} ds={ds} code={code} source={source} initialYear={year} />

          <CountryFlows key={`${code}-${source}-${year}`} ds={ds} code={code} source={source} initialYear={year} />

          <Panel title="Observation ledger" sub="Every figure for this country, with scope and source.">
            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card"><tr className="border-b border-border text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  <th className="py-2 pr-3 font-normal">Period</th><th className="py-2 pr-3 font-normal">Metric</th><th className="py-2 pr-3 font-normal text-right">Value</th><th className="py-2 pr-3 font-normal">Source</th><th className="py-2 font-normal">Scope</th>
                </tr></thead>
                <tbody>
                  {[...obs].sort((a, b) => b.period.localeCompare(a.period) || a.metric.localeCompare(b.metric)).map((o, i) => (
                    <tr key={i} className="border-b border-border/50 hover:bg-muted/50">
                      <td className="py-2 pr-3 font-mono text-xs">{o.period}</td>
                      <td className="py-2 pr-3">{metricMeta(ds, o.metric).short}</td>
                      <td className="py-2 pr-3 text-right font-mono tnum">{fmtFull(o.value)} <span className="text-[10px] text-muted-foreground">{o.unit}</span></td>
                      <td className="py-2 pr-3 font-mono text-[11px] uppercase">{o.source}</td>
                      <td className="py-2 text-xs text-muted-foreground">{[o.scope, o.info, o.remark, o.reference].filter(Boolean).join(' · ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </>
  );
}
