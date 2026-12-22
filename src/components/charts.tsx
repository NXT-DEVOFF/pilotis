import React, { useEffect, useId, useRef, useState } from 'react';
import { formatDate } from '@shared/date';

export const PALETTE = ['#111111', '#3f3f46', '#52525b', '#71717a', '#8a8a92', '#a1a1aa', '#b8b8bd', '#d4d4d8', '#e4e4e7', '#f0f0ef'];

// Graphiques SVG légers, sans bibliothèque externe : le rendu ne charge que le strict nécessaire
// (un ResizeObserver par graphique, pas de dépendance de tracé ni d'animation).
// Chaque graphique est focusable au clavier (flèches pour parcourir les valeurs, Échap pour quitter),
// décrit par un résumé pour les lecteurs d'écran et annonce la valeur survolée dans une zone live.

interface TooltipEntry {
  name?: string;
  value?: number;
  color?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  valueFormatter?: (value: number, name?: string) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="chart-tooltip">
      {label !== undefined && <div className="chart-tooltip-label">{String(label)}</div>}
      {payload.map((entry, idx) => (
        <div key={idx} className="chart-tooltip-row">
          <span className="chart-tooltip-dot" style={{ backgroundColor: entry.color || PALETTE[idx % PALETTE.length] }} />
          <span>{entry.name}</span>
          <b>{entry.value !== undefined && entry.value !== null ? (valueFormatter ? valueFormatter(Number(entry.value), String(entry.name ?? '')) : String(entry.value)) : '—'}</b>
        </div>
      ))}
    </div>
  );
}

export function ChartLegend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="chart-legend">
      {items.map((item) => (
        <span key={item.label} className="chart-legend-item">
          <span className={item.dashed ? 'legend-dash' : 'legend-dot'} style={item.dashed ? { borderColor: item.color } : { backgroundColor: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

/** Mesure la largeur disponible du graphique pour tracer en pixels réels (textes non déformés). */
function useChartWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = Math.round(el.clientWidth);
      setWidth((prev) => (prev === next ? prev : next));
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function floatingTooltipStyle(left: number, width: number): React.CSSProperties {
  const estimated = Math.min(176, Math.max(96, width - 8));
  return { left: Math.max(4, Math.min(left, width - estimated - 4)), top: 6 };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = Math.pow(10, exponent);
  const fraction = value / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * base;
}

function topRoundedBar(x: number, y: number, w: number, h: number, radius: number): string {
  if (h <= 0) return '';
  const r = Math.min(radius, w / 2, h);
  return `M${x.toFixed(2)},${(y + h).toFixed(2)} L${x.toFixed(2)},${(y + r).toFixed(2)} Q${x.toFixed(2)},${y.toFixed(2)} ${(x + r).toFixed(2)},${y.toFixed(2)} L${(x + w - r).toFixed(2)},${y.toFixed(2)} Q${(x + w).toFixed(2)},${y.toFixed(2)} ${(x + w).toFixed(2)},${(y + r).toFixed(2)} L${(x + w).toFixed(2)},${(y + h).toFixed(2)} Z`;
}

/** Navigation clavier commune aux graphiques : flèches, Début/Fin, Échap. */
function chartKeyDown(e: React.KeyboardEvent<SVGSVGElement>, count: number, setHover: React.Dispatch<React.SetStateAction<number | null>>): void {
  if (e.key === 'Escape') {
    setHover(null);
    return;
  }
  const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';
  const backward = e.key === 'ArrowLeft' || e.key === 'ArrowUp';
  if ((!forward && !backward && e.key !== 'Home' && e.key !== 'End') || count <= 0) return;
  e.preventDefault();
  setHover((prev) => {
    if (e.key === 'Home') return 0;
    if (e.key === 'End') return count - 1;
    if (prev === null) return forward ? 0 : count - 1;
    return forward ? Math.min(count - 1, prev + 1) : Math.max(0, prev - 1);
  });
}

export function AreaProgressChart({
  data,
  height = 230,
  valueFormatter,
}: {
  data: { date: string; actual: number; planned: number }[];
  height?: number;
  valueFormatter?: (value: number) => string;
}) {
  const fmt = valueFormatter ?? ((v: number) => `${Math.round(v)} %`);
  const [ref, width] = useChartWidth();
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const detailId = `chart-detail-${uid}`;
  const h = height;
  const w = width;
  const n = data.length;
  const pad = { top: 10, right: 12, bottom: 24, left: 38 };
  const innerW = Math.max(10, w - pad.left - pad.right);
  const innerH = Math.max(10, h - pad.top - pad.bottom);
  const bottom = pad.top + innerH;
  const xAt = (i: number) => pad.left + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const yAt = (v: number) => pad.top + innerH - clamp01((Number(v) || 0) / 100) * innerH;
  const linePath = (key: 'actual' | 'planned') => data.map((d, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(2)},${yAt(d[key]).toFixed(2)}`).join(' ');
  const areaPath = n > 0 ? `${linePath('actual')} L${xAt(n - 1).toFixed(2)},${bottom.toFixed(2)} L${xAt(0).toFixed(2)},${bottom.toFixed(2)} Z` : '';
  const yTicks = [0, 25, 50, 75, 100];
  const xTickIndices: number[] = [];
  if (n > 0) {
    const maxLabels = Math.max(2, Math.floor(innerW / 54));
    const step = Math.max(1, Math.ceil((n - 1) / Math.max(1, maxLabels - 1)));
    for (let i = 0; i < n; i += step) xTickIndices.push(i);
    if (xTickIndices[xTickIndices.length - 1] !== n - 1) {
      if (xTickIndices.length > 1 && xAt(n - 1) - xAt(xTickIndices[xTickIndices.length - 1]) < 44) xTickIndices[xTickIndices.length - 1] = n - 1;
      else xTickIndices.push(n - 1);
    }
  }
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (n === 0) return;
    const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!rect) return;
    const ratio = (e.clientX - rect.left - pad.left) / innerW;
    setHover(Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1)))));
  };
  const hovered = hover !== null && hover >= 0 && hover < n ? data[hover] : null;
  const summary =
    n === 0
      ? 'Évolution de la progression : aucune donnée.'
      : `Évolution de la progression sur ${n} jours, du ${formatDate(data[0].date)} au ${formatDate(data[n - 1].date)}. Dernier point : réel ${fmt(data[n - 1].actual)}, prévu ${fmt(data[n - 1].planned)}. Flèches gauche et droite pour parcourir les valeurs.`;
  const detail = data.map((d) => `${formatDate(d.date)} : réel ${fmt(d.actual)}, prévu ${fmt(d.planned)}`).join(' ; ');
  const liveText = hovered ? `${formatDate(hovered.date)} : réel ${fmt(hovered.actual)}, prévu ${fmt(hovered.planned)}` : '';
  return (
    <div ref={ref} className="chart-box" style={{ height }}>
      {w > 0 && (
        <>
          <svg
            className="chart-svg"
            width={w}
            height={h}
            viewBox={`0 0 ${w} ${h}`}
            role="img"
            tabIndex={0}
            aria-label={summary}
            aria-describedby={detailId}
            onKeyDown={(e) => chartKeyDown(e, n, setHover)}
            onBlur={() => setHover(null)}
          >
            <defs>
              <linearGradient id={`grad-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.36} />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={w - pad.right} y1={yAt(t)} y2={yAt(t)} stroke="var(--chart-grid)" strokeDasharray="3 6" />
                <text x={pad.left - 7} y={yAt(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--text-muted)">
                  {t}%
                </text>
              </g>
            ))}
            {xTickIndices.map((i) => (
              <text
                key={i}
                x={xAt(i)}
                y={h - 6}
                textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}
                fontSize={11}
                fill="var(--text-muted)"
              >
                {formatDate(data[i].date).slice(0, 5)}
              </text>
            ))}
            {areaPath && <path d={areaPath} fill={`url(#grad-${uid})`} />}
            {n > 0 && <path d={linePath('planned')} fill="none" stroke="#a1a1aa" strokeWidth={2} strokeDasharray="5 5" strokeLinecap="round" strokeLinejoin="round" />}
            {n > 0 && <path d={linePath('actual')} fill="none" stroke="var(--accent)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />}
            {hovered && hover !== null && (
              <g pointerEvents="none">
                <line x1={xAt(hover)} x2={xAt(hover)} y1={pad.top} y2={bottom} stroke="var(--chart-grid)" />
                <circle cx={xAt(hover)} cy={yAt(hovered.planned)} r={4} fill="#a1a1aa" stroke="var(--surface)" strokeWidth={1.5} />
                <circle cx={xAt(hover)} cy={yAt(hovered.actual)} r={5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={1.5} />
              </g>
            )}
            <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
          <p id={detailId} className="sr-only">
            {detail || 'Aucune donnée.'}
          </p>
          <div className="sr-only" role="status" aria-live="polite">
            {liveText}
          </div>
          {hovered && hover !== null && (
            <div className="chart-tooltip chart-tooltip-floating" aria-hidden="true" style={floatingTooltipStyle(xAt(hover) + 12, w)}>
              <ChartTooltip
                active
                label={formatDate(String(hovered.date))}
                valueFormatter={(v) => fmt(v)}
                payload={[
                  { name: 'Prévu', value: hovered.planned, color: '#a1a1aa' },
                  { name: 'Réel', value: hovered.actual, color: 'var(--accent)' },
                ]}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function BarSeriesChart({
  data,
  xKey,
  series,
  height = 230,
  valueFormatter,
  xTickFormatter,
  stacked = false,
  domain,
}: {
  data: Record<string, any>[];
  xKey: string;
  series: { key: string; label: string; color: string }[];
  height?: number;
  valueFormatter?: (value: number, name?: string) => string;
  xTickFormatter?: (value: any) => string;
  stacked?: boolean;
  domain?: [number, number];
}) {
  const [ref, width] = useChartWidth();
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const detailId = `chart-detail-${uid}`;
  const h = height;
  const w = width;
  const n = data.length;
  const pad = { top: 10, right: 12, bottom: 26, left: 58 };
  const innerW = Math.max(10, w - pad.left - pad.right);
  const innerH = Math.max(10, h - pad.top - pad.bottom);
  const baseline = pad.top + innerH;
  const valueOf = (row: Record<string, any>, key: string) => {
    const v = Number(row?.[key]);
    return Number.isFinite(v) ? v : 0;
  };
  const maxData =
    n === 0
      ? 0
      : Math.max(
          ...data.map((row) =>
            stacked ? series.reduce((sum, s) => sum + Math.max(0, valueOf(row, s.key)), 0) : Math.max(0, ...series.map((s) => valueOf(row, s.key))),
          ),
        );
  const yMin = domain ? domain[0] : 0;
  const yMax = domain && domain[1] > yMin ? domain[1] : Math.max(niceCeil(maxData), yMin + 1);
  const yAt = (v: number) => pad.top + innerH - ((Math.max(yMin, Math.min(yMax, v)) - yMin) / (yMax - yMin)) * innerH;
  const band = n > 0 ? innerW / n : innerW;
  const center = (i: number) => pad.left + band * (i + 0.5);
  const yTicks = [0, 1, 2, 3, 4].map((k) => yMin + ((yMax - yMin) * k) / 4);
  const formatX = (value: any) => (xTickFormatter ? xTickFormatter(value) : formatDate(String(value)).slice(0, 5));
  const fmtValue = (value: number, name?: string) => (valueFormatter ? valueFormatter(value, name) : String(value));

  // Étiquettes de l'axe horizontal : une par catégorie, tronquées pour tenir sous leur groupe ;
  // si les groupes sont trop étroits, on n'affiche qu'une étiquette sur k sans chevauchement.
  const labels: { x: number; y: number; text: string }[] = [];
  if (n > 0) {
    const charW = 5.9;
    const maxChars = Math.floor((band - 6) / charW);
    if (maxChars >= 4) {
      for (let i = 0; i < n; i += 1) {
        const raw = formatX(data[i][xKey]);
        const text = raw.length > maxChars ? `${raw.slice(0, maxChars - 1).trimEnd()}…` : raw;
        const half = (text.length * charW) / 2;
        labels.push({ x: Math.min(w - 2 - half, Math.max(2 + half, center(i))), y: h - 6, text });
      }
    } else {
      let lastRight = -Infinity;
      const step = Math.max(1, Math.ceil((4 * charW + 10) / Math.max(1, band)));
      for (let i = 0; i < n; i += step) {
        const text = formatX(data[i][xKey]);
        const half = (text.length * charW) / 2;
        const x = Math.min(w - 2 - half, Math.max(2 + half, center(i)));
        if (x - half < lastRight + 6) continue;
        labels.push({ x, y: h - 6, text });
        lastRight = x + half;
      }
    }
  }

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    if (n === 0) return;
    const rect = e.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!rect) return;
    const index = Math.floor((e.clientX - rect.left - pad.left) / band);
    setHover(Math.max(0, Math.min(n - 1, index)));
  };
  const hoveredRow = hover !== null && hover >= 0 && hover < n ? data[hover] : null;
  const gap = 3;
  const groupCount = Math.max(1, series.length);
  const barWidth = Math.max(1, Math.min(38, stacked ? band * 0.76 : (band * 0.76 - gap * (groupCount - 1)) / groupCount));
  const summary =
    n === 0
      ? 'Histogramme : aucune donnée.'
      : `Histogramme sur ${n} catégories. Séries : ${series.map((s) => s.label).join(', ')}. Flèches gauche et droite pour parcourir les valeurs.`;
  const detail = data
    .map((row) => `${formatX(row[xKey])} : ${series.map((s) => `${s.label} ${fmtValue(valueOf(row, s.key), s.label)}`).join(', ')}`)
    .join(' ; ');
  const liveText = hoveredRow ? `${formatX(hoveredRow[xKey])} : ${series.map((s) => `${s.label} ${fmtValue(valueOf(hoveredRow, s.key), s.label)}`).join(', ')}` : '';

  return (
    <div ref={ref} className="chart-box" style={{ height }}>
      {w > 0 && (
        <>
          <svg
            className="chart-svg"
            width={w}
            height={h}
            viewBox={`0 0 ${w} ${h}`}
            role="img"
            tabIndex={0}
            aria-label={summary}
            aria-describedby={detailId}
            onKeyDown={(e) => chartKeyDown(e, n, setHover)}
            onBlur={() => setHover(null)}
          >
            {yTicks.map((tick, idx) => (
              <g key={idx}>
                <line x1={pad.left} x2={w - pad.right} y1={yAt(tick)} y2={yAt(tick)} stroke="var(--chart-grid)" strokeDasharray="3 6" />
                <text x={pad.left - 7} y={yAt(tick)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--text-muted)">
                  {valueFormatter ? valueFormatter(tick) : String(Math.round(tick * 100) / 100)}
                </text>
              </g>
            ))}
            {labels.map((lab, idx) => (
              <text key={idx} x={lab.x} y={lab.y} textAnchor="middle" fontSize={11} fill="var(--text-muted)">
                {lab.text}
              </text>
            ))}
            {hover !== null && hover >= 0 && hover < n && (
              <rect x={center(hover) - band / 2} y={pad.top} width={band} height={innerH} fill="var(--hover-bg)" />
            )}
            {data.map((row, i) => {
              if (stacked) {
                let acc = yMin;
                return (
                  <g key={i}>
                    {series.map((s) => {
                      const value = Math.max(0, valueOf(row, s.key));
                      if (value <= 0) return null;
                      const y0 = yAt(acc);
                      acc += value;
                      const y1 = yAt(acc);
                      return <rect key={s.key} x={center(i) - barWidth / 2} y={y1} width={barWidth} height={Math.max(0, y0 - y1)} fill={s.color} />;
                    })}
                  </g>
                );
              }
              const groupWidth = barWidth * series.length + gap * (series.length - 1);
              const x0 = center(i) - groupWidth / 2;
              return (
                <g key={i}>
                  {series.map((s, j) => {
                    const value = Math.max(0, valueOf(row, s.key));
                    if (value <= 0) return null;
                    const y = yAt(value);
                    return <path key={s.key} d={topRoundedBar(x0 + j * (barWidth + gap), y, barWidth, baseline - y, 6)} fill={s.color} />;
                  })}
                </g>
              );
            })}
            <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
          <p id={detailId} className="sr-only">
            {detail || 'Aucune donnée.'}
          </p>
          <div className="sr-only" role="status" aria-live="polite">
            {liveText}
          </div>
          {hoveredRow && hover !== null && (
            <div className="chart-tooltip chart-tooltip-floating" aria-hidden="true" style={floatingTooltipStyle(center(hover) + 14, w)}>
              <ChartTooltip
                active
                label={formatX(hoveredRow[xKey])}
                valueFormatter={(v, name) => fmtValue(v, name)}
                payload={series.map((s) => ({ name: s.label, value: valueOf(hoveredRow, s.key), color: s.color }))}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function polarPoint(cx: number, cy: number, radius: number, angle: number): [number, number] {
  return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
}

function donutSlicePath(cx: number, cy: number, outerR: number, innerR: number, start: number, end: number): string {
  const sweep = end - start;
  if (sweep <= 0) return '';
  const full = sweep >= Math.PI * 2 - 1e-4;
  const [ox0, oy0] = polarPoint(cx, cy, outerR, start);
  const [ox1, oy1] = polarPoint(cx, cy, outerR, end);
  const [ix1, iy1] = polarPoint(cx, cy, innerR, end);
  const [ix0, iy0] = polarPoint(cx, cy, innerR, start);
  const large = sweep > Math.PI ? 1 : 0;
  if (full) {
    const [omx, omy] = polarPoint(cx, cy, outerR, start + Math.PI);
    const [imx, imy] = polarPoint(cx, cy, innerR, start + Math.PI);
    return `M${ox0.toFixed(2)},${oy0.toFixed(2)} A${outerR.toFixed(2)},${outerR.toFixed(2)} 0 1 1 ${omx.toFixed(2)},${omy.toFixed(2)} A${outerR.toFixed(2)},${outerR.toFixed(2)} 0 1 1 ${ox0.toFixed(2)},${oy0.toFixed(2)} Z M${ix0.toFixed(2)},${iy0.toFixed(2)} A${innerR.toFixed(2)},${innerR.toFixed(2)} 0 1 0 ${imx.toFixed(2)},${imy.toFixed(2)} A${innerR.toFixed(2)},${innerR.toFixed(2)} 0 1 0 ${ix0.toFixed(2)},${iy0.toFixed(2)} Z`;
  }
  return `M${ox0.toFixed(2)},${oy0.toFixed(2)} A${outerR.toFixed(2)},${outerR.toFixed(2)} 0 ${large} 1 ${ox1.toFixed(2)},${oy1.toFixed(2)} L${ix1.toFixed(2)},${iy1.toFixed(2)} A${innerR.toFixed(2)},${innerR.toFixed(2)} 0 ${large} 0 ${ix0.toFixed(2)},${iy0.toFixed(2)} Z`;
}

export function DonutChart({
  data,
  height = 210,
  centerLabel,
  centerSub,
  valueFormatter,
}: {
  data: { name: string; value: number; color?: string }[];
  height?: number;
  centerLabel?: React.ReactNode;
  centerSub?: React.ReactNode;
  valueFormatter?: (value: number) => string;
}) {
  const total = data.reduce((sum, d) => sum + (Number(d.value) || 0), 0);
  const shown = data.filter((d) => d.value > 0);
  const slices = shown.length ? shown : [{ name: 'Aucune donnée', value: 1, color: '#71717a' }];
  const sliceTotal = slices.reduce((sum, d) => sum + (Number(d.value) || 0), 0) || 1;
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const detailId = `chart-donut-${uid}`;
  const size = height;
  const padAngle = shown.length > 1 ? (3 * Math.PI) / 180 : 0;
  const colorOf = (entry: { color?: string }, index: number) => entry.color ?? PALETTE[index % PALETTE.length];
  const fmtValue = (v: number) => (valueFormatter ? valueFormatter(v) : `${v} (${total ? Math.round((v / total) * 100) : 0} %)`);
  let cursor = -Math.PI / 2;
  const paths = slices.map((entry, index) => {
    const sweep = ((Number(entry.value) || 0) / sliceTotal) * Math.PI * 2;
    const start = cursor + padAngle / 2;
    const end = cursor + sweep - padAngle / 2;
    cursor += sweep;
    return { entry, index, d: donutSlicePath(size / 2, size / 2, size * 0.44, size * 0.315, start, Math.max(start, end)) };
  });
  const hovered = hover !== null && hover >= 0 && hover < slices.length ? slices[hover] : null;
  const summary = shown.length ? `Répartition : ${shown.map((d) => `${d.name} ${fmtValue(d.value)}`).join(', ')}. Flèches gauche et droite pour parcourir les parts.` : 'Répartition : aucune donnée.';
  const detail = shown.length ? shown.map((d) => `${d.name} : ${fmtValue(d.value)}`).join(' ; ') : 'Aucune donnée sur la période.';
  const liveText = hovered && shown.length ? `${hovered.name} : ${fmtValue(hovered.value)}` : '';
  return (
    <div className="donut-wrap">
      <div className="donut-chart" style={{ height, width: height }} onPointerLeave={() => setHover(null)}>
        <svg
          className="chart-svg"
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          tabIndex={0}
          aria-label={summary}
          aria-describedby={detailId}
          onKeyDown={(e) => chartKeyDown(e, shown.length, setHover)}
          onBlur={() => setHover(null)}
        >
          {paths.map(({ entry, index, d }) => (
            <path key={entry.name} d={d} fill={colorOf(entry, index)} onPointerEnter={() => setHover(index)} />
          ))}
        </svg>
        <p id={detailId} className="sr-only">
          {detail}
        </p>
        <div className="sr-only" role="status" aria-live="polite">
          {liveText}
        </div>
        {(centerLabel !== undefined || centerSub !== undefined) && (
          <div className="donut-center" aria-hidden="true">
            <div className="donut-center-label">{centerLabel}</div>
            {centerSub && <div className="donut-center-sub">{centerSub}</div>}
          </div>
        )}
        {hovered && (
          <div className="chart-tooltip chart-tooltip-donut" aria-hidden="true">
            <ChartTooltip active payload={[{ name: hovered.name, value: hovered.value, color: colorOf(hovered, hover ?? 0) }]} valueFormatter={(v) => fmtValue(v)} />
          </div>
        )}
      </div>
      <div className="donut-legend">
        {shown.map((entry, idx) => (
          <div key={entry.name} className="donut-legend-row">
            <span className="legend-dot" style={{ backgroundColor: entry.color ?? PALETTE[idx % PALETTE.length] }} />
            <span className="donut-legend-name">{entry.name}</span>
            <span className="donut-legend-value">{valueFormatter ? valueFormatter(entry.value) : entry.value}</span>
          </div>
        ))}
        {shown.length === 0 && <span className="muted">Aucune donnée sur la période.</span>}
      </div>
    </div>
  );
}

export function Sparkline({ values, color = 'var(--accent)', height = 36 }: { values: number[]; color?: string; height?: number }) {
  if (values.length < 2) return <div style={{ height }} />;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const width = 120;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * width},${height - 3 - ((v - min) / span) * (height - 6)}`);
  return (
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="sparkline" aria-hidden="true">
      <polyline points={points.join(' ')} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
