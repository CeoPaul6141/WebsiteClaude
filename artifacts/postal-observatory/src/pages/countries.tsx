import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import type { PostalDataset } from '@workspace/api-client-react';
import { Search, ArrowUpDown, ArrowUp, ArrowDown, Download, ChevronRight } from 'lucide-react';
import { DataGate, FilterBar, PageHeader, EmptyNote, usePageMeta, useFilters } from '@/components/observatory';
import { downloadCsv, filterSlug, findObs, fmtFull, fmtPct, pctChange, sliceObs, isSigned, fmtSigned, POS, NEG, metricMeta, yearsFor } from '@/lib/postal';

type SortKey = 'name' | 'region' | 'value' | 'change';

export default function CountriesPage() {
  usePageMeta('Country directory', 'Searchable, sortable directory of every country in the Postal Observatory with the selected postal metric, change and source coverage.');
  return <DataGate>{(ds) => <Directory ds={ds} />}</DataGate>;
}

function Directory({ ds }: { ds: PostalDataset }) {
  const { filters: f } = useFilters();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'value', dir: -1 });
  const signed = isSigned(f.metric);
  const meta = metricMeta(ds, f.metric);
  const slice = useMemo(() => new Map(sliceObs(ds, { ...f, region: 'all' }).map((o) => [o.country, o])), [ds, f]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return ds.countries
      .filter((c) => (f.region === 'all' || c.region === f.region) && (!needle || c.name.toLowerCase().includes(needle) || c.code.toLowerCase().includes(needle)))
      .map((c) => {
        const o = slice.get(c.code);
        const prevYear = yearsFor(ds, f.source, f.metric).filter((y) => y < f.year).at(-1);
        const prev = f.frequency === 'annual' && o && prevYear !== undefined ? findObs(ds, c.code, f.metric, f.source, 'annual', prevYear) : undefined;
        const srcs = new Set(ds.observations.filter((x) => x.country === c.code).map((x) => x.source));
        const ops = f.frequency === 'annual' ? findObs(ds, c.code, 'operators', f.source, 'annual', f.year) : undefined;
        const change = prev && o && prev.unit === o.unit ? (signed ? o.value - prev.value : pctChange(o.value, prev.value)) : null;
        return { c, o, change, ops, srcs: [...srcs] };
      })
      .sort((a, b) => {
        const k = sort.key;
        if (k === 'name') return a.c.name.localeCompare(b.c.name) * sort.dir;
        if (k === 'region') return (a.c.region.localeCompare(b.c.region) || a.c.name.localeCompare(b.c.name)) * sort.dir;
        const va = k === 'value' ? a.o?.value : a.change;
        const vb = k === 'value' ? b.o?.value : b.change;
        if (va == null && vb == null) return a.c.name.localeCompare(b.c.name);
        if (va == null) return 1;
        if (vb == null) return -1;
        return (va - vb) * sort.dir;
      });
  }, [ds, f, q, sort, slice, signed]);

  const toggle = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' || key === 'region' ? 1 : -1 }));
  const Th = ({ k, children, right }: { k: SortKey; children: string; right?: boolean }) => (
    <th scope="col" className={`px-3 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] font-normal text-muted-foreground ${right ? 'text-right' : 'text-left'}`} aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => toggle(k)} className="inline-flex items-center gap-1 hover:text-foreground" data-testid={`button-sort-${k}`}>
        {children}
        {sort.key !== k ? <ArrowUpDown className="h-3 w-3 opacity-50" /> : sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
      </button>
    </th>
  );
  const period = f.frequency === 'annual' ? String(f.year) : f.period ?? '';

  return (
    <>
      <PageHeader kicker={`${ds.countries.length} countries · directory`} title="Every market, one ledger.">
        Search, sort and open any country. Values follow the filters below; a dash means the source did not report it.
      </PageHeader>
      <FilterBar ds={ds} />
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between mb-3">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search country or ISO code" aria-label="Search countries"
            className="w-full h-10 pl-9 pr-3 rounded-md border border-input bg-card text-sm focus:outline-none focus:ring-2 focus:ring-ring" data-testid="input-search-country" />
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground font-mono">{rows.length} shown · {rows.filter((r) => r.o).length} reporting</span>
          <button
            onClick={() => downloadCsv(`postal-directory_${filterSlug(f)}.csv`, [['country_code', 'country', 'region', 'metric', 'indicator_code', 'indicator_label', 'period', 'value', 'unit', 'source', 'scope', 'info', 'remark', 'reference', signed ? 'change_abs' : 'change_pct', 'postal_operators'], ...rows.map((r) => [r.c.code, r.c.name, r.c.region, f.metric, r.o?.indicatorCode, r.o?.indicatorLabel, period, r.o?.value, r.o?.unit, r.o?.source, r.o?.scope, r.o?.info, r.o?.remark, r.o?.reference, signed ? r.change : r.change?.toFixed(2), r.ops?.value])])}
            className="h-10 px-3 rounded-md border border-input text-sm inline-flex items-center gap-2 hover:bg-muted" data-testid="button-download-directory">
            <Download className="h-4 w-4" /> CSV
          </button>
        </div>
      </div>
      <div className="rounded-xl border border-card-border bg-card overflow-x-auto rise">
        {rows.length ? (
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50">
              <tr>
                <Th k="name">Country</Th>
                <Th k="region">Region</Th>
                <Th k="value" right>{`${meta.short} ${period}`}</Th>
                <Th k="change" right>{signed ? 'YoY (items)' : 'YoY'}</Th>
                <th className="px-3 py-2.5 text-right font-mono text-[10px] uppercase tracking-[0.16em] font-normal text-muted-foreground hidden lg:table-cell" title="Licensed, authorized or declared postal operators in the national market (UPU 2.1)">Operators</th>
                <th className="px-3 py-2.5 text-left font-mono text-[10px] uppercase tracking-[0.16em] font-normal text-muted-foreground hidden md:table-cell">Sources</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, o, change, ops, srcs }) => (
                <tr key={c.code} className="border-b border-border/60 last:border-0 hover:bg-accent/40 transition-colors group" data-testid={`row-country-${c.code}`}>
                  <td className="px-3 py-2.5">
                    <Link href={`/country/${c.code}`} className="flex items-center gap-2.5 font-medium group-hover:text-accent-foreground" data-testid={`link-country-${c.code}`}>
                      <span className="font-mono text-[10px] w-8 text-center py-0.5 rounded border border-border text-muted-foreground">{c.code}</span>
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">{c.region}</td>
                  <td className="px-3 py-2.5 text-right font-mono tnum">
                    {o ? <><span style={{ color: signed ? (o.value >= 0 ? POS : NEG) : undefined }}>{signed ? fmtSigned(o.value, false) : fmtFull(o.value)}</span> <span className="text-[10px] text-muted-foreground">{o.unit}</span></> : <span className="text-muted-foreground/60 text-xs">unavailable</span>}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-mono tnum text-xs ${change == null ? 'text-muted-foreground/60' : change >= 0 ? 'text-[hsl(168_45%_30%)]' : 'text-[hsl(8_78%_44%)]'}`}>{signed ? fmtSigned(change) : fmtPct(change)}</td>
                  <td className="px-3 py-2.5 text-right font-mono tnum text-xs hidden lg:table-cell">{ops ? fmtFull(ops.value) : <span className="text-muted-foreground/50">—</span>}</td>
                  <td className="px-3 py-2.5 hidden md:table-cell">
                    <div className="flex gap-1">{srcs.map((s) => <span key={s} className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-secondary uppercase">{s}</span>)}</div>
                  </td>
                  <td className="pr-3"><ChevronRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 -translate-x-1 group-hover:translate-x-0 transition-all" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="p-6"><EmptyNote title="No countries match">Clear the search or widen the region filter.</EmptyNote></div>}
      </div>
    </>
  );
}
