import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import type { PostalDataset } from '@workspace/api-client-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts';
import { X, Plus, Download, Search } from 'lucide-react';
import { DataGate, FilterBar, PageHeader, Panel, EmptyNote, tooltipStyle, usePageMeta, useFilters } from '@/components/observatory';
import { SERIES_COLORS, downloadCsv, findObs, fmtCompact, fmtFull, fmtPct, pctChange, quarterlyPeriods, sliceObs, sourceLabel, isSigned, fmtSigned, metricMeta } from '@/lib/postal';
import { cn } from '@/lib/utils';

const MAX = 4;

export default function ComparePage() {
  usePageMeta('Compare countries', 'Compare up to four countries side by side on postal volumes, revenue, staff and offices, absolute or indexed, from a single source.');
  return <DataGate>{(ds) => <Compare ds={ds} />}</DataGate>;
}

function Compare({ ds }: { ds: PostalDataset }) {
  const { filters: f } = useFilters();
  const [sel, setSel] = useState<string[]>(() => {
    const add = localStorage.getItem('postal-observatory:compare-add');
    localStorage.removeItem('postal-observatory:compare-add');
    const top = sliceObs(ds, { ...f, region: 'all' }).sort((a, b) => b.value - a.value).map((o) => o.country);
    const base = add ? [add, ...top.filter((c) => c !== add)] : top;
    return base.slice(0, 3);
  });
  const [q, setQ] = useState('');
  const [modeSel, setMode] = useState<'abs' | 'idx'>('abs');
  const signed = isSigned(f.metric);
  const mode = signed ? 'abs' : modeSel;
  const name = (c: string) => ds.countries.find((x) => x.code === c)?.name ?? c;

  const periods = f.frequency === 'annual'
    ? [...new Set(ds.observations.filter((o) => o.source === f.source && o.metric === f.metric && o.frequency === 'annual' && (f.unit === 'all' || o.unit === f.unit)).map((o) => o.year))].sort((a, b) => a - b).map(String)
    : quarterlyPeriods(ds, f.source, f.metric).filter((p) => ds.observations.some((o) => o.source === f.source && o.metric === f.metric && o.frequency === 'quarterly' && o.period === p && (f.unit === 'all' || o.unit === f.unit)));
  const get = (c: string, p: string) => {
    const o = f.frequency === 'annual' ? findObs(ds, c, f.metric, f.source, 'annual', Number(p)) : findObs(ds, c, f.metric, f.source, 'quarterly', p);
    return o && (f.unit === 'all' || o.unit === f.unit) ? o : undefined;
  };
  const units = new Set(sel.flatMap((c) => periods.map((p) => get(c, p)?.unit).filter(Boolean)));

  const data = useMemo(() => periods.map((p) => {
    const row: Record<string, string | number | null> = { period: p };
    sel.forEach((c) => {
      const v = get(c, p)?.value ?? null;
      if (mode === 'abs') row[c] = v;
      else {
        const first = periods.map((pp) => get(c, pp)?.value).find((x) => x != null);
        row[c] = v != null && first ? (v / first) * 100 : null;
      }
    });
    return row;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [ds, f, sel, mode, periods.join()]);

  const matches = q.trim() ? ds.countries.filter((c) => !sel.includes(c.code) && (c.name.toLowerCase().includes(q.toLowerCase()) || c.code.toLowerCase() === q.toLowerCase())).slice(0, 8) : [];
  const add = (c: string) => { if (sel.length < MAX) setSel((s) => [...s, c]); setQ(''); };

  return (
    <>
      <PageHeader kicker={`Up to ${MAX} series · ${sourceLabel(ds, f.source)}`} title="Side by side, same yardstick.">
        All series come from one source and one metric, so the comparison stays defensible. Switch to indexed view to compare trajectories of very different-sized markets.
      </PageHeader>
      <FilterBar ds={ds} showRegion={false} showPeriod={false} />

      <div className="flex flex-wrap items-center gap-2 mb-5">
        {sel.map((c, i) => (
          <span key={c} className="inline-flex items-center gap-2 h-9 pl-3 pr-1 rounded-full border bg-card text-sm rise" style={{ borderColor: SERIES_COLORS[i] }} data-testid={`chip-compare-${c}`}>
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: SERIES_COLORS[i] }} />
            <Link href={`/country/${c}`} className="hover:underline">{name(c)}</Link>
            <button onClick={() => setSel((s) => s.filter((x) => x !== c))} className="h-7 w-7 grid place-items-center rounded-full hover:bg-muted" aria-label={`Remove ${name(c)}`} data-testid={`button-remove-${c}`}><X className="h-3.5 w-3.5" /></button>
          </span>
        ))}
        {sel.length < MAX ? (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && matches[0] && add(matches[0].code)}
              placeholder={`Add country (${MAX - sel.length} left)`} aria-label="Add country to comparison"
              className="h-9 w-60 pl-8 pr-3 rounded-full border border-dashed border-input bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-ring" data-testid="input-add-country" />
            {matches.length > 0 && (
              <ul className="absolute z-20 mt-1 w-72 rounded-lg border border-popover-border bg-popover shadow-lg py-1">
                {matches.map((c) => {
                  const has = periods.some((p) => get(c.code, p));
                  return (
                    <li key={c.code}>
                      <button onClick={() => add(c.code)} className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted text-left" data-testid={`option-add-${c.code}`}>
                        <Plus className="h-3.5 w-3.5" /> {c.name}
                        <span className={cn('ml-auto text-[10px] font-mono', has ? 'text-[hsl(168_45%_30%)]' : 'text-muted-foreground')}>{has ? 'has data' : 'no data'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : <span className="text-xs text-muted-foreground">Maximum of {MAX} reached</span>}
        <div className="ml-auto flex h-9 rounded-md border border-input bg-card p-0.5">
          {(['abs', 'idx'] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} disabled={signed && m === 'idx'} title={signed && m === 'idx' ? 'Indexing is disabled for net balances: a balance can be zero or change sign, so ratios to a base year are meaningless.' : undefined} data-testid={`button-mode-${m}`} className={cn('px-3 text-xs rounded-[5px] disabled:opacity-35 disabled:cursor-not-allowed', mode === m ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>
              {m === 'abs' ? 'Absolute' : 'Indexed (first = 100)'}
            </button>
          ))}
        </div>
      </div>

      {signed && <p className="mb-4 text-sm rounded-md bg-secondary px-3 py-2" data-testid="text-signed-note">Net balance (exports minus imports, items). Indexed view is disabled because a balance can be zero or cross zero, making a base-year ratio meaningless. Change is shown in absolute items. Positive = net exporter.</p>}
      {units.size > 1 && <p className="mb-4 text-sm rounded-md bg-accent text-accent-foreground px-3 py-2">Selected series use different units ({[...units].join(', ')}). Use indexed view; absolute values are not comparable.</p>}

        <Panel title={metricMeta(ds, f.metric).label} sub={`${sourceLabel(ds, f.source)} · ${f.frequency} · ${mode === 'abs' ? [...units].join(', ') : 'index'}. Missing points are unreported. ${metricMeta(ds, f.metric).explain}`} className="mb-5"
        actions={
          <button disabled={!sel.length} onClick={() => downloadCsv(`postal-compare_${f.source}_${f.metric}_${f.frequency}.csv`, [['country_code', 'country', 'period', 'metric', 'indicator_code', 'indicator_label', 'value', 'unit', 'source', 'scope', 'info', 'remark', 'reference'], ...sel.flatMap((c) => periods.map((p) => { const o = get(c, p); return [c, name(c), p, f.metric, o?.indicatorCode, o?.indicatorLabel, o?.value, o?.unit, f.source, o?.scope, o?.info, o?.remark, o?.reference]; }))])}
            className="h-9 px-3 rounded-md border border-input text-xs inline-flex items-center gap-1.5 hover:bg-muted disabled:opacity-40" data-testid="button-download-compare">
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
        }>
        {sel.length && periods.length ? (
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="hsl(38 22% 86%)" vertical={false} />
                <XAxis dataKey="period" tick={{ fontSize: 12 }} stroke="hsl(222 14% 50%)" />
                <YAxis tickFormatter={(v) => (signed ? fmtSigned(Number(v)) : mode === 'abs' ? fmtCompact(Number(v)) : Number(v).toFixed(0))} tick={{ fontSize: 12 }} width={60} stroke="hsl(222 14% 50%)" />
                {signed && <ReferenceLine y={0} stroke="hsl(222 55% 20%)" />}
                <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [signed ? fmtSigned(Number(v), false) : mode === 'abs' ? fmtFull(Number(v)) : Number(v).toFixed(1), name(String(n))]} />
                <Legend formatter={(v) => name(String(v))} wrapperStyle={{ fontSize: 13 }} />
                {sel.map((c, i) => <Line key={c} dataKey={c} stroke={SERIES_COLORS[i]} strokeWidth={2.5} dot={{ r: 4 }} activeDot={{ r: 6 }} connectNulls={false} />)}
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : <EmptyNote title={sel.length ? 'No observations for this metric' : 'Pick countries to compare'}>{sel.length ? 'The selected source has no numeric observations for this metric and unit in the available period.' : 'Add up to four markets using the field above.'}</EmptyNote>}
      </Panel>

      {sel.length > 0 && (
        <Panel title="Values" sub={signed ? "Exact published figures; change is the absolute item difference, first to last available period." : "Exact published figures; change is first to last available period."}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground text-left">
                <th className="py-2 pr-3 font-normal">Country</th>
                {periods.map((p) => <th key={p} className="py-2 px-2 font-normal text-right">{p}</th>)}
                <th className="py-2 pl-2 font-normal text-right">Change</th>
              </tr></thead>
              <tbody>
                {sel.map((c, i) => {
                  const vals = periods.map((p) => get(c, p));
                  const av = vals.filter(Boolean);
                  return (
                    <tr key={c} className="border-b border-border/50">
                      <td className="py-2.5 pr-3"><span className="inline-block w-2 h-2 rounded-full mr-2" style={{ background: SERIES_COLORS[i] }} />{name(c)}</td>
                      {vals.map((o, j) => <td key={j} className="py-2.5 px-2 text-right font-mono tnum text-xs">{o ? (signed ? fmtSigned(o.value, false) : fmtFull(o.value)) : <span className="text-muted-foreground/50">n/a</span>}</td>)}
                      <td className="py-2.5 pl-2 text-right font-mono tnum text-xs">{signed ? (av.length > 1 ? fmtSigned(av[av.length - 1]!.value - av[0]!.value) : '—') : fmtPct(av.length > 1 ? pctChange(av[av.length - 1]!.value, av[0]!.value) : null)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}
