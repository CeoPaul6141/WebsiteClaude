import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import type { PostalDataset } from '@workspace/api-client-react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { Panel, EmptyNote, tooltipStyle } from '@/components/observatory';
import {
  FLOW_PRODUCTS, NEG, POS, balanceWord, countryMap, downloadCsv, findObs, flowMetrics, fmtCompact, fmtFull, fmtSigned,
  type FlowProduct,
} from '@/lib/postal';
import { cn } from '@/lib/utils';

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
const ProductPills = Pills<FlowProduct>;
const YearPills = Pills<number>;

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'pos' | 'neg' }) {
  return (
    <div className="bg-card p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{label}</p>
      <p className="font-display text-2xl md:text-3xl font-semibold tnum mt-1.5" style={{ color: tone === 'pos' ? POS : tone === 'neg' ? NEG : undefined }}>{value}</p>
      {note && <p className="text-[11px] text-muted-foreground mt-0.5">{note}</p>}
    </div>
  );
}

/* ---------------- Global / regional ---------------- */
export function GlobalFlows({ ds, source, region, initialYear }: { ds: PostalDataset; source: string; region: string; initialYear: number }) {
  const [product, setProduct] = useState<FlowProduct>('total');
  const allFlowMetrics = FLOW_PRODUCTS.flatMap((p) => Object.values(flowMetrics(p.id)));
  const sourceYears = [...new Set(ds.observations.filter((o) => o.source === source && o.frequency === 'annual' && allFlowMetrics.includes(o.metric)).map((o) => o.year))].sort((a, b) => a - b);
  const initial = sourceYears.includes(initialYear) ? initialYear : sourceYears.at(-1) ?? initialYear;
  const [year, setYear] = useState(initial);
  const cm = useMemo(() => countryMap(ds), [ds]);
  const scope = useMemo(() => ds.countries.filter((c) => region === 'all' || c.region === region), [ds, region]);
  const currentMetrics = Object.values(flowMetrics(product));
  const flowYears = [...new Set(ds.observations.filter((o) => o.source === source && o.frequency === 'annual' && currentMetrics.includes(o.metric)).map((o) => o.year))].sort((a, b) => a - b);
  const yearOpts = flowYears.map((y) => ({ id: y, label: String(y) }));
  useEffect(() => { if (flowYears.length && !flowYears.includes(year)) setYear(flowYears.at(-1)!); }, [year, flowYears.join('|')]);

  const cohortFor = (p: FlowProduct, y: number) => {
    const m = flowMetrics(p);
    const rows: { code: string; imp: number; exp: number; unit: string }[] = [];
    let impOnly = 0, expOnly = 0, neither = 0;
    scope.forEach((c) => {
      const i = findObs(ds, c.code, m.imports, source, 'annual', y);
      const e = findObs(ds, c.code, m.exports, source, 'annual', y);
      if (i && e && i.unit === e.unit) rows.push({ code: c.code, imp: i.value, exp: e.value, unit: i.unit });
      else if (i) impOnly++;
      else if (e) expOnly++;
      else neither++;
    });
    const unit = rows[0]?.unit ?? 'items';
    const same = rows.filter((r) => r.unit === unit);
    const imp = same.reduce((s, r) => s + r.imp, 0);
    const exp = same.reduce((s, r) => s + r.exp, 0);
    return { rows: same, imp, exp, net: exp - imp, unit, impOnly, expOnly, neither };
  };

  const cur = useMemo(() => cohortFor(product, year), [ds, product, year, source, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const breakdown = useMemo(() => FLOW_PRODUCTS.map((p) => ({ ...p, c: cohortFor(p.id, year) })), [ds, year, source, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const ranked = [...cur.rows].map((r) => ({ code: r.code, name: cm.get(r.code)?.name ?? r.code, net: r.exp - r.imp })).sort((a, b) => b.net - a.net);
  const diverge = ranked.length > 16 ? [...ranked.slice(0, 8), ...ranked.slice(-8)] : ranked;
  const prodLabel = FLOW_PRODUCTS.find((p) => p.id === product)!.label;

  const exportCsv = () => downloadCsv(`postal-international_${source}_${product}_${year}_${region === 'all' ? 'all-regions' : region.replace(/\s+/g, '-')}.csv`, [
    ['country_code', 'country', 'region', 'product', 'year', 'imports_items', 'exports_items', 'net_balance_items', 'direction', 'source', 'imports_scope', 'exports_scope', 'imports_info', 'exports_info', 'imports_remark', 'exports_remark', 'imports_reference', 'exports_reference'],
    ...cur.rows.map((r) => {
      const m = flowMetrics(product); const i = findObs(ds, r.code, m.imports, source, 'annual', year); const e = findObs(ds, r.code, m.exports, source, 'annual', year);
      return [r.code, cm.get(r.code)?.name, cm.get(r.code)?.region, product, year, r.imp, r.exp, r.exp - r.imp, balanceWord(r.exp - r.imp), source, i?.scope, e?.scope, i?.info, e?.info, i?.remark, e?.remark, i?.reference, e?.reference];
    }),
  ]);

  return (
    <Panel title="International flows" className="mb-5"
      sub={<>Designated-operator mail crossing borders, in items. Exports = dispatched, imports = received; net balance = exports minus imports. Sums use a <strong className="text-foreground">matched cohort</strong>: only countries reporting both flows for the same product and year.</>}
      actions={<button onClick={exportCsv} disabled={!cur.rows.length} className="h-9 px-3 rounded-md border border-input text-xs inline-flex items-center gap-1.5 hover:bg-muted disabled:opacity-40 shrink-0" data-testid="button-download-flows"><Download className="h-3.5 w-3.5" /> CSV</button>}>
      <div className="flex flex-col md:flex-row md:items-center gap-3 justify-between mb-4">
        <ProductPills label="Product" value={product} options={FLOW_PRODUCTS} onChange={setProduct} testid="button-flow-product" />
        <YearPills label="Year" value={year} options={yearOpts} onChange={setYear} testid="button-flow-year" />
      </div>
      {cur.rows.length ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border rounded-lg overflow-hidden border border-border mb-2">
            <Stat label="Matched cohort" value={`${cur.rows.length}`} note={`of ${scope.length} countries in scope`} />
            <Stat label="Exports (dispatched)" value={fmtCompact(cur.exp)} note={`${cur.unit}, cohort subtotal`} />
            <Stat label="Imports (received)" value={fmtCompact(cur.imp)} note={`${cur.unit}, cohort subtotal`} />
            <Stat label="Cohort net balance" value={fmtSigned(cur.net)} note={`${cur.unit}, ${balanceWord(cur.net)} as a group`} tone={cur.net > 0 ? 'pos' : cur.net < 0 ? 'neg' : undefined} />
          </div>
          <p className="text-[11px] text-muted-foreground mb-5" data-testid="text-flow-coverage">
            Coverage, {prodLabel.toLowerCase()} {year}: {cur.rows.length} with both flows; {cur.impOnly} imports only and {cur.expOnly} exports only (excluded, never netted against zero); {cur.neither} reported neither.
            {product === 'total' && ' Totals need all three products reported for each flow.'}
          </p>
          <div className="grid lg:grid-cols-5 gap-5">
            <div className="lg:col-span-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">Net balance by country {ranked.length > 16 ? '· top 8 exporters and importers' : ''}</p>
              <div style={{ height: Math.max(180, diverge.length * 24) }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={diverge} layout="vertical" margin={{ left: 0, right: 16 }}>
                    <CartesianGrid stroke="hsl(38 22% 86%)" horizontal={false} />
                    <XAxis type="number" tickFormatter={(v) => fmtSigned(Number(v))} tick={{ fontSize: 11 }} stroke="hsl(222 14% 50%)" />
                    <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} stroke="hsl(222 14% 50%)" />
                    <ReferenceLine x={0} stroke="hsl(222 55% 20%)" />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'hsl(40 28% 90% / .6)' }} formatter={(v) => [`${fmtSigned(Number(v), false)} ${cur.unit} (${balanceWord(Number(v))})`, 'Net balance']} />
                    <Bar dataKey="net" radius={2}>
                      {diverge.map((d) => <Cell key={d.code} fill={d.net >= 0 ? POS : NEG} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="lg:col-span-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">Per-product breakdown, {year}</p>
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground text-left">
                  <th className="py-2 pr-2 font-normal">Product</th><th className="py-2 px-1 font-normal text-right">n</th><th className="py-2 px-1 font-normal text-right">Exp.</th><th className="py-2 px-1 font-normal text-right">Imp.</th><th className="py-2 pl-1 font-normal text-right">Net</th>
                </tr></thead>
                <tbody>
                  {breakdown.map((b) => (
                    <tr key={b.id} className={cn('border-b border-border/50 cursor-pointer hover:bg-muted/50', b.id === product && 'bg-accent/40')} onClick={() => setProduct(b.id)}>
                      <td className="py-2 pr-2">{b.label}</td>
                      <td className="py-2 px-1 text-right font-mono text-xs tnum">{b.c.rows.length}</td>
                      <td className="py-2 px-1 text-right font-mono text-xs tnum">{b.c.rows.length ? fmtCompact(b.c.exp) : '—'}</td>
                      <td className="py-2 px-1 text-right font-mono text-xs tnum">{b.c.rows.length ? fmtCompact(b.c.imp) : '—'}</td>
                      <td className="py-2 pl-1 text-right font-mono text-xs tnum" style={{ color: !b.c.rows.length ? undefined : b.c.net >= 0 ? POS : NEG }}>{b.c.rows.length ? fmtSigned(b.c.net) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-muted-foreground mt-2">Each row has its own matched cohort (n), so rows are not additive across products.</p>
            </div>
          </div>
        </>
      ) : (
        <EmptyNote title="No matched flows for this selection">No country in scope reports both {prodLabel.toLowerCase()} imports and exports for {year} from this source. {cur.impOnly + cur.expOnly > 0 ? `${cur.impOnly + cur.expOnly} report only one direction and are not netted.` : ''}</EmptyNote>
      )}
    </Panel>
  );
}

/* ---------------- Country ---------------- */
export function CountryFlows({ ds, code, source, initialYear }: { ds: PostalDataset; code: string; source: string; initialYear: number }) {
  const [product, setProduct] = useState<FlowProduct>('total');
  const allFlowMetrics = FLOW_PRODUCTS.flatMap((p) => Object.values(flowMetrics(p.id)));
  const availableYears = [...new Set(ds.observations.filter((o) => o.country === code && o.source === source && o.frequency === 'annual' && allFlowMetrics.includes(o.metric)).map((o) => o.year))].sort((a, b) => a - b);
  const initial = availableYears.includes(initialYear) ? initialYear : availableYears.at(-1) ?? initialYear;
  const [year, setYear] = useState(initial);
  const m = flowMetrics(product);
  const productYears = [...new Set(ds.observations.filter((o) => o.country === code && o.source === source && o.frequency === 'annual' && Object.values(m).includes(o.metric)).map((o) => o.year))].sort((a, b) => a - b);
  const yearOpts = productYears.map((y) => ({ id: y, label: String(y) }));
  useEffect(() => { if (productYears.length && !productYears.includes(year)) setYear(productYears.at(-1)!); }, [year, productYears.join('|')]);
  const get = (metric: Parameters<typeof findObs>[2], y: number) => findObs(ds, code, metric, source, 'annual', y);
  const hasAny = availableYears.length > 0;

  const series = availableYears.map((y) => {
    const i = get(m.imports, y), e = get(m.exports, y), b = get(m.balance, y);
    return { year: String(y), exports: e?.value ?? null, imports: i ? -i.value : null, balance: b?.value ?? null, unit: (i ?? e ?? b)?.unit };
  });
  const unit = series.find((s) => s.unit)?.unit ?? 'items';
  const rows = FLOW_PRODUCTS.map((p) => {
    const fm = flowMetrics(p.id);
    const i = get(fm.imports, year), e = get(fm.exports, year), b = get(fm.balance, year);
    const priorYear = [...productYears].filter((y) => y < year).at(-1);
    const pb = priorYear === undefined ? undefined : get(fm.balance, priorYear);
    return { ...p, i, e, b, delta: b && pb && b.unit === pb.unit ? b.value - pb.value : null, priorYear };
  });
  const sel = rows.find((r) => r.id === product)!;

  if (!hasAny) return (
    <Panel title="International flows" sub="Designated-operator imports, exports and net balance, in items." className="mb-5">
      <EmptyNote title="No international flows from this source">This source reports no letter, parcel or express dispatch or receipt figures for this country. Unavailable, not zero.</EmptyNote>
    </Panel>
  );

  return (
    <Panel title="International flows" className="mb-5"
      sub="Designated-operator mail in items. Exports = dispatched abroad, imports = received. Net balance = exports minus imports, shown only where both flows are reported.">
      <div className="flex flex-col md:flex-row md:items-center gap-3 justify-between mb-4">
        <ProductPills label="Product" value={product} options={FLOW_PRODUCTS} onChange={setProduct} testid="button-cflow-product" />
        <YearPills label="Year" value={year} options={yearOpts} onChange={setYear} testid="button-cflow-year" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-border rounded-lg overflow-hidden border border-border mb-5">
        <Stat label={`Exports ${year}`} value={sel.e ? fmtCompact(sel.e.value) : '—'} note={sel.e ? sel.e.unit : 'not reported'} />
        <Stat label={`Imports ${year}`} value={sel.i ? fmtCompact(sel.i.value) : '—'} note={sel.i ? sel.i.unit : 'not reported'} />
        <Stat label={`Net balance ${year}`} value={sel.b ? fmtSigned(sel.b.value) : '—'}
          note={sel.b ? `${balanceWord(sel.b.value)}${sel.delta != null ? ` · ${fmtSigned(sel.delta)} vs ${sel.priorYear}` : ''}` : product === 'total' ? 'needs all six product flows' : 'needs both flows reported'}
          tone={sel.b ? (sel.b.value > 0 ? 'pos' : sel.b.value < 0 ? 'neg' : undefined) : undefined} />
      </div>
      <div className="grid lg:grid-cols-5 gap-5">
        <div className="lg:col-span-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">{availableYears[0]}–{availableYears.at(-1)} · exports above zero, imports below, net line · {unit}</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} stackOffset="sign" margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="hsl(38 22% 86%)" vertical={false} />
                <XAxis dataKey="year" tick={{ fontSize: 12 }} stroke="hsl(222 14% 50%)" />
                <YAxis tickFormatter={(v) => fmtSigned(Number(v))} tick={{ fontSize: 11 }} width={60} stroke="hsl(222 14% 50%)" />
                <ReferenceLine y={0} stroke="hsl(222 55% 20%)" />
                <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [n === 'imports' ? `${fmtFull(Math.abs(Number(v)))} ${unit}` : n === 'balance' ? `${fmtSigned(Number(v), false)} ${unit}` : `${fmtFull(Number(v))} ${unit}`, n === 'imports' ? 'Imports' : n === 'exports' ? 'Exports' : 'Net balance']} />
                <Bar dataKey="exports" stackId="f" fill="hsl(206 72% 44%)" />
                <Bar dataKey="imports" stackId="f" fill="hsl(38 82% 50%)" />
                <Line dataKey="balance" stroke="hsl(222 55% 20%)" strokeWidth={2} dot={{ r: 4 }} connectNulls={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="lg:col-span-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">Per-product, {year}</p>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground text-left">
              <th className="py-2 pr-2 font-normal">Product</th><th className="py-2 px-1 font-normal text-right">Exp.</th><th className="py-2 px-1 font-normal text-right">Imp.</th><th className="py-2 pl-1 font-normal text-right">Net</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={cn('border-b border-border/50 cursor-pointer hover:bg-muted/50', r.id === product && 'bg-accent/40')} onClick={() => setProduct(r.id)}>
                  <td className="py-2 pr-2">{r.label}</td>
                  <td className="py-2 px-1 text-right font-mono text-xs tnum">{r.e ? fmtCompact(r.e.value) : <span className="text-muted-foreground/60">n/a</span>}</td>
                  <td className="py-2 px-1 text-right font-mono text-xs tnum">{r.i ? fmtCompact(r.i.value) : <span className="text-muted-foreground/60">n/a</span>}</td>
                  <td className="py-2 pl-1 text-right font-mono text-xs tnum" style={{ color: r.b ? (r.b.value >= 0 ? POS : NEG) : undefined }}>{r.b ? fmtSigned(r.b.value) : <span className="text-muted-foreground/60">n/a</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-muted-foreground mt-2">Net changes are shown in absolute items, never as percentages: a balance can cross zero. <Link href="/sources" className="underline">Method</Link></p>
        </div>
      </div>
    </Panel>
  );
}
