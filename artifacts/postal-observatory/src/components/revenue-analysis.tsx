import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import type { PostalDataset, PostalRevenueClass } from '@workspace/api-client-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { Panel, EmptyNote, tooltipStyle } from '@/components/observatory';
import { countryMap, downloadCsv, findObs, fmtCompact, fmtFull, fmtPct, pctChange, sourceLabel, type Metric } from '@/lib/postal';
import { cn } from '@/lib/utils';

type Cat = PostalRevenueClass['category'];
type Basis = PostalRevenueClass['basis'];

export const REV_CLASS: Record<Cat, { label: string; color: string; metric: Metric }> = {
  letters: { label: 'Letter post', color: 'hsl(222 55% 26%)', metric: 'revenue_letters' },
  parcels_logistics: { label: 'Parcels & logistics', color: 'hsl(8 78% 52%)', metric: 'revenue_parcels_logistics' },
  parcels: { label: 'Parcels (incl. express)', color: 'hsl(8 78% 52%)', metric: 'revenue_parcels' },
  financial: { label: 'Financial (non-mail)', color: 'hsl(206 72% 44%)', metric: 'revenue_financial' },
  press: { label: 'Press', color: 'hsl(206 72% 44%)', metric: 'revenue_press' },
  other: { label: 'Other services (non-mail)', color: 'hsl(38 82% 46%)', metric: 'revenue_other' },
  philately: { label: 'Philately (subset)', color: 'hsl(330 45% 42%)', metric: 'revenue_philately' },
  unaddressed: { label: 'Unaddressed (outside)', color: 'hsl(168 45% 34%)', metric: 'revenue_unaddressed' },
  express: { label: 'Express', color: 'hsl(260 25% 45%)', metric: 'revenue_express' },
};

const MAIN_BY_SOURCE: Record<string, Cat[]> = {
  upu: ['letters', 'parcels_logistics', 'financial', 'other'],
  arcep: ['letters', 'parcels', 'press'],
};

const BASIS_LABEL: Record<Basis, string> = { derived: 'Derived', reported: 'Reported', share_only: 'Share only' };
const fmtPoints = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)} pp`;

function BasisTag({ b }: { b: Basis }) {
  return (
    <span className={cn('inline-block text-[9px] font-mono uppercase tracking-[0.12em] px-1.5 py-0.5 rounded border',
      b === 'reported' ? 'border-[hsl(168_45%_32%)] text-[hsl(168_45%_28%)] bg-[hsl(168_45%_32%/.08)]'
        : b === 'derived' ? 'border-dashed border-[hsl(38_82%_40%)] text-[hsl(38_82%_32%)] bg-[hsl(38_82%_46%/.08)]'
          : 'border-border text-muted-foreground')}>{BASIS_LABEL[b]}</span>
  );
}

function Pills<T extends string | number>({ label, value, options, onChange, testid }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; testid: string }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mr-1">{label}</span>
      {options.map((o) => (
        <button key={String(o.id)} onClick={() => onChange(o.id)} data-testid={`${testid}-${o.id}`}
          className={cn('h-7 px-2.5 rounded-full text-xs border transition-colors', o.id === value ? 'bg-primary text-primary-foreground border-primary' : 'border-input hover:bg-muted')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
// Specialize outside JSX: preview instrumentation cannot parse JSX type arguments.
const CatPills = Pills<Cat>;
const YearPills = Pills<number>;
const yearOptions = (years: number[]) => years.map((y) => ({ id: y, label: String(y) }));

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-card p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{label}</p>
      <p className="font-display text-2xl md:text-3xl font-semibold tnum mt-1.5">{value}</p>
      {note && <p className="text-[11px] text-muted-foreground mt-0.5">{note}</p>}
    </div>
  );
}

function mainCats(rows: PostalRevenueClass[], source: string): Cat[] {
  if (MAIN_BY_SOURCE[source]) return MAIN_BY_SOURCE[source];
  return [...new Set(rows.filter((r) => r.source === source && r.group === 'main').map((r) => r.category))];
}
const sideCats = (rows: PostalRevenueClass[], source: string) =>
  [...new Set(rows.filter((r) => r.source === source && r.group !== 'main').map((r) => r.category))];

function csvRows(ds: PostalDataset, rows: PostalRevenueClass[]) {
  const cm = countryMap(ds);
  return [
    ['country_code', 'country', 'region', 'year', 'period', 'category', 'group', 'share_pct', 'value', 'unit', 'basis', 'source', 'scope'],
    ...rows.map((r) => [r.country, cm.get(r.country)?.name, cm.get(r.country)?.region, r.year, r.period, r.category, r.group, r.share, r.value, r.unit, r.basis, r.source, r.scope]),
  ];
}

function ExpressNote({ source }: { source: string }) {
  return (
    <div className="flex items-start gap-3 py-2 border-b border-border/50 text-sm" data-testid="row-express-note">
      <span className="w-2.5 h-2.5 rounded-sm mt-1 shrink-0 border border-dashed border-muted-foreground" />
      <div className="flex-1">
        <span className="font-medium">Express</span>{' '}
        <span className="text-muted-foreground">
          {source === 'arcep' ? 'included within parcels; not separately reported. Unavailable.' : source === 'upu' ? 'not separately identified in the UPU revenue categories. A standalone express amount is unavailable.' : 'not separately reported by this source.'}
          {' '}No split is estimated and revenue is never apportioned by volume.
        </span>
      </div>
    </div>
  );
}

function Unavailable({ ds, source }: { ds: PostalDataset; source: string }) {
  const withData = [...new Set(ds.revenueBreakdown.map((r) => r.source))];
  return (
    <EmptyNote title={`No revenue-by-class data from ${sourceLabel(ds, source)}`}>
      This source publishes no revenue class breakdown in this dataset. Class revenue is unavailable, not zero.
      {withData.length ? ` Class data exists for: ${withData.map((s) => sourceLabel(ds, s)).join(', ')}.` : ''}
    </EmptyNote>
  );
}

/* ---------------- Global / regional ---------------- */
export function GlobalRevenue({ ds, source, region, initialYear }: { ds: PostalDataset; source: string; region: string; initialYear: number }) {
  const availableYears = [...new Set(ds.revenueBreakdown.filter((r) => r.source === source).map((r) => r.year))].sort((a, b) => a - b);
  const initial = availableYears.includes(initialYear) ? initialYear : availableYears.at(-1) ?? initialYear;
  const [year, setYear] = useState(initial);
  const yearOpts = yearOptions(availableYears);
  const cm = useMemo(() => countryMap(ds), [ds]);
  const scopeCodes = useMemo(() => new Set(ds.countries.filter((c) => region === 'all' || c.region === region).map((c) => c.code)), [ds, region]);
  const rows = useMemo(() => ds.revenueBreakdown.filter((r) => r.source === source && scopeCodes.has(r.country)), [ds, source, scopeCodes]);
  const mains = useMemo(() => mainCats(ds.revenueBreakdown, source), [ds, source]);
  const sides = useMemo(() => sideCats(ds.revenueBreakdown, source), [ds, source]);
  const [cls, setCls] = useState<Cat>(mains[0] ?? 'letters');
  const get = (c: string, y: number, cat: Cat) => rows.find((r) => r.country === c && r.year === y && r.category === cat);
  const previousYear = availableYears.filter((y) => y < year).at(-1);

  // Complete country-year: every main class has an amount AND same-unit total revenue exists.
  const complete = (c: string, y: number) => {
    const tot = findObs(ds, c, 'revenue', source, 'annual', y);
    if (!tot) return null;
    const vals = mains.map((m) => get(c, y, m));
    if (vals.some((v) => !v || v.value == null || v.unit !== tot.unit)) return null;
    return { unit: tot.unit, total: tot.value, vals: vals.map((v) => v!.value as number) };
  };

  const cohort = useMemo(() => {
    const countries = [...new Set(rows.filter((r) => r.year === year).map((r) => r.country))];
    const full = countries.map((c) => ({ c, d: complete(c, year) })).filter((x) => x.d);
    const unitCount = new Map<string, number>();
    full.forEach((x) => unitCount.set(x.d!.unit, (unitCount.get(x.d!.unit) ?? 0) + 1));
    const unit = [...unitCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const same = full.filter((x) => x.d!.unit === unit);
    const total = same.reduce((s, x) => s + x.d!.total, 0);
    const classTotals = mains.map((_, i) => same.reduce((s, x) => s + x.d!.vals[i], 0));
    const shareOnly = countries.filter((c) => mains.some((m) => get(c, year, m)?.basis === 'share_only')).length;
    const incomplete = countries.length - full.length - shareOnly;
    return { n: same.length, codes: same.map((x) => x.c), unit, total, classTotals, otherUnits: full.length - same.length, shareOnly, incomplete, reporting: countries.length };
  }, [rows, year, mains, ds, source]); // eslint-disable-line react-hooks/exhaustive-deps

  const trend = useMemo(() => {
    if (!cohort.unit || !availableYears.length) return { n: 0, data: [] as Record<string, number | string>[] };
    const all = [...new Set(rows.map((r) => r.country))].filter((c) => availableYears.every((y) => complete(c, y)?.unit === cohort.unit));
    return {
      n: all.length,
      data: availableYears.map((y) => {
        const o: Record<string, number | string> = { year: String(y) };
        mains.forEach((m, i) => { o[m] = all.reduce((s, c) => s + complete(c, y)!.vals[i], 0); });
        return o;
      }),
    };
  }, [rows, cohort.unit, mains, availableYears.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const sideRows = sides.map((cat) => {
    const set = rows.filter((r) => r.year === year && r.category === cat && r.value != null && r.unit === cohort.unit);
    const matched = set.filter((r) => cohort.codes.includes(r.country));
    const sum = matched.reduce((s, r) => s + (r.value ?? 0), 0);
    // Subset percentages need a denominator covering the same subset reporters.
    // An outside category has no share of the addressed-market denominator.
    const denominator = matched.reduce((s, r) => s + (findObs(ds, r.country, 'revenue', source, 'annual', year)?.value ?? 0), 0);
    const pct = matched.length && matched.every((r) => r.group === 'subset') && denominator > 0
      ? sum / denominator * 100 : null;
    return { cat, n: set.length, matched: matched.length, sum, pct };
  });

  // Ranking + YoY for selected class (amounts, same unit, any basis with a value)
  const unitFor = cohort.unit;
  const ranked = rows.filter((r) => r.year === year && r.category === cls && r.value != null && (!unitFor || r.unit === unitFor))
    .map((r) => {
      const p = previousYear === undefined ? undefined : get(r.country, previousYear, cls);
      return { r, yoy: p && p.value != null && p.unit === r.unit ? pctChange(r.value, p.value) : null };
    }).sort((a, b) => (b.r.value ?? 0) - (a.r.value ?? 0));
  const shareOnlyRows = rows.filter((r) => r.year === year && r.category === cls && r.value == null && r.share != null);
  const yoyPairs = ranked.filter((x) => x.yoy != null);
  const yoyAgg = yoyPairs.length && previousYear !== undefined ? pctChange(yoyPairs.reduce((s, x) => s + (x.r.value ?? 0), 0), yoyPairs.reduce((s, x) => s + (get(x.r.country, previousYear, cls)!.value ?? 0), 0)) : null;
  const rmax = Math.max(1, ...ranked.map((x) => x.r.value ?? 0));
  const mixSum = cohort.total ? cohort.classTotals.reduce((s, v) => s + v, 0) / cohort.total * 100 : null;

  const exportCsv = () => downloadCsv(`postal-revenue-classes_${source}_${region === 'all' ? 'all-regions' : region.replace(/\s+/g, '-')}.csv`, csvRows(ds, [...rows].sort((a, b) => a.country.localeCompare(b.country) || a.year - b.year)));

  return (
    <Panel title="Revenue by mail class" className="mb-5"
      sub={<>{sourceLabel(ds, source)}, one source and one currency at a time. Composition is <strong className="text-foreground">weighted</strong>: class totals divided by total revenue across a matched cohort reporting every main class and the total. <BasisTag b="reported" /> published amount, <BasisTag b="derived" /> computed (UPU total x share; ARCEP sum of rounded cells), <BasisTag b="share_only" /> no same-year total to derive from.</>}
      actions={<button onClick={exportCsv} disabled={!rows.length} className="h-9 px-3 rounded-md border border-input text-xs inline-flex items-center gap-1.5 hover:bg-muted disabled:opacity-40 shrink-0" data-testid="button-download-revenue"><Download className="h-3.5 w-3.5" /> CSV</button>}>
      {!rows.length ? <Unavailable ds={ds} source={source} /> : (
        <>
          <div className="flex flex-col md:flex-row md:items-center gap-3 justify-between mb-4">
            <CatPills label="Class" value={cls} options={[...mains, ...sides].map((c) => ({ id: c, label: REV_CLASS[c].label }))} onChange={setCls} testid="button-rev-class" />
            <YearPills label="Year" value={year} options={yearOpts} onChange={setYear} testid="button-rev-year" />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border rounded-lg overflow-hidden border border-border mb-2">
            <Stat label="Matched cohort" value={`${cohort.n}`} note={`of ${cohort.reporting} with class rows, ${year}`} />
            <Stat label="Cohort total revenue" value={cohort.n ? fmtCompact(cohort.total) : '—'} note={cohort.unit ? `${cohort.unit}, main total` : 'no complete cohort'} />
            <Stat label="Sum of class amounts" value={mixSum != null ? `${mixSum.toFixed(2)}%` : '—'} note={mixSum != null ? `of total; ${fmtPoints(mixSum - 100)} reporting/rounding gap; not normalized` : 'needs complete cohort'} />
            <Stat label={`${REV_CLASS[cls].label} YoY`} value={fmtPct(yoyAgg)} note={yoyPairs.length ? `${yoyPairs.length} countries with amounts in ${previousYear} and ${year}` : 'no like-for-like pair'} />
          </div>
          <p className="text-[11px] text-muted-foreground mb-5" data-testid="text-revenue-coverage">
            {cohort.shareOnly} countries publish shares without a usable same-year total and are excluded from the weighted mix (shares are never averaged).
            {cohort.incomplete > 0 && ` ${cohort.incomplete} other countries have incomplete main-class coverage and are excluded.`}
            {cohort.otherUnits > 0 && ` ${cohort.otherUnits} complete countries report in another currency and are excluded; currencies are never mixed.`}
          </p>

          <div className="grid lg:grid-cols-5 gap-5 mb-5">
            <div className="lg:col-span-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">Weighted mix, {year} · {cohort.n} countries</p>
              {cohort.n && cohort.total > 0 ? (
                <>
                  <div className="flex h-5 rounded overflow-hidden mb-3 bg-muted">
                    {mains.map((m, i) => <div key={m} title={REV_CLASS[m].label} style={{ width: `${(cohort.classTotals[i] / cohort.total) * 100}%`, flexShrink: 0, background: REV_CLASS[m].color }} />)}
                  </div>
                  {mains.map((m, i) => (
                    <button key={m} onClick={() => setCls(m)} className={cn('w-full flex items-center gap-3 py-2 border-b border-border/50 text-sm text-left hover:bg-muted/50', cls === m && 'bg-accent/40')}>
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: REV_CLASS[m].color }} />
                      <span className="flex-1">{REV_CLASS[m].label}</span>
                      <span className="font-mono text-xs tnum text-muted-foreground">{fmtCompact(cohort.classTotals[i])}</span>
                      <span className="font-mono text-xs tnum w-14 text-right">{((cohort.classTotals[i] / cohort.total) * 100).toFixed(1)}%</span>
                    </button>
                  ))}
                  {sideRows.map((s) => (
                    <button key={s.cat} onClick={() => setCls(s.cat)} className={cn('w-full flex items-center gap-3 py-2 border-b border-border/50 text-sm text-left italic hover:bg-muted/50', cls === s.cat && 'bg-accent/40')}>
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0 border-2" style={{ borderColor: REV_CLASS[s.cat].color }} />
                      <span className="flex-1">{REV_CLASS[s.cat].label} <span className="not-italic text-[10px] text-muted-foreground">not in mix · {s.matched} reporting; share uses only these reporters</span></span>
                      <span className="font-mono text-xs tnum text-muted-foreground">{s.matched ? fmtCompact(s.sum) : 'n/a'}</span>
                      <span className="font-mono text-xs tnum w-14 text-right">{s.pct != null ? `${s.pct.toFixed(1)}%` : 'n/a'}</span>
                    </button>
                  ))}
                  <ExpressNote source={source} />
                </>
              ) : <EmptyNote title="No usable composition">No complete cohort with positive total revenue is available for {year}.</EmptyNote>}
            </div>
            <div className="lg:col-span-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">Class amounts {availableYears[0]}–{availableYears.at(-1)} · balanced cohort of {trend.n} · {cohort.unit ?? ''}</p>
              {trend.n ? (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend.data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="hsl(38 22% 86%)" vertical={false} />
                      <XAxis dataKey="year" tick={{ fontSize: 12 }} stroke="hsl(222 14% 50%)" />
                      <YAxis tickFormatter={(v) => fmtCompact(Number(v))} tick={{ fontSize: 11 }} width={60} stroke="hsl(222 14% 50%)" />
                      <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [`${fmtFull(Number(v))} ${cohort.unit}`, REV_CLASS[n as Cat]?.label ?? String(n)]} />
                      <Legend formatter={(v) => REV_CLASS[v as Cat]?.label ?? v} wrapperStyle={{ fontSize: 11 }} />
                      {mains.map((m) => <Line key={m} dataKey={m} stroke={REV_CLASS[m].color} strokeWidth={m === cls ? 3 : 1.5} dot={{ r: 3 }} isAnimationActive={false} />)}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyNote title="No complete balanced cohort">No country reports every main class plus total revenue in one currency for every available year.</EmptyNote>}
            </div>
          </div>

          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">{REV_CLASS[cls].label} ranking, {year} · {ranked.length} with amounts · {unitFor ?? ''}</p>
          {ranked.length ? (
            <ol className="grid md:grid-cols-2 gap-x-6 gap-y-0.5 max-h-80 overflow-y-auto">
              {ranked.map((x, i) => (
                <li key={x.r.country}>
                  <Link href={`/country/${x.r.country}`} className="grid grid-cols-[1.5rem_1fr_auto_auto] items-center gap-2 py-1.5 px-1.5 rounded-md hover:bg-muted">
                    <span className="font-mono text-xs text-muted-foreground tnum">{String(i + 1).padStart(2, '0')}</span>
                    <span className="min-w-0">
                      <span className="text-sm block truncate">{cm.get(x.r.country)?.name ?? x.r.country}</span>
                      <span className="block h-1 mt-1 rounded-full bg-muted overflow-hidden"><span className="block h-full origin-left" style={{ background: REV_CLASS[cls].color, transform: `scaleX(${(x.r.value ?? 0) / rmax})` }} /></span>
                    </span>
                    <BasisTag b={x.r.basis} />
                    <span className="font-mono text-xs tnum text-right w-24">{fmtCompact(x.r.value)} <span className="text-muted-foreground">{x.r.share != null ? `${x.r.share.toFixed(1)}%` : ''}</span></span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : <EmptyNote title="No amounts for this class">Nothing reported for {REV_CLASS[cls].label.toLowerCase()} in {year}.</EmptyNote>}
          {shareOnlyRows.length > 0 && (
            <p className="text-[11px] text-muted-foreground mt-3">Share published, amount not derivable (no same-year total): {shareOnlyRows.map((r) => `${cm.get(r.country)?.name ?? r.country} ${r.share?.toFixed(1)}%`).join(', ')}.</p>
          )}
        </>
      )}
    </Panel>
  );
}

/* ---------------- Country ---------------- */
export function CountryRevenue({ ds, code, source, initialYear }: { ds: PostalDataset; code: string; source: string; initialYear: number }) {
  const rows = useMemo(() => ds.revenueBreakdown.filter((r) => r.country === code && r.source === source), [ds, code, source]);
  const availableYears = [...new Set(rows.map((r) => r.year))].sort((a, b) => a - b);
  const initial = availableYears.includes(initialYear) ? initialYear : availableYears.at(-1) ?? initialYear;
  const [year, setYear] = useState(initial);
  const yearOpts = yearOptions(availableYears);
  const mains = mainCats(ds.revenueBreakdown, source);
  const sides = sideCats(ds.revenueBreakdown, source);
  const get = (y: number, c: Cat) => rows.find((r) => r.year === y && r.category === c);
  const total = findObs(ds, code, 'revenue', source, 'annual', year);

  if (!rows.length) return (
    <Panel title="Revenue by mail class" sub="Class breakdown of operating revenue." className="mb-5"><Unavailable ds={ds} source={source} /></Panel>
  );

  const unit = rows.find((r) => r.value != null)?.unit ?? total?.unit ?? rows[0]?.unit ?? '';
  const series = availableYears.map((y) => {
    const o: Record<string, number | string | null> = { year: String(y) };
    mains.forEach((m) => { const r = get(y, m); o[m] = r && r.value != null && r.unit === unit ? r.value : null; });
    return o;
  });
  const previousYear = availableYears.filter((y) => y < year).at(-1);
  const shares = mains.map((m) => get(year, m)?.share);
  const shareSum = shares.every((s) => s != null) ? shares.reduce((a, b) => a! + b!, 0)! : null;
  const all = [...mains, ...sides];

  return (
    <Panel title="Revenue by mail class" className="mb-5"
      sub={<>{sourceLabel(ds, source)} · {unit}. Main classes are intended to reconcile to the total; published discrepancies are retained. Subset and outside rows are never added. Gaps are unreported, not zero.</>}
      actions={<button onClick={() => downloadCsv(`postal-revenue-classes_${code}_${source}.csv`, csvRows(ds, [...rows].sort((a, b) => a.year - b.year)))} className="h-9 px-3 rounded-md border border-input text-xs inline-flex items-center gap-1.5 hover:bg-muted shrink-0" data-testid="button-download-country-revenue"><Download className="h-3.5 w-3.5" /> CSV</button>}>
      <div className="mb-4"><YearPills label="Year" value={year} options={yearOpts} onChange={setYear} testid="button-crev-year" /></div>
      <div className="grid lg:grid-cols-5 gap-5">
        <div className="lg:col-span-2">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground text-left">
              <th className="py-2 pr-2 font-normal">Class</th><th className="py-2 px-1 font-normal text-right">Share</th><th className="py-2 px-1 font-normal text-right">Amount</th><th className="py-2 px-1 font-normal text-right">YoY</th><th className="py-2 pl-1 font-normal text-right">Basis</th>
            </tr></thead>
            <tbody>
              {all.map((c) => {
                const r = get(year, c), p = previousYear === undefined ? undefined : get(previousYear, c);
                const side = !mains.includes(c);
                return (
                  <tr key={c} className={cn('border-b border-border/50', side && 'italic text-muted-foreground')}>
                    <td className="py-2 pr-2"><span className="inline-block w-2 h-2 rounded-sm mr-2" style={{ background: side ? 'transparent' : REV_CLASS[c].color, border: side ? `2px solid ${REV_CLASS[c].color}` : undefined }} />{REV_CLASS[c].label}</td>
                    <td className="py-2 px-1 text-right font-mono text-xs tnum">{r?.share != null ? `${r.share.toFixed(1)}%` : 'n/a'}</td>
                    <td className="py-2 px-1 text-right font-mono text-xs tnum">{r?.value != null ? fmtCompact(r.value) : 'n/a'}</td>
                    <td className="py-2 px-1 text-right font-mono text-xs tnum">{fmtPct(r?.value != null && p?.value != null && p.unit === r.unit ? pctChange(r.value, p.value) : null)}</td>
                    <td className="py-2 pl-1 text-right not-italic">{r ? <BasisTag b={r.basis} /> : <span className="text-[10px]">none</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ExpressNote source={source} />
          <p className="text-[11px] text-muted-foreground mt-2" data-testid="text-country-revenue-sum">
            {source === 'arcep' ? 'Total addressed-market revenue' : 'Total operating revenue'} {year}: {total ? `${fmtFull(total.value)} ${total.unit}` : 'not reported'}.
            {' '}Main shares sum: {shareSum != null ? `${shareSum.toFixed(1)}% (${fmtPoints(shareSum - 100)} vs 100, shown as published)` : 'incomplete, not all main classes reported'}.
            {shareSum != null && Math.abs(shareSum - 100) > 1 && ' Reporting discrepancy exceeds 1 percentage point; this is not treated as a rounding adjustment.'}
          </p>
        </div>
        <div className="lg:col-span-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">Main class amounts {availableYears[0]}–{availableYears.at(-1)} · {unit}</p>
          {series.some((s) => mains.some((m) => s[m] != null)) ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="hsl(38 22% 86%)" vertical={false} />
                  <XAxis dataKey="year" tick={{ fontSize: 12 }} stroke="hsl(222 14% 50%)" />
                  <YAxis tickFormatter={(v) => fmtCompact(Number(v))} tick={{ fontSize: 11 }} width={60} stroke="hsl(222 14% 50%)" />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(40 28% 90% / .6)' }} formatter={(v, n) => [`${fmtFull(Number(v))} ${unit}`, REV_CLASS[n as Cat]?.label ?? String(n)]} />
                  <Legend formatter={(v) => REV_CLASS[v as Cat]?.label ?? v} wrapperStyle={{ fontSize: 11 }} />
                  {mains.map((m) => <Bar key={m} dataKey={m} stackId="r" fill={REV_CLASS[m].color} isAnimationActive={false} />)}
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyNote title="Shares only">Shares are published but no same-year total exists to derive amounts.</EmptyNote>}
          <p className="text-[11px] text-muted-foreground mt-2">Stacks show only reported or derived amounts; a missing segment is unreported. <Link href="/sources" className="underline">Method</Link></p>
        </div>
      </div>
    </Panel>
  );
}
