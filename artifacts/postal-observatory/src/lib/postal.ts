import type { PostalDataset, PostalObservation, PostalCountry, PostalIndicator } from '@workspace/api-client-react';

export type Metric = string;
export type Frequency = PostalObservation['frequency'];
export type MetricGroup = string;

type Meta = { label: string; short: string; explain: string; group: MetricGroup; signed?: boolean };
const legacyMeta: Record<string, Meta> = {
  letters: { label: 'Letter-post items', short: 'Letters', group: 'domestic', explain: 'Domestic letter-post items handled by the designated operator (UPU) or reported market scope. Check scope per observation.' },
  parcels: { label: 'Parcels', short: 'Parcels', group: 'domestic', explain: 'Domestic parcels handled by the designated operator or reported market scope.' },
  express: { label: 'Express items', short: 'Express', group: 'domestic', explain: 'Domestic express items handled by the designated operator.' },
  operators: { label: 'Postal operators', short: 'Operators', group: 'market', explain: 'Licensed, authorized or declared postal operators in the national market; definitions differ.' },
  revenue: { label: 'Operating revenue (total)', short: 'Revenue', group: 'revenue', explain: 'Operating revenue in the reported unit. Currencies are never converted or mixed.' },
  employees: { label: 'Staff', short: 'Staff', group: 'market', explain: 'Staff employed by the designated postal operator as reported.' },
  offices: { label: 'Permanent post offices', short: 'Offices', group: 'market', explain: 'Permanent post offices open to the public, as reported.' },
};
const flows = ['imports', 'exports', 'balance'];
const flowMeta = (metric: string): Meta => ({
  label: metric.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
  short: metric.replaceAll('_', ' '),
  group: 'international',
  signed: metric.endsWith('balance') || metric === 'balance',
  explain: metric.endsWith('balance') || metric === 'balance'
    ? 'Exports minus imports in items. Positive means net exporter; negative means net importer.'
    : 'Designated-operator international mail in items. Scope follows the published observation.',
});
export const METRIC_META: Record<string, Meta> = new Proxy(legacyMeta, {
  get(target, key: string) { return target[key] ?? (flows.some((x) => key.endsWith(x)) ? flowMeta(key) : { label: key.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()), short: key.replaceAll('_', ' '), group: 'other', explain: 'Officially reported indicator. Consult the observation scope and source notes.' }); },
});
export const CORE_METRICS = ['letters', 'parcels', 'express', 'operators', 'revenue', 'employees', 'offices'];
export type FlowProduct = 'total' | 'letters' | 'parcels' | 'express';
export const FLOW_PRODUCTS: { id: FlowProduct; label: string }[] = [
  { id: 'total', label: 'All products' }, { id: 'letters', label: 'Letter post' }, { id: 'parcels', label: 'Parcels' }, { id: 'express', label: 'Express' },
];
export function flowMetrics(p: FlowProduct): { imports: Metric; exports: Metric; balance: Metric } {
  return p === 'total' ? { imports: 'imports', exports: 'exports', balance: 'balance' } : { imports: `${p}_imports`, exports: `${p}_exports`, balance: `${p}_balance` };
}
export function indicator(ds: PostalDataset, metric: Metric): PostalIndicator | undefined { return ds.indicators?.find((i) => i.metric === metric); }
export function metricMeta(ds: PostalDataset, metric: Metric): Meta {
  const d = indicator(ds, metric);
  const legacy = METRIC_META[metric] as Meta;
  return { ...legacy, label: d?.name || legacy.label, short: d?.name || legacy.short, group: d?.group || legacy.group, explain: [legacy.explain, d?.unit ? `Unit: ${d.unit}.` : '', d?.section ? `Section: ${d.section}.` : ''].filter(Boolean).join(' ') };
}
export function metricsForSource(ds: PostalDataset, source: string): Metric[] {
  const observed = new Set([
    ...ds.observations.filter((o) => o.source === source).map((o) => o.metric),
    ...ds.missingObservations.filter((o) => o.source === source).map((o) => o.metric),
  ]);
  return (ds.indicators ?? []).filter((i) => observed.has(i.metric)).map((i) => i.metric)
    .concat([...observed].filter((m) => !ds.indicators?.some((i) => i.metric === m)).sort());
}
export function yearsFor(ds: PostalDataset, source: string, metric: Metric, frequency: Frequency = 'annual'): number[] {
  return [...new Set(ds.observations.filter((o) => o.source === source && o.metric === metric && o.frequency === frequency).map((o) => o.year))].sort((a, b) => a - b);
}
export function yearsInDataset(ds: PostalDataset, source?: string): number[] {
  return [...new Set(ds.observations.filter((o) => !source || o.source === source).map((o) => o.year))].sort((a, b) => a - b);
}
export function metricAggregation(ds: PostalDataset, metric: Metric): 'sum' | 'median' {
  const aggregation = indicator(ds, metric)?.aggregation;
  if (aggregation) return aggregation;
  const text = `${metric} ${indicator(ds, metric)?.type ?? ''}`.toLowerCase();
  return /rate|ratio|percent|percentage|share|exchange/.test(text) ? 'median' : 'sum';
}
export function aggregate(values: number[], mode: 'sum' | 'median') {
  if (!values.length) return null;
  if (mode === 'sum') return values.reduce((a, b) => a + b, 0);
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
}
export function isSigned(m: Metric) { return !!(METRIC_META[m] as Meta).signed || m.endsWith('_balance') || m === 'balance'; }
export function fmtSigned(v: number | null | undefined, compact = true) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const s = compact ? fmtCompact(Math.abs(v)) : fmtFull(Math.abs(v));
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : '0';
}
export const balanceWord = (v: number) => (v > 0 ? 'net exporter' : v < 0 ? 'net importer' : 'balanced');
export const POS = 'hsl(168 45% 32%)';
export const NEG = 'hsl(8 78% 50%)';
export const SERIES_COLORS = ['hsl(222 55% 26%)', 'hsl(8 78% 52%)', 'hsl(206 72% 44%)', 'hsl(38 82% 46%)'];
export const REGION_COLORS = ['hsl(222 55% 26%)', 'hsl(8 78% 52%)', 'hsl(206 72% 44%)', 'hsl(38 82% 46%)', 'hsl(168 45% 34%)', 'hsl(330 45% 42%)', 'hsl(260 25% 45%)', 'hsl(90 30% 38%)'];
export interface Filters { source: string; metric: Metric; year: number; region: string; frequency: Frequency; period: string | null; unit: string }
export const DEFAULT_FILTERS: Filters = { source: 'upu', metric: 'letters', year: 0, region: 'all', frequency: 'annual', period: null, unit: 'all' };
export function countryMap(ds: PostalDataset) { return new Map<string, PostalCountry>(ds.countries.map((c) => [c.code, c])); }
export function regions(ds: PostalDataset) { return Array.from(new Set(ds.countries.map((c) => c.region))).sort(); }
export function sourcesWithData(ds: PostalDataset) { return Array.from(new Set([...ds.observations.map((o) => o.source), ...ds.missingObservations.map((o) => o.source)])); }
export function quarterlyPeriods(ds: PostalDataset, source: string, metric: Metric) {
  return Array.from(new Set(ds.observations.filter((o) => o.frequency === 'quarterly' && o.source === source && o.metric === metric).map((o) => o.period))).sort();
}
export function unitsFor(ds: PostalDataset, source: string, metric: Metric, frequency?: Frequency) {
  return [...new Set(ds.observations.filter((o) => o.source === source && o.metric === metric && (!frequency || o.frequency === frequency)).map((o) => o.unit))].sort();
}
export function hasQuarterly(ds: PostalDataset, source?: string) { return ds.observations.some((o) => o.frequency === 'quarterly' && (!source || o.source === source)); }
export function sliceObs(ds: PostalDataset, f: Filters): PostalObservation[] {
  const cm = countryMap(ds); const byCountry = new Map<string, PostalObservation>();
  for (const o of ds.observations) {
    if (o.source !== f.source || o.metric !== f.metric || o.frequency !== f.frequency || (f.unit && f.unit !== 'all' && o.unit !== f.unit)) continue;
    if (f.frequency === 'annual' ? o.year !== f.year : o.period !== f.period) continue;
    const c = cm.get(o.country);
    if (f.region !== 'all' && c?.region !== f.region) continue;
    byCountry.set(o.country, o);
  }
  return Array.from(byCountry.values());
}
export function byUnit(obs: PostalObservation[]) {
  const m = new Map<string, PostalObservation[]>();
  obs.forEach((o) => m.set(o.unit, [...(m.get(o.unit) ?? []), o]));
  return m;
}
export function findObs(ds: PostalDataset, country: string, metric: Metric, source: string, frequency: Frequency, periodOrYear: string | number) {
  return ds.observations.find((o) => o.country === country && o.metric === metric && o.source === source && o.frequency === frequency && (frequency === 'annual' ? o.year === periodOrYear : o.period === periodOrYear));
}
export function preferredUnit(ds: PostalDataset, country: string, metric: Metric, source: string, frequency: Frequency = 'annual') {
  const counts = new Map<string, number>();
  ds.observations.filter((o) => o.country === country && o.metric === metric && o.source === source && o.frequency === frequency).forEach((o) => counts.set(o.unit, (counts.get(o.unit) ?? 0) + 1));
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
export function annualSeries(ds: PostalDataset, country: string, metric: Metric, source: string, unit?: string) {
  const selectedUnit = unit ?? preferredUnit(ds, country, metric, source);
  return yearsFor(ds, source, metric).map((y) => {
    const o = ds.observations.find((item) => item.country === country && item.metric === metric && item.source === source && item.frequency === 'annual' && item.year === y && item.unit === selectedUnit);
    return { year: y, value: o?.value ?? null, unit: o?.unit ?? (selectedUnit || null) };
  });
}
export function fmtCompact(v: number | null | undefined) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 2 }).format(v);
}
export function fmtFull(v: number | null | undefined) { if (v === null || v === undefined || Number.isNaN(v)) return '—'; return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 }).format(v); }
export function fmtPct(v: number | null | undefined) { if (v === null || v === undefined || !Number.isFinite(v)) return '—'; return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`; }
export function pctChange(curr?: number | null, prev?: number | null) { if (curr == null || prev == null || prev === 0) return null; return ((curr - prev) / prev) * 100; }
export function sourceLabel(ds: PostalDataset, id: string) { return ds.sources.find((s) => s.id === id)?.name ?? id.toUpperCase(); }
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}
export function filterSlug(f: Filters) { return [f.source, f.metric, f.frequency === 'annual' ? f.year : f.period, f.region === 'all' ? 'all-regions' : f.region].join('_').replace(/\s+/g, '-').toLowerCase(); }
