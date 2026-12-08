import { useMemo, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import type { PostalDataset } from '@workspace/api-client-react';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { DataGate, FilterBar, PageHeader, Panel, EmptyNote, tooltipStyle, useFilters, usePageMeta } from '@/components/observatory';
import { WorldMap } from '@/components/world-map';
import { GlobalFlows } from '@/components/international-flows';
import { GlobalRevenue } from '@/components/revenue-analysis';
import {
  REGION_COLORS, byUnit, countryMap, downloadCsv, filterSlug, findObs, fmtCompact, fmtFull, fmtPct,
  pctChange, sliceObs, sourceLabel, isSigned, fmtSigned, balanceWord, POS, NEG,
  metricMeta, yearsFor, metricAggregation, aggregate,
} from '@/lib/postal';

export default function DashboardPage() {
  usePageMeta('Global dashboard', 'Reporting-country postal statistics: letters, parcels, revenue, staff and offices from UPU and national regulators, with maps, trends, regional comparisons and rankings.');
  return <DataGate>{(ds) => <Dashboard ds={ds} />}</DataGate>;
}

function Dashboard({ ds }: { ds: PostalDataset }) {
  const { filters: f } = useFilters();
  const [, nav] = useLocation();
  const cm = useMemo(() => countryMap(ds), [ds]);
  const slice = useMemo(() => sliceObs(ds, f), [ds, f]);
  const units = byUnit(slice);
  const mainUnit = [...units.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  const main = mainUnit ? units.get(mainUnit)! : [];
  const otherUnits = [...units.keys()].filter((u) => u !== mainUnit);
  const aggregation = metricAggregation(ds, f.metric);
  const subtotal = aggregate(main.map((o) => o.value), aggregation) ?? 0;
  const sorted = [...main].sort((a, b) => b.value - a.value);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)].value : null;
  const inScope = ds.countries.filter((c) => f.region === 'all' || c.region === f.region);
  const timeLabel = f.frequency === 'annual' ? String(f.year) : f.period ?? '';
  const missingInView = ds.missingObservations.filter((m) =>
    m.source === f.source && m.metric === f.metric && (f.frequency === 'annual' ? m.year === f.year : m.period === f.period) &&
    (f.region === 'all' || cm.get(m.country)?.region === f.region),
  );
  const meta = metricMeta(ds, f.metric);
  const metricYears = yearsFor(ds, f.source, f.metric);
  const previousYear = [...metricYears].filter((y) => y < f.year).at(-1);
  const signed = isSigned(f.metric);
  const fv = (v: number | null | undefined) => (signed ? fmtSigned(v) : fmtCompact(v));

  // Like-for-like YoY: countries reporting both periods, same unit
  const yoy = useMemo(() => {
    if (f.frequency !== 'annual') return null;
    const currValues: number[] = [], prevValues: number[] = [];
    let n = 0;
    const movers: { code: string; pct: number; abs: number }[] = [];
    main.forEach((o) => {
      const p = previousYear === undefined ? undefined : findObs(ds, o.country, f.metric, f.source, 'annual', previousYear);
      if (p && p.unit === o.unit) {
         currValues.push(o.value); prevValues.push(p.value); n++;
        const pc = pctChange(o.value, p.value);
        if (signed) movers.push({ code: o.country, pct: 0, abs: o.value - p.value });
        else if (pc !== null) movers.push({ code: o.country, pct: pc, abs: o.value - p.value });
      }
    });
    const curr = aggregate(currValues, aggregation), prev = aggregate(prevValues, aggregation);
    return { pct: signed ? null : pctChange(curr, prev), abs: curr == null || prev == null ? null : curr - prev, n, movers: movers.sort((x, y) => (signed ? y.abs - x.abs : y.pct - x.pct)) };
  }, [ds, f, main, signed, previousYear, aggregation]);

  // Balanced panel trend
  const trend = useMemo(() => {
    if (!mainUnit || !metricYears.length) return { rows: [], n: 0, years: [] as number[] };
    const codes = inScope.map((c) => c.code).filter((code) =>
      metricYears.every((y) => findObs(ds, code, f.metric, f.source, 'annual', y)?.unit === mainUnit),
    );
    return {
      n: codes.length,
      years: metricYears,
      rows: metricYears.map((y) => ({ year: String(y), value: codes.length ? aggregate(codes.map((c) => findObs(ds, c, f.metric, f.source, 'annual', y)!.value), aggregation) : null })),
    };
  }, [ds, f.metric, f.source, mainUnit, inScope, metricYears.join('|'), aggregation]);

  const regional = useMemo(() => {
    const m = new Map<string, { value: number; n: number }>();
    main.forEach((o) => {
      const r = cm.get(o.country)?.region ?? 'Unassigned';
      const e = m.get(r) ?? { value: 0, n: 0 };
      m.set(r, { value: e.value + o.value, n: e.n + 1 });
    });
    return [...m.entries()].map(([region, v]) => ({
      region,
      n: v.n,
      value: aggregation === 'sum' ? v.value : aggregate(main.filter((o) => (cm.get(o.country)?.region ?? 'Unassigned') === region).map((o) => o.value), 'median') ?? 0,
    })).sort((a, b) => b.value - a.value);
  }, [main, cm, aggregation]);

  const topMax = Math.max(1, ...sorted.map((o) => Math.abs(o.value)));
  const top = (signed && sorted.length > 12 ? [...sorted.slice(0, 6), ...sorted.slice(-6)] : sorted.slice(0, 12)).map((o) => ({ code: o.country, name: cm.get(o.country)?.name ?? o.country, value: o.value }));
  const leader = sorted[0];
  const leaderShare = aggregation === 'sum' && !signed && leader && subtotal ? (leader.value / subtotal) * 100 : null;
  const top5Share = aggregation === 'sum' && !signed && subtotal ? (sorted.slice(0, 5).reduce((s, o) => s + o.value, 0) / subtotal) * 100 : null;
  const panelAbs = trend.rows.length && trend.n ? (trend.rows[trend.rows.length - 1].value ?? 0) - (trend.rows[0].value ?? 0) : null;
  const panelChange = !signed && trend.rows.length && trend.n ? pctChange(trend.rows[trend.rows.length - 1].value, trend.rows[0].value) : null;

  const exportCsv = () =>
    downloadCsv(`postal-observatory_${filterSlug(f)}.csv`, [
      ['country_code', 'country', 'region', 'metric', 'indicator_code', 'indicator_label', 'period', 'frequency', 'value', 'unit', 'source', 'scope', 'info', 'remark', 'reference'],
      ...slice.map((o) => [o.country, cm.get(o.country)?.name, cm.get(o.country)?.region, o.metric, o.indicatorCode, o.indicatorLabel, o.period, o.frequency, o.value, o.unit, o.source, o.scope, o.info, o.remark, o.reference]),
    ]);

  return (
    <>
      <PageHeader
        kicker={`${sourceLabel(ds, f.source)} · ${timeLabel}`}
        title={<>The world's mail, <em className="text-[hsl(8_78%_48%)] not-italic font-display italic">as reported.</em></>}
        aside={
          <button onClick={exportCsv} disabled={!slice.length} className="self-start lg:self-end h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm inline-flex items-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-40" data-testid="button-download-csv">
            <Download className="h-4 w-4" /> Download CSV ({slice.length} rows)
          </button>
        }
      >
        Compare {meta.label.toLowerCase()} across every market that reported to the selected source. Subtotals cover reporting countries only and are never presented as world totals.
      </PageHeader>

      <FilterBar ds={ds} />

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border rounded-xl overflow-hidden border border-border mb-6 rise">
        <Kpi label={aggregation === 'sum' ? (signed ? 'Net of reporting countries' : 'Reporting countries subtotal') : 'Median reporting country'} value={main.length ? fv(subtotal) : '—'} unit={mainUnit} note={main.length ? (aggregation === 'median' ? `Median of ${main.length} reporting countries` : signed ? `Sum of ${main.length} balances; each country reports both flows` : `Sum of ${main.length} covered markets`) : 'No observations for this selection'} accent testid="kpi-subtotal" />
        <Kpi label="Countries reporting" value={`${slice.length}`} unit={`of ${inScope.length}`} note={`${inScope.length - slice.length} unavailable, not zero`} testid="kpi-count" />
        <Kpi label={aggregation === 'median' ? 'Observed midpoint' : 'Median reporting country'} value={fv(median)} unit={mainUnit} note="Middle of the covered distribution" testid="kpi-median" />
        <Kpi
          label="Like-for-like change"
          value={yoy ? (signed ? fmtSigned(yoy.abs) : fmtPct(yoy.pct)) : 'n/a'}
          unit={yoy ? (signed ? `${mainUnit ?? ''} vs ${previousYear}` : `vs ${previousYear}`) : ''}
          note={yoy ? (signed ? `Absolute change, ${yoy.n} countries both years; % not meaningful across zero` : `${yoy.n} countries reporting both years`) : 'Requires annual observations in multiple years'}
          tone={signed ? (yoy?.abs == null ? undefined : yoy.abs >= 0 ? 'up' : 'down') : yoy?.pct == null ? undefined : yoy.pct >= 0 ? 'up' : 'down'}
          testid="kpi-yoy"
        />
      </div>
      {otherUnits.length > 0 && (
        <p className="text-xs text-muted-foreground -mt-3 mb-6">
          {otherUnits.map((u) => `${units.get(u)!.length} observations in ${u}`).join('; ')} excluded from the subtotal — units are never mixed.
        </p>
      )}
      {missingInView.length > 0 && (
        <p className="text-xs text-muted-foreground -mt-3 mb-6" data-testid="text-missing-observations">
          {missingInView.length} source-recorded gaps for this selection. {missingInView.slice(0, 3).map((m) => `${cm.get(m.country)?.name ?? m.country}${[m.info, m.remark].filter(Boolean).length ? `: ${[m.info, m.remark].filter(Boolean).join(' · ')}` : ''}`).join(' · ')}
          {missingInView.length > 3 ? ` · +${missingInView.length - 3} more` : ''}. Gaps are absent from charts, never zero.
        </p>
      )}

      <div className="grid lg:grid-cols-3 gap-5 mb-5">
        <Panel title="Where the volume sits" sub={signed ? `${meta.label}, ${timeLabel}. Bubble area proportional to the absolute balance; colour shows direction.` : `${meta.label}, ${timeLabel}. Bubble area proportional to value. Click a market to drill down.`} className="lg:col-span-2">
          <WorldMap countries={inScope.filter((c) => c.lat != null && c.lon != null)} obs={main} signed={signed} />
        </Panel>
        <Panel title="Country ranking" sub={signed ? `Largest net exporters and importers of ${main.length} · ${mainUnit ?? ''}` : `Top ${top.length} of ${main.length} reporting · ${mainUnit ?? ''}`}>
          {top.length ? (
            <ol className="space-y-1">
              {top.map((t, i) => (
                <li key={t.code}>
                  <Link href={`/country/${t.code}`} className="group grid grid-cols-[1.5rem_1fr_auto] items-center gap-2 py-1.5 px-1.5 rounded-md hover:bg-muted transition-colors" data-testid={`link-rank-${t.code}`}>
                    <span className="font-mono text-xs text-muted-foreground tnum">{String(i + 1).padStart(2, '0')}</span>
                    <span className="min-w-0">
                      <span className="text-sm block truncate group-hover:text-accent-foreground">{t.name}</span>
                      <span className="block h-1 mt-1 rounded-full bg-muted overflow-hidden">
                        <span className="block h-full bg-primary origin-left transition-transform duration-500" style={{ transform: `scaleX(${Math.abs(t.value) / topMax})`, background: signed ? (t.value >= 0 ? POS : NEG) : undefined }} />
                      </span>
                    </span>
                    <span className="font-mono text-xs tnum" style={{ color: signed ? (t.value >= 0 ? POS : NEG) : undefined }}>{fv(t.value)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : <EmptyNote title="Nothing reported">Try another year, source or region.</EmptyNote>}
        </Panel>
      </div>

      <div className="grid lg:grid-cols-5 gap-5 mb-5">
        <Panel title="Trend, balanced panel" sub={trend.n ? `${aggregation === 'sum' ? 'Subtotal' : 'Median'} of ${trend.n} countries reporting every available year (${trend.years[0]}–${trend.years.at(-1)}) in ${mainUnit}. Same countries each year, so the line reflects change, not coverage.` : 'Annual series'} className="lg:col-span-3">
          {trend.n ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend.rows} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="hsl(38 22% 86%)" vertical={false} />
                  <XAxis dataKey="year" tick={{ fontSize: 12 }} stroke="hsl(222 14% 50%)" />
                  <YAxis tickFormatter={(v) => fv(Number(v))} tick={{ fontSize: 12 }} stroke="hsl(222 14% 50%)" width={60} />
                  {signed && <ReferenceLine y={0} stroke="hsl(222 55% 20%)" />}
                  <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${fmtFull(Number(v))} ${mainUnit}`, 'Panel subtotal']} />
                  <Line type="monotone" dataKey="value" stroke="hsl(8 78% 52%)" strokeWidth={2.5} dot={{ r: 4, fill: 'hsl(44 45% 98%)', strokeWidth: 2 }} activeDot={{ r: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyNote title="No balanced annual panel">No country in scope reports this metric in every available year in a single unit.</EmptyNote>}
        </Panel>
        <Panel title="Regional comparison" sub={`${aggregation === 'sum' ? 'Covered-markets subtotal' : 'Regional median'} by region · ${timeLabel}`} className="lg:col-span-2">
          {regional.length ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={regional} layout="vertical" margin={{ left: 0, right: 16 }}>
                  <XAxis type="number" tickFormatter={(v) => fv(Number(v))} tick={{ fontSize: 11 }} stroke="hsl(222 14% 50%)" />
                  {signed && <ReferenceLine x={0} stroke="hsl(222 55% 20%)" />}
                  <YAxis type="category" dataKey="region" width={110} tick={{ fontSize: 11 }} stroke="hsl(222 14% 50%)" />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(40 28% 90% / .6)' }} formatter={(v, _n, p) => [`${fmtFull(Number(v))} ${mainUnit} (${(p.payload as { n: number }).n} reporting)`, 'Subtotal']} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {regional.map((r, i) => <Cell key={r.region} fill={signed ? (r.value >= 0 ? POS : NEG) : REGION_COLORS[i % REGION_COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyNote title="No regional data" />}
        </Panel>
      </div>

      <GlobalFlows key={`${f.source}-${f.region}-${f.year}`} ds={ds} source={f.source} region={f.region} initialYear={f.year} />

      <GlobalRevenue key={`rev-${f.source}-${f.region}-${f.year}`} ds={ds} source={f.source} region={f.region} initialYear={f.year} />

      <Panel title="Editorial reading" sub="Computed directly from the observations in view. No estimates, no imputation.">
        <div className="grid md:grid-cols-3 gap-px bg-border rounded-lg overflow-hidden">
          <Insight n="01" head={signed ? 'Direction' : 'Concentration'}>
            {signed ? (leader ? (
              <>{sorted.filter((o) => o.value > 0).length} reporting countries are net exporters and {sorted.filter((o) => o.value < 0).length} net importers. Largest surplus: <Strong code={leader.country} name={cm.get(leader.country)?.name} nav={nav} /> ({fmtSigned(leader.value)}). Shares are not computed for signed balances.</>
            ) : 'No observations to compare.') : aggregation === 'median' && leader ? (
              <>Highest reported value: <Strong code={leader.country} name={cm.get(leader.country)?.name} nav={nav} /> ({fmtCompact(leader.value)} {mainUnit}). Median summaries are not interpreted as country shares.</>
            ) : leader && leaderShare !== null ? (
              <><Strong code={leader.country} name={cm.get(leader.country)?.name} nav={nav} /> accounts for {leaderShare.toFixed(1)}% of the reporting-countries subtotal; the top five hold {top5Share?.toFixed(1)}%.</>
            ) : 'No observations to compare.'}
          </Insight>
          <Insight n="02" head="Momentum">
            {signed && yoy && yoy.movers.length ? (
              <>Largest shift toward exporting: <Strong code={yoy.movers[0].code} name={cm.get(yoy.movers[0].code)?.name} nav={nav} /> ({fmtSigned(yoy.movers[0].abs)} {mainUnit}). Largest shift toward importing: <Strong code={yoy.movers[yoy.movers.length - 1].code} name={cm.get(yoy.movers[yoy.movers.length - 1].code)?.name} nav={nav} /> ({fmtSigned(yoy.movers[yoy.movers.length - 1].abs)}), {previousYear}–{f.year}.</>
            ) : yoy && yoy.movers.length ? (
              <>Fastest growth: <Strong code={yoy.movers[0].code} name={cm.get(yoy.movers[0].code)?.name} nav={nav} /> ({fmtPct(yoy.movers[0].pct)}). Steepest decline: <Strong code={yoy.movers[yoy.movers.length - 1].code} name={cm.get(yoy.movers[yoy.movers.length - 1].code)?.name} nav={nav} /> ({fmtPct(yoy.movers[yoy.movers.length - 1].pct)}), {previousYear}–{f.year}.</>
            ) : 'Year-on-year comparison needs consecutive annual observations.'}
          </Insight>
          <Insight n="03" head="Five-year arc">
            {signed && panelAbs !== null ? (
              <>Across the {trend.n}-country balanced panel, the combined net balance moved {fmtSigned(panelAbs)} {mainUnit} between {trend.years[0]} and {trend.years.at(-1)}, ending as a group {balanceWord(trend.rows[trend.rows.length - 1].value ?? 0)}.</>
            ) : panelChange !== null ? (
              <>Across the {trend.n}-country balanced panel, {meta.short.toLowerCase()} {panelChange >= 0 ? 'rose' : 'fell'} {Math.abs(panelChange).toFixed(1)}% between {trend.years[0]} and {trend.years.at(-1)}.</>
            ) : 'No complete available-year panel for this selection.'}
          </Insight>
        </div>
      </Panel>
    </>
  );
}

function Strong({ code, name, nav }: { code: string; name?: string; nav: (p: string) => void }) {
  return (
    <button onClick={() => nav(`/country/${code}`)} className="font-semibold text-foreground underline decoration-[hsl(8_78%_52%)] decoration-2 underline-offset-2 hover:text-accent-foreground">
      {name ?? code}
    </button>
  );
}

function Insight({ n, head, children }: { n: string; head: string; children: ReactNode }) {
  return (
    <div className="bg-card p-5">
      <p className="font-mono text-[10px] text-accent-foreground tracking-[0.2em]">{n} · {head.toUpperCase()}</p>
      <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{children}</p>
    </div>
  );
}

function Kpi({ label, value, unit, note, accent, tone, testid }: { label: string; value: string; unit?: string; note: string; accent?: boolean; tone?: 'up' | 'down'; testid: string }) {
  return (
    <div className="bg-card p-4 md:p-5 group">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{label}</p>
      <p className="mt-2 flex items-baseline gap-2" data-testid={testid}>
        <span className={`font-display text-3xl md:text-4xl font-semibold tnum ${accent ? 'text-[hsl(8_78%_46%)]' : ''}`}>{value}</span>
        {tone === 'up' && <ArrowUpRight className="h-5 w-5 text-[hsl(168_45%_34%)]" />}
        {tone === 'down' && <ArrowDownRight className="h-5 w-5 text-[hsl(8_78%_46%)]" />}
        {unit && <span className="text-xs text-muted-foreground font-mono">{unit}</span>}
      </p>
      <p className="text-xs text-muted-foreground mt-1">{note}</p>
    </div>
  );
}

