import { useState } from 'react';
import { useLocation } from 'wouter';
import type { PostalCountry, PostalObservation } from '@workspace/api-client-react';
import { fmtFull, fmtSigned, balanceWord } from '@/lib/postal';

const W = 1000;
const H = 500;
const px = (lon: number) => ((lon + 180) / 360) * W;
const py = (lat: number) => ((90 - lat) / 180) * H;

/* Coarse continental outlines (lon, lat) for orientation only */
const LAND: [number, number][][] = [
  [[-168, 66], [-140, 70], [-95, 72], [-62, 66], [-55, 50], [-80, 25], [-97, 18], [-83, 9], [-105, 22], [-125, 40], [-150, 60]],
  [[-80, 9], [-50, 0], [-35, -8], [-40, -22], [-58, -38], [-70, -54], [-75, -40], [-72, -18], [-81, -4]],
  [[-10, 36], [-9, 44], [-3, 48], [5, 54], [12, 58], [28, 71], [60, 70], [100, 76], [140, 72], [180, 68], [160, 58], [140, 45], [122, 30], [108, 20], [100, 8], [80, 8], [72, 20], [57, 25], [48, 30], [36, 36], [28, 41], [15, 38], [3, 42]],
  [[-17, 21], [-10, 35], [10, 37], [32, 31], [43, 12], [51, 11], [40, -15], [32, -28], [20, -35], [12, -18], [9, 4], [-8, 5], [-17, 14]],
  [[114, -22], [122, -18], [136, -12], [146, -18], [153, -28], [146, -39], [135, -35], [115, -34]],
];

export function WorldMap({
  countries,
  obs,
  highlight,
  signed = false,
}: {
  countries: PostalCountry[];
  obs: PostalObservation[];
  highlight?: string;
  signed?: boolean;
}) {
  const [, nav] = useLocation();
  const [hover, setHover] = useState<string | null>(null);
  const vals = new Map(obs.map((o) => [o.country, o]));
  const max = Math.max(1, ...obs.map((o) => Math.abs(o.value)));
  const fmtV = (o: PostalObservation) => (signed ? `${fmtSigned(o.value, false)} ${o.unit} (${balanceWord(o.value)})` : `${fmtFull(o.value)} ${o.unit}`);
  const hc = countries.find((c) => c.code === hover);
  const ho = hover ? vals.get(hover) : undefined;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={signed ? "Map of reporting countries; bubble area proportional to absolute net balance, colour shows direction" : "Map of reporting countries; bubble area proportional to the selected metric"}>
        <defs>
          <radialGradient id="bub" cx="35%" cy="35%">
            <stop offset="0%" stopColor="hsl(8 85% 62%)" />
            <stop offset="100%" stopColor="hsl(8 78% 46%)" />
          </radialGradient>
          <radialGradient id="bubPos" cx="35%" cy="35%">
            <stop offset="0%" stopColor="hsl(168 45% 48%)" />
            <stop offset="100%" stopColor="hsl(168 45% 30%)" />
          </radialGradient>
        </defs>
        <rect width={W} height={H} rx="10" fill="hsl(206 45% 93%)" />
        {[-60, -30, 0, 30, 60].map((l) => (
          <line key={`la${l}`} x1={0} x2={W} y1={py(l)} y2={py(l)} stroke="hsl(206 40% 82%)" strokeWidth={l === 0 ? 1.2 : 0.6} strokeDasharray={l === 0 ? '' : '3 4'} />
        ))}
        {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((l) => (
          <line key={`lo${l}`} y1={0} y2={H} x1={px(l)} x2={px(l)} stroke="hsl(206 40% 82%)" strokeWidth={0.6} strokeDasharray="3 4" />
        ))}
        {LAND.map((poly, i) => (
          <polygon key={i} points={poly.map(([lo, la]) => `${px(lo)},${py(la)}`).join(' ')} fill="hsl(42 38% 95%)" stroke="hsl(38 22% 78%)" strokeWidth={1} strokeLinejoin="round" />
        ))}
        {countries.map((c) => {
          if (c.lon == null || c.lat == null) return null;
          const o = vals.get(c.code);
          const x = px(c.lon);
          const y = py(c.lat);
          const isH = hover === c.code || highlight === c.code;
          if (!o)
            return (
              <circle key={c.code} cx={x} cy={y} r={2.6} fill="none" stroke="hsl(222 14% 55%)" strokeWidth={0.9} opacity={0.6}
                onMouseEnter={() => setHover(c.code)} onMouseLeave={() => setHover(null)} onClick={() => nav(`/country/${c.code}`)} className="cursor-pointer" />
            );
          const r = 3 + Math.sqrt(Math.abs(o.value) / max) * 30;
          const fill = signed && o.value > 0 ? 'url(#bubPos)' : 'url(#bub)';
          return (
            <g key={c.code} className="cursor-pointer" onMouseEnter={() => setHover(c.code)} onMouseLeave={() => setHover(null)} onClick={() => nav(`/country/${c.code}`)}
              tabIndex={0} role="link" aria-label={`${c.name}: ${fmtV(o)}`} onKeyDown={(e) => e.key === 'Enter' && nav(`/country/${c.code}`)} data-testid={`map-country-${c.code}`}>
              <circle cx={x} cy={y} r={r} fill={fill} fillOpacity={isH ? 0.95 : 0.55} stroke={isH ? 'hsl(222 55% 20%)' : 'hsl(8 70% 40%)'} strokeWidth={isH ? 2 : 0.8} style={{ transition: 'fill-opacity .2s' }} />
              <circle cx={x} cy={y} r={1.6} fill="hsl(222 55% 20%)" />
            </g>
          );
        })}
      </svg>
      {hc && (
        <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-popover-border bg-popover/95 px-3 py-2 shadow-lg text-sm">
          <p className="font-semibold">{hc.name}</p>
          <p className="text-xs text-muted-foreground">{hc.region}</p>
          <p className="font-mono tnum mt-1">{ho ? fmtV(ho) : 'Not reported for this selection'}</p>
        </div>
      )}
      <div className="absolute bottom-2 right-3 flex items-center gap-3 text-[10px] font-mono text-muted-foreground bg-card/80 rounded px-2 py-1">
        {signed ? (
          <>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[hsl(168_45%_38%)] opacity-80" />net exporter</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[hsl(8_78%_52%)] opacity-70" />net importer</span>
          </>
        ) : <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[hsl(8_78%_52%)] opacity-70" />reported</span>}
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full border border-muted-foreground" />unavailable</span>
        <span className="hidden sm:inline">· plotted at reference coordinates</span>
      </div>
    </div>
  );
}
