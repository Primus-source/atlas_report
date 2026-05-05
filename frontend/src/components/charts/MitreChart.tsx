import { useState, useCallback } from "react";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Sector,
} from "recharts";
import type { Alert } from "#/types/type";

interface MitreChartProps {
  alerts: Alert[];
}

const PALETTE = [
  "#3b82f6",
  "#06b6d4",
  "#8b5cf6",
  "#f59e0b",
  "#ef4444",
  "#10b981",
  "#ec4899",
  "#f97316",
];

/* ── Active (expanded) sector with inner stats ── */
const renderActiveShape = (props: any) => {
  const {
    cx, cy,
    innerRadius, outerRadius,
    startAngle, endAngle,
    fill, payload, percent, value,
  } = props;

  return (
    <g>
      {/* Technique name above center */}
      <text
        x={cx}
        y={cy - 18}
        textAnchor="middle"
        fill="var(--foreground)"
        fontSize={12}
        fontWeight={700}
      >
        {payload.name.length > 18
          ? payload.name.slice(0, 18) + "…"
          : payload.name}
      </text>

      {/* Alert count */}
      <text
        x={cx}
        y={cy + 6}
        textAnchor="middle"
        fill={fill}
        fontSize={24}
        fontWeight={800}
      >
        {value}
      </text>

      {/* "alerts" label */}
      <text
        x={cx}
        y={cy + 22}
        textAnchor="middle"
        fill="var(--muted-foreground)"
        fontSize={10}
      >
        {value === 1 ? "alert" : "alerts"}
      </text>

      {/* Percentage */}
      <text
        x={cx}
        y={cy + 38}
        textAnchor="middle"
        fill="var(--muted-foreground)"
        fontSize={10}
        fontWeight={500}
      >
        {(percent * 100).toFixed(1)}%
      </text>

      {/* Outer glow ring */}
      <Sector
        cx={cx}
        cy={cy}
        innerRadius={outerRadius + 8}
        outerRadius={outerRadius + 12}
        startAngle={startAngle}
        endAngle={endAngle}
        fill={fill}
        opacity={0.25}
      />

      {/* Expanded main sector */}
      <Sector
        cx={cx}
        cy={cy}
        innerRadius={innerRadius}
        outerRadius={outerRadius + 6}
        startAngle={startAngle}
        endAngle={endAngle}
        fill={fill}
      />
    </g>
  );
};

/* ── Idle sector (non-active) ── */
const renderIdleShape = (props: any) => {
  const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill } =
    props;
  return (
    <Sector
      cx={cx}
      cy={cy}
      innerRadius={innerRadius}
      outerRadius={outerRadius}
      startAngle={startAngle}
      endAngle={endAngle}
      fill={fill}
      opacity={0.85}
    />
  );
};

export function MitreChart({ alerts }: MitreChartProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  const counts: Record<string, number> = {};
  alerts.forEach((a) => {
    const t = a.mitre_technique || "Unknown";
    counts[t] = (counts[t] || 0) + 1;
  });

  const data = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, value]) => ({ name, value }));

  const onMouseEnter = useCallback((_: any, index: number) => {
    setActiveIndex(index);
  }, []);

  const renderShape = useCallback(
    (props: any) => {
      const isActive = props.index === activeIndex;
      return isActive ? renderActiveShape(props) : renderIdleShape(props);
    },
    [activeIndex],
  );

  if (!data.length) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
        <p className="text-sm font-medium">No MITRE data</p>
        <p className="text-xs mt-1">Alerts will appear here</p>
      </div>
    );
  }

  return (
    <div style={{ width: "100%", height: "100%", display: "flex", gap: 12 }}>
      {/* ── Donut chart ── */}
      <div style={{ flex: "0 0 55%", minWidth: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <defs>
              {data.map((_, i) => (
                <radialGradient
                  key={i}
                  id={`mitre-grad-${i}`}
                  cx="30%"
                  cy="30%"
                  r="70%"
                >
                  <stop
                    offset="0%"
                    stopColor={PALETTE[i % PALETTE.length]}
                    stopOpacity={1}
                  />
                  <stop
                    offset="100%"
                    stopColor={PALETTE[i % PALETTE.length]}
                    stopOpacity={0.65}
                  />
                </radialGradient>
              ))}
            </defs>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius="45%"
              outerRadius="70%"
              dataKey="value"
              shape={renderShape}
              onMouseEnter={onMouseEnter}
              strokeWidth={0}
            >
              {data.map((_, i) => (
                <Cell
                  key={i}
                  fill={`url(#mitre-grad-${i})`}
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>

      {/* ── Legend ── */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 6,
          minWidth: 0,
          paddingRight: 4,
        }}
      >
        {data.map((d, i) => {
          const isActive = i === activeIndex;
          const pct = (
            (d.value / data.reduce((s, x) => s + x.value, 0)) *
            100
          ).toFixed(0);
          return (
            <div
              key={d.name}
              onMouseEnter={() => setActiveIndex(i)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "4px 6px",
                borderRadius: 8,
                background: isActive
                  ? `${PALETTE[i % PALETTE.length]}18`
                  : "transparent",
                border: `1px solid ${
                  isActive ? `${PALETTE[i % PALETTE.length]}40` : "transparent"
                }`,
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              {/* Color dot */}
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: PALETTE[i % PALETTE.length],
                  flexShrink: 0,
                  boxShadow: isActive
                    ? `0 0 8px ${PALETTE[i % PALETTE.length]}80`
                    : "none",
                  transition: "box-shadow 0.15s ease",
                }}
              />

              {/* Name */}
              <span
                style={{
                  fontSize: 10,
                  color: isActive
                    ? "var(--foreground)"
                    : "var(--muted-foreground)",
                  flex: 1,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontWeight: isActive ? 600 : 400,
                  transition: "color 0.15s ease",
                }}
                title={d.name}
              >
                {d.name.length > 14 ? d.name.slice(0, 14) + "…" : d.name}
              </span>

              {/* Pct pill */}
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  color: PALETTE[i % PALETTE.length],
                  flexShrink: 0,
                }}
              >
                {pct}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}