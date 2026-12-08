import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PostalDataset } from '@workspace/api-client-react';
import { RefreshCw, Save, RotateCcw, Info, AlertTriangle, Menu, X } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  DEFAULT_FILTERS, METRIC_META, quarterlyPeriods, regions, sourceLabel, sourcesWithData,
  metricsForSource, yearsFor, yearsInDataset, indicator, metricMeta, unitsFor,
  type Filters, type Frequency,
} from '@/lib/postal';
import { cn } from '@/lib/utils';

/* ---------------- dataset ---------------- */
export function useDataset() {
  const queryKey = ['postal-dataset-static', import.meta.env.BASE_URL] as const;
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
      const response = await fetch(`${base}data/postal-dataset.json.gz`, { signal, cache: 'no-cache' });
      if (!response.ok) throw new Error(`Dataset request failed (${response.status})`);
      const compressed = await response.arrayBuffer();
      const bytes = new Uint8Array(compressed);
      // Some static servers transparently decode .gz assets; only decompress
      // when the response body still has the gzip signature.
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
        return await new Response(stream).json() as PostalDataset;
      }
      return JSON.parse(new TextDecoder().decode(compressed)) as PostalDataset;
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
export const DATASET_QUERY_KEY = ['postal-dataset-static', import.meta.env.BASE_URL] as const;

/* ---------------- filters ---------------- */
const STORE = 'postal-observatory:view';
type Ctx = { filters: Filters; set: (p: Partial<Filters>) => void; reset: () => void; save: () => void };
const FilterCtx = createContext<Ctx | null>(null);

export function FilterProvider({ children }: { children: ReactNode }) {
  const [filters, setFilters] = useState<Filters>(() => {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) return { ...DEFAULT_FILTERS, ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return DEFAULT_FILTERS;
  });
  const value = useMemo<Ctx>(
    () => ({
      filters,
      set: (p) => setFilters((f) => ({ ...f, ...p })),
      reset: () => {
        localStorage.removeItem(STORE);
        setFilters(DEFAULT_FILTERS);
      },
      save: () => localStorage.setItem(STORE, JSON.stringify(filters)),
    }),
    [filters],
  );
  return <FilterCtx.Provider value={value}>{children}</FilterCtx.Provider>;
}

export function useFilters() {
  const c = useContext(FilterCtx);
  if (!c) throw new Error('FilterProvider missing');
  return c;
}

/* ---------------- page meta ---------------- */
export function usePageMeta(title: string, description: string) {
  useEffect(() => {
    document.title = `${title} · Postal Observatory`;
    let m = document.querySelector('meta[name="description"]');
    if (!m) {
      m = document.createElement('meta');
      m.setAttribute('name', 'description');
      document.head.appendChild(m);
    }
    m.setAttribute('content', description);
  }, [title, description]);
}

/* ---------------- shell ---------------- */
const NAV = [
  { href: '/', label: 'Global' },
  { href: '/countries', label: 'Countries' },
  { href: '/compare', label: 'Compare' },
  { href: '/sources', label: 'Sources & method' },
];

export function Shell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const qc = useQueryClient();
  const { data, isFetching } = useDataset();
  const [open, setOpen] = useState(false);
  const active = (h: string) => (h === '/' ? loc === '/' : loc.startsWith(h) || (h === '/countries' && loc.startsWith('/country/')));

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <div className="airmail h-1.5 w-full" aria-hidden />
      <header className="bg-sidebar text-sidebar-foreground sticky top-0 z-40 border-b border-sidebar-border">
        <div className="max-w-[1440px] mx-auto px-4 md:px-8 h-16 flex items-center gap-6">
          <Link href="/" className="flex items-center gap-3 shrink-0" data-testid="link-home">
            <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden>
              <circle cx="16" cy="16" r="14" fill="none" stroke="hsl(8 78% 52%)" strokeWidth="2" strokeDasharray="3 2.2" />
              <circle cx="16" cy="16" r="8" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M2 16h28M16 2v28" stroke="currentColor" strokeWidth="1" opacity=".5" />
              <circle cx="21" cy="12" r="2.4" fill="hsl(8 78% 52%)" />
            </svg>
            <span className="leading-none">
              <span className="font-display text-lg font-semibold block">Postal Observatory</span>
              <span className="text-[10px] uppercase tracking-[0.22em] opacity-60 font-mono">Sector intelligence</span>
            </span>
          </Link>
          <nav className="hidden md:flex items-center gap-1 ml-4" aria-label="Primary">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                data-testid={`link-nav-${n.label.split(' ')[0].toLowerCase()}`}
                className={cn(
                  'relative px-3 py-2 text-sm rounded-md transition-colors hover:bg-sidebar-accent',
                  active(n.href) ? 'text-sidebar-foreground' : 'text-sidebar-foreground/65',
                )}
              >
                {n.label}
                {active(n.href) && <span className="absolute left-3 right-3 -bottom-[13px] h-[3px] bg-sidebar-primary rounded-full" />}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {data && (
              <span className="hidden lg:inline text-xs font-mono opacity-60 tnum" data-testid="text-dataset-size">
                {data.observations.length.toLocaleString()} obs · {data.countries.length} countries
              </span>
            )}
            <button
              onClick={() => qc.invalidateQueries({ queryKey: DATASET_QUERY_KEY })}
              disabled={isFetching}
              data-testid="button-refresh"
              className="inline-flex items-center gap-2 h-9 px-3 rounded-md border border-sidebar-border text-sm hover:bg-sidebar-accent transition-colors disabled:opacity-60"
              aria-label="Reload dataset"
            >
              <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
              <span className="hidden sm:inline">{isFetching ? 'Loading' : 'Refresh'}</span>
            </button>
            <button className="md:hidden h-9 w-9 grid place-items-center" onClick={() => setOpen((o) => !o)} aria-label="Menu" data-testid="button-menu">
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {open && (
          <nav className="md:hidden border-t border-sidebar-border px-4 py-2 flex flex-col">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className={cn('py-2.5 text-sm', active(n.href) ? 'text-sidebar-primary' : '')}>
                {n.label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 md:px-8 py-8">{children}</main>
      <footer className="border-t border-border mt-8">
        <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-6 text-xs text-muted-foreground flex flex-col md:flex-row gap-3 md:items-start justify-between">
          <p className="max-w-3xl leading-relaxed" data-testid="text-dataset-notes">
            <Info className="inline h-3.5 w-3.5 mr-1 -mt-0.5" />
            {data?.notes || 'Figures are shown exactly as published by each source. Missing observations are shown as unavailable, never as zero.'}
          </p>
          <p className="font-mono shrink-0">Totals = reporting countries only</p>
        </div>
      </footer>
    </div>
  );
}

/* ---------------- page header ---------------- */
export function PageHeader({ kicker, title, children, aside }: { kicker: string; title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="rise flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
      <div className="max-w-3xl">
        <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-accent-foreground mb-2">{kicker}</p>
        <h1 className="font-display text-4xl md:text-5xl font-semibold leading-[1.02]">{title}</h1>
        {children && <div className="mt-3 text-muted-foreground leading-relaxed">{children}</div>}
      </div>
      {aside}
    </div>
  );
}

/* ---------------- filter bar ---------------- */
export function FilterBar({ ds, showRegion = true, showPeriod = true }: { ds: PostalDataset; showRegion?: boolean; showPeriod?: boolean }) {
  const { filters: f, set, reset, save } = useFilters();
  const { toast } = useToast();
  const srcs = sourcesWithData(ds);
  const metrics = metricsForSource(ds, f.source);
  const years = yearsFor(ds, f.source, f.metric);
  const selectableYears = years.length ? years : yearsInDataset(ds, f.source);
  const units = unitsFor(ds, f.source, f.metric, f.frequency);
  const periods = quarterlyPeriods(ds, f.source, f.metric);
  const quarterlyAvailable = periods.length > 0;

  useEffect(() => {
    if (!srcs.includes(f.source)) {
      const source = srcs.includes('upu') ? 'upu' : srcs[0];
      const sourceMetrics = metricsForSource(ds, source);
      set({ source, metric: sourceMetrics.includes('letters') ? 'letters' : sourceMetrics[0] ?? '', frequency: 'annual', period: null, unit: 'all' });
      return;
    }
    if (!metrics.includes(f.metric)) {
      const metric = metrics.includes('letters') ? 'letters' : metrics[0];
      const availableYears = metric ? yearsFor(ds, f.source, metric) : [];
      set({ metric, year: availableYears.at(-1) ?? yearsInDataset(ds, f.source).at(-1) ?? f.year, frequency: 'annual', period: null, unit: 'all' });
      return;
    }
    if (f.unit !== 'all' && !units.includes(f.unit)) set({ unit: 'all' });
    if (f.frequency === 'annual' && selectableYears.length && !selectableYears.includes(f.year)) set({ year: selectableYears.at(-1)! });
    if (f.frequency === 'quarterly' && !quarterlyAvailable) set({ frequency: 'annual', period: null });
    else if (f.frequency === 'quarterly' && (!f.period || !periods.includes(f.period))) set({ period: periods[periods.length - 1] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.frequency, f.source, f.metric, f.year, f.period, f.unit, quarterlyAvailable, periods.join('|'), metrics.join('|'), years.join('|'), units.join('|'), srcs.join('|')]);

  const Field = ({ label, children }: { label: string; children: ReactNode }) => (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{label}</span>
      {children}
    </label>
  );
  const trig = 'h-9 bg-card text-sm';

  return (
    <div className="rise rounded-xl border border-card-border bg-card/80 backdrop-blur p-3 md:p-4 mb-6 sticky top-[70px] z-30 shadow-[0_8px_24px_-18px_hsl(222_55%_20%/.5)]">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-[1.05fr_1.4fr_.82fr_.75fr_1fr_.95fr_auto] gap-3 items-end">
        <Field label="Source">
          <Select value={f.source} onValueChange={(v) => {
            const available = metricsForSource(ds, v);
            const metric = available.includes(f.metric) ? f.metric : available.includes('letters') ? 'letters' : available[0] ?? '';
            const availableYears = metric ? yearsFor(ds, v, metric) : [];
            set({ source: v, metric, year: availableYears.at(-1) ?? yearsInDataset(ds, v).at(-1) ?? f.year, frequency: 'annual', period: null, unit: 'all' });
          }}>
            <SelectTrigger className={trig} data-testid="select-source"><SelectValue /></SelectTrigger>
            <SelectContent>
              {srcs.map((s) => <SelectItem key={s} value={s}>{sourceLabel(ds, s)}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Metric">
          <Select value={f.metric} onValueChange={(v) => set({ metric: v, year: yearsFor(ds, f.source, v).at(-1) ?? yearsInDataset(ds, f.source).at(-1) ?? f.year, frequency: 'annual', period: null, unit: 'all' })}>
            <SelectTrigger className={trig} data-testid="select-metric"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Array.from(new Set(metrics.map((m) => indicator(ds, m)?.section || METRIC_META[m].group || 'Other'))).map((section) => (
                <SelectGroup key={section}>
                  <SelectLabel className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{section}</SelectLabel>
                  {metrics.filter((m) => (indicator(ds, m)?.section || METRIC_META[m].group || 'Other') === section).map((m) => (
                    <SelectItem key={m} value={m}>{metricMeta(ds, m).label}{indicator(ds, m)?.unit ? ` · ${indicator(ds, m)?.unit}` : ''}</SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Unit">
          <Select value={f.unit || 'all'} onValueChange={(v) => set({ unit: v })}>
            <SelectTrigger className={trig} data-testid="select-unit"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All units</SelectItem>
              {units.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Frequency">
          <div className="flex h-9 rounded-md border border-input bg-card p-0.5">
            {(['annual', 'quarterly'] as Frequency[]).map((fr) => {
              const dis = fr === 'quarterly' && !quarterlyAvailable;
              return (
                <button
                  key={fr}
                  disabled={dis}
                  title={dis ? 'No quarterly data for this source and metric' : undefined}
                  onClick={() => set({ frequency: fr })}
                  data-testid={`button-frequency-${fr}`}
                  className={cn(
                    'flex-1 text-xs rounded-[5px] capitalize transition-all disabled:opacity-35 disabled:cursor-not-allowed',
                    f.frequency === fr ? 'bg-primary text-primary-foreground shadow-sm' : 'hover:bg-muted',
                  )}
                >
                  {fr}
                </button>
              );
            })}
          </div>
        </Field>
        {showPeriod && (f.frequency === 'annual' ? (
          <Field label="Year">
            <Select value={String(f.year)} onValueChange={(v) => set({ year: Number(v) })}>
              <SelectTrigger className={trig} data-testid="select-year"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[...selectableYears].reverse().map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <Field label="Quarter">
            <Select value={f.period ?? ''} onValueChange={(v) => set({ period: v })}>
              <SelectTrigger className={trig} data-testid="select-quarter"><SelectValue placeholder="Quarter" /></SelectTrigger>
              <SelectContent>
                {[...periods].reverse().map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        ))}
        {showRegion ? (
          <Field label="Region">
            <Select value={f.region} onValueChange={(v) => set({ region: v })}>
              <SelectTrigger className={trig} data-testid="select-region"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All regions</SelectItem>
                {regions(ds).map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        ) : <div className="hidden xl:block" />}
        <div className="flex gap-1.5 col-span-2 md:col-span-1 justify-end">
          <button
            onClick={() => { save(); toast({ title: 'View saved', description: 'Filters will be restored on your next visit.' }); }}
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-input text-xs hover:bg-muted transition-colors"
            data-testid="button-save-view"
          >
            <Save className="h-3.5 w-3.5" /> Save view
          </button>
          <button onClick={reset} className="h-9 w-9 grid place-items-center rounded-md border border-input hover:bg-muted transition-colors" aria-label="Reset filters" title="Reset to defaults" data-testid="button-reset-filters">
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <p className="mt-2.5 text-[11px] text-muted-foreground leading-snug">
        <span className="font-semibold text-foreground">{metricMeta(ds, f.metric).label}.</span> {metricMeta(ds, f.metric).explain}
      </p>
    </div>
  );
}

/* ---------------- states ---------------- */
export function LoadingState() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dataset">
      <Skeleton className="h-14 w-2/3 max-w-xl" />
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid md:grid-cols-4 gap-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      <div className="grid lg:grid-cols-3 gap-4"><Skeleton className="h-96 lg:col-span-2 rounded-xl" /><Skeleton className="h-96 rounded-xl" /></div>
    </div>
  );
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="max-w-lg mx-auto text-center py-20 rise">
      <div className="mx-auto w-14 h-14 rounded-full bg-accent grid place-items-center mb-4"><AlertTriangle className="h-6 w-6 text-accent-foreground" /></div>
      <h2 className="font-display text-2xl font-semibold">The dataset did not arrive</h2>
      <p className="text-muted-foreground mt-2">The statistics service could not be reached. Nothing is shown rather than showing stale or estimated figures.</p>
      <button onClick={onRetry} className="mt-6 h-10 px-5 rounded-md bg-primary text-primary-foreground text-sm inline-flex items-center gap-2" data-testid="button-retry">
        <RefreshCw className="h-4 w-4" /> Try again
      </button>
    </div>
  );
}

export function EmptyNote({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="perf rounded-lg py-10 px-6 text-center bg-muted/40">
      <p className="font-display text-lg">{title}</p>
      {children && <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">{children}</p>}
    </div>
  );
}

export function DataGate({ children }: { children: (ds: PostalDataset) => ReactNode }) {
  const { data, isLoading, isError, refetch } = useDataset();
  if (isLoading) return <LoadingState />;
  if (isError || !data) return <ErrorState onRetry={() => refetch()} />;
  return <>{children(data)}</>;
}

export function Panel({ title, sub, children, className, actions }: { title: string; sub?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={cn('rise rounded-xl border border-card-border bg-card p-4 md:p-5', className)}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-lg font-semibold leading-tight">{title}</h2>
          {sub && <p className="text-xs text-muted-foreground mt-1 leading-snug">{sub}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export const tooltipStyle = {
  background: 'hsl(44 45% 98%)',
  border: '1px solid hsl(38 24% 80%)',
  borderRadius: 8,
  fontSize: 13,
  boxShadow: '0 8px 24px -12px hsl(222 55% 20% / .35)',
};
