import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartSeries } from "@/lib/blocks";
import { useTheme } from "@/lib/theme";

type Row = { name: string } & Record<string, number | string>;

export function Chart({ props }: { props: Record<string, unknown> }) {
  const { tokens } = useTheme();
  const type = props.type === "line" || props.type === "area" || props.type === "pie" ? props.type : "bar";
  const x: string[] = Array.isArray(props.x) ? (props.x as unknown[]).map(String) : [];
  const series: ChartSeries[] = Array.isArray(props.series)
    ? (props.series as unknown[])
        .filter((s): s is ChartSeries => !!s && typeof s === "object" && Array.isArray((s as ChartSeries).data))
        .map((s, i) => ({ name: String(s.name ?? `Series ${i + 1}`), data: s.data.map((d) => Number(d) || 0) }))
    : [];
  const title = typeof props.title === "string" ? props.title : undefined;

  if (series.length === 0 || x.length === 0) {
    return (
      <div className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">Chart has no data</div>
    );
  }

  const rows: Row[] = x.map((label, i) => {
    const r: Row = { name: label };
    for (const s of series) r[s.name] = s.data[i] ?? 0;
    return r;
  });

  const colors = tokens.chart;
  const axis = { fontSize: 12, fill: tokens.mutedForeground };
  const tooltipStyle = {
    contentStyle: {
      background: tokens.popover,
      border: `1px solid ${tokens.border}`,
      borderRadius: 8,
      color: tokens.popoverForeground,
      fontSize: 12,
      boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
    },
    labelStyle: { color: tokens.popoverForeground, fontWeight: 600 },
    itemStyle: { color: tokens.popoverForeground },
    cursor: { fill: tokens.muted, opacity: 0.5 },
  };
  const legend =
    series.length > 1 ? (
      <Legend wrapperStyle={{ fontSize: 12, color: tokens.mutedForeground }} iconType="circle" iconSize={8} />
    ) : null;

  let chart: React.ReactElement;
  if (type === "pie") {
    const s = series[0];
    const data = x.map((label, i) => ({ name: label, value: s.data[i] ?? 0 }));
    chart = (
      <PieChart>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius="52%"
          outerRadius="82%"
          paddingAngle={2}
          stroke={tokens.popover}
          strokeWidth={2}
        >
          {data.map((_, i) => (
            <Cell key={i} fill={colors[i % colors.length]} />
          ))}
        </Pie>
        <Tooltip {...tooltipStyle} cursor={false} />
        <Legend wrapperStyle={{ fontSize: 12, color: tokens.mutedForeground }} iconType="circle" iconSize={8} />
      </PieChart>
    );
  } else if (type === "line") {
    chart = (
      <LineChart data={rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid stroke={tokens.border} vertical={false} />
        <XAxis dataKey="name" tick={axis} axisLine={{ stroke: tokens.border }} tickLine={false} />
        <YAxis tick={axis} axisLine={false} tickLine={false} width={48} />
        <Tooltip {...tooltipStyle} cursor={{ stroke: tokens.border }} />
        {legend}
        {series.map((s, i) => (
          <Line
            key={s.name}
            type="monotone"
            dataKey={s.name}
            stroke={colors[i % colors.length]}
            strokeWidth={2}
            dot={{ r: 3, strokeWidth: 0, fill: colors[i % colors.length] }}
            activeDot={{ r: 5 }}
          />
        ))}
      </LineChart>
    );
  } else if (type === "area") {
    chart = (
      <AreaChart data={rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid stroke={tokens.border} vertical={false} />
        <XAxis dataKey="name" tick={axis} axisLine={{ stroke: tokens.border }} tickLine={false} />
        <YAxis tick={axis} axisLine={false} tickLine={false} width={48} />
        <Tooltip {...tooltipStyle} cursor={{ stroke: tokens.border }} />
        {legend}
        {series.map((s, i) => (
          <Area
            key={s.name}
            type="monotone"
            dataKey={s.name}
            stroke={colors[i % colors.length]}
            fill={colors[i % colors.length]}
            fillOpacity={0.18}
            strokeWidth={2}
          />
        ))}
      </AreaChart>
    );
  } else {
    chart = (
      <BarChart data={rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid stroke={tokens.border} vertical={false} />
        <XAxis dataKey="name" tick={axis} axisLine={{ stroke: tokens.border }} tickLine={false} />
        <YAxis tick={axis} axisLine={false} tickLine={false} width={48} />
        <Tooltip {...tooltipStyle} />
        {legend}
        {series.map((s, i) => (
          <Bar key={s.name} dataKey={s.name} fill={colors[i % colors.length]} radius={[4, 4, 0, 0]} maxBarSize={48} />
        ))}
      </BarChart>
    );
  }

  return (
    <figure className="rounded-xl border bg-card px-3 pb-2 pt-3">
      {title && <figcaption className="mb-2 px-1 text-[0.95rem] font-semibold">{title}</figcaption>}
      <div className="h-64 w-full text-xs">
        <ResponsiveContainer width="100%" height="100%">
          {chart}
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
