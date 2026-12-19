import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDate } from '@shared/date';

export const PALETTE = ['#111111', '#3f3f46', '#52525b', '#71717a', '#8a8a92', '#a1a1aa', '#b8b8bd', '#d4d4d8', '#e4e4e7', '#f0f0ef'];

interface TooltipEntry {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string | number;
  payload?: any;
}

function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
  labelFormatter,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  valueFormatter?: (value: number, name?: string) => string;
  labelFormatter?: (label: any) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="chart-tooltip">
      {label !== undefined && <div className="chart-tooltip-label">{labelFormatter ? labelFormatter(label) : String(label)}</div>}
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
  return (
    <div className="chart-box" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="gradActual" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.36} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 6" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(v: string) => formatDate(v).slice(0, 5)}
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            minTickGap={26}
          />
          <YAxis
            domain={[0, 100]}
            tickFormatter={(v: number) => `${v}%`}
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={46}
          />
          <Tooltip
            content={(props: any) => (
              <ChartTooltip {...props} valueFormatter={(v) => fmt(v)} labelFormatter={(l) => formatDate(String(l))} />
            )}
          />
          <Area type="monotone" dataKey="planned" name="Prévu" stroke="#a1a1aa" strokeWidth={2} strokeDasharray="5 5" fill="transparent" dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
          <Area type="monotone" dataKey="actual" name="Réel" stroke="var(--accent)" strokeWidth={2.6} fill="url(#gradActual)" dot={false} activeDot={{ r: 5 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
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
  return (
    <div className="chart-box" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 10, left: -18, bottom: 0 }} barCategoryGap="24%">
          <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 6" vertical={false} />
          <XAxis
            dataKey={xKey}
            tickFormatter={xTickFormatter ?? ((v: any) => formatDate(String(v)).slice(0, 5))}
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            minTickGap={14}
          />
          <YAxis
            domain={domain}
            tickFormatter={(v: number) => (valueFormatter ? valueFormatter(v) : String(v))}
            tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={52}
          />
          <Tooltip
            cursor={{ fill: 'var(--hover-bg)' }}
            content={(props: any) => (
              <ChartTooltip
                {...props}
                valueFormatter={(v, n) => (valueFormatter ? valueFormatter(v, n) : String(v))}
                labelFormatter={(l) => (xTickFormatter ? xTickFormatter(l) : formatDate(String(l)))}
              />
            )}
          />
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} stackId={stacked ? 'a' : undefined} radius={stacked ? [0, 0, 0, 0] : [6, 6, 0, 0]} maxBarSize={38} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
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
  const total = data.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const shown = data.filter((d) => d.value > 0);
  return (
    <div className="donut-wrap">
      <div className="donut-chart" style={{ height, width: height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={shown.length ? shown : [{ name: 'Aucune donnée', value: 1, color: '#71717a' }]} dataKey="value" nameKey="name" innerRadius="63%" outerRadius="88%" paddingAngle={shown.length > 1 ? 3 : 0} stroke="none" isAnimationActive={false}>
              {(shown.length ? shown : [{ name: 'Aucune donnée', value: 1, color: '#71717a' }]).map((entry, index) => (
                <Cell key={entry.name} fill={entry.color ?? PALETTE[index % PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip content={(props: any) => <ChartTooltip {...props} valueFormatter={(v, n) => (valueFormatter ? valueFormatter(v) : `${v} (${total ? Math.round((v / total) * 100) : 0} %)`)} />} />
          </PieChart>
        </ResponsiveContainer>
        {(centerLabel !== undefined || centerSub !== undefined) && (
          <div className="donut-center">
            <div className="donut-center-label">{centerLabel}</div>
            {centerSub && <div className="donut-center-sub">{centerSub}</div>}
          </div>
        )}
      </div>
      <div className="donut-legend">
        {(shown.length ? shown : []).map((entry, idx) => (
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
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="sparkline">
      <polyline points={points.join(' ')} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
