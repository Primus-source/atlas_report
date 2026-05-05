import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { TimelineEvent } from "#/types/type";
import { PHASE_COLORS, PHASE_LABELS } from "#/utils/utils";

interface TimelineChartProps {
  events: TimelineEvent[];
  filter: string;
}

interface ChartPoint {
  x: number;
  y: number;
  z: number;
  event: TimelineEvent;
  color: string;
  phase: string;
}

export function TimelineChart({ events, filter }: TimelineChartProps) {
  const [zoom, setZoom] = useState(1);
  const [scrollOffset, setScrollOffset] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  // Holds latest derived values so the stable native wheel handler can read them without stale closure
  const liveRef = useRef({
    currentXMin: 0,
    viewWidth: 0,
    maxOffset: 0,
    totalRange: 0,
    xMin: 0,
    zoom: 1,
  });

  const { xMin, xMax, phaseGroups } = useMemo(() => {
    if (!events.length) return { xMin: 0, xMax: 0, phaseGroups: {} };

    const timestamps = events
      .filter((e) => !e.is_gap)
      .map((e) => new Date(e.timestamp).getTime());
    const min = Math.min(...timestamps);
    const max = Math.max(...timestamps);

    const groups: Record<string, ChartPoint[]> = {};
    events.forEach((e) => {
      const phase = e.event_type || "unknown";
      const color = PHASE_COLORS[phase] ?? "#4d94e8";
      const sev = e.details?.severity ?? 2;
      const x = new Date(e.timestamp).getTime();
      const y = e.is_gap ? 3 : Math.max(1, Math.min(5, sev));
      const z = e.is_gap ? 60 : Math.max(80, sev * 40);

      if (!groups[phase]) groups[phase] = [];
      groups[phase].push({ x, y, z, event: e, color, phase });
    });

    return { xMin: min, xMax: max, phaseGroups: groups };
  }, [events]);

  const totalRange = xMax - xMin;
  // viewWidth in ms: how much time fits in the viewport
  const viewWidth = totalRange / zoom;
  // Maximum allowed scroll offset so we never scroll past xMax
  const maxOffset = Math.max(0, totalRange - viewWidth);

  // Clamp scrollOffset to valid range
  const clampedOffset = Math.max(0, Math.min(scrollOffset, maxOffset));
  const currentXMin = xMin + clampedOffset;
  const currentXMax = currentXMin + viewWidth;

  // Filter points to only those within (or near) the current view — fixes tooltip ghost hits
  const filteredGroups = useMemo(() => {
    const base =
      filter === "all"
        ? phaseGroups
        : Object.fromEntries(
            Object.entries(phaseGroups).filter(([k]) => k === filter),
          );

    // Clip points outside current domain so Recharts doesn't register invisible hover targets
    const padding = viewWidth * 0.05;
    return Object.fromEntries(
      Object.entries(base).map(([phase, pts]) => [
        phase,
        pts.filter(
          (p) => p.x >= currentXMin - padding && p.x <= currentXMax + padding,
        ),
      ]),
    );
  }, [phaseGroups, filter, currentXMin, currentXMax, viewWidth]);

  // Keep liveRef current every render so the native wheel handler always reads fresh values
  liveRef.current = {
    currentXMin,
    viewWidth,
    maxOffset,
    totalRange,
    xMin,
    zoom,
  };

  // ── Zoom: stable — reads from liveRef, not closure ────────────────────────
  const applyZoom = useCallback((factor: number, focalMs?: number) => {
    const { currentXMin, viewWidth, totalRange, xMin } = liveRef.current;
    setZoom((prevZoom) => {
      const nextZoom = Math.max(1, Math.min(50, prevZoom * factor));
      if (nextZoom === prevZoom) return prevZoom;
      const pivot = focalMs ?? currentXMin + viewWidth / 2;
      const nextViewWidth = totalRange / nextZoom;
      const nextOffset = Math.max(
        0,
        Math.min(pivot - xMin - nextViewWidth / 2, totalRange - nextViewWidth),
      );
      setScrollOffset(nextOffset);
      return nextZoom;
    });
  }, []); // no deps needed — reads liveRef

  const handleZoomIn = () => applyZoom(1.5);
  const handleZoomOut = () => applyZoom(1 / 1.5);
  const handleReset = () => {
    setZoom(1);
    setScrollOffset(0);
  };

  // ── Scroll: move by a fixed % of the current view width ───────────────────
  const handleScroll = (dir: number) => {
    const { viewWidth, maxOffset } = liveRef.current;
    const step = viewWidth * 0.2;
    setScrollOffset((prev) =>
      Math.max(0, Math.min(prev + dir * step, maxOffset)),
    );
  };

  // ── Native wheel listener (non-passive) so preventDefault actually works ──
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      const { currentXMin, viewWidth, maxOffset, zoom } = liveRef.current;
      const isVertical = Math.abs(e.deltaY) >= Math.abs(e.deltaX);

      if (isVertical) {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        const rect = el.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width;
        const focalMs = currentXMin + relX * viewWidth;
        applyZoom(factor, focalMs);
      } else if (zoom > 1) {
        e.preventDefault();
        const pixelsPerMs = el.clientWidth / viewWidth;
        const deltaMs = e.deltaX / pixelsPerMs;
        setScrollOffset((prev) =>
          Math.max(0, Math.min(prev + deltaMs, maxOffset)),
        );
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyZoom]); // applyZoom is stable (no deps), so this runs once

  if (!events.length) return null;

  const formatTick = (v: number) => {
    const d = new Date(v);
    if (viewWidth < 3_600_000)
      return d.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    if (viewWidth < 86_400_000)
      return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  };

  return (
    <div ref={containerRef} className="relative group touch-none">
      {/* Controls Overlay */}
      <div className="absolute top-2 right-4 z-10 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
        <div className="flex bg-slate-900/90 backdrop-blur border border-slate-700/50 rounded-lg p-0.5 shadow-2xl">
          <button
            onClick={() => handleScroll(-1)}
            className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
            title="Scroll Left"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            onClick={() => handleScroll(1)}
            className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
            title="Scroll Right"
          >
            <ChevronRight size={14} />
          </button>
        </div>
        <div className="flex bg-slate-900/90 backdrop-blur border border-slate-700/50 rounded-lg p-0.5 shadow-2xl">
          <button
            onClick={handleZoomIn}
            className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
            title="Zoom In"
          >
            <ZoomIn size={14} />
          </button>
          <button
            onClick={handleZoomOut}
            className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
            title="Zoom Out"
          >
            <ZoomOut size={14} />
          </button>
          <div className="w-px bg-slate-700/50 mx-0.5 self-stretch" />
          <button
            onClick={handleReset}
            className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
            title="Reset Zoom"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={180}>
        <ScatterChart margin={{ top: 20, right: 30, bottom: 10, left: 30 }}>
          <XAxis
            type="number"
            dataKey="x"
            domain={[currentXMin, currentXMax]}
            tickFormatter={formatTick}
            tick={{
              fontSize: 9,
              fill: "#94a3b8",
              fontFamily: "Inter, sans-serif",
            }}
            axisLine={{ stroke: "#334155", strokeWidth: 1 }}
            tickLine={false}
            scale="time"
            allowDataOverflow // clip dots that fall outside domain visually
            padding={{ left: 10, right: 10 }}
          />
          <YAxis
            type="number"
            dataKey="y"
            domain={[0, 6]}
            allowDataOverflow
            hide
          />
          <ZAxis type="number" dataKey="z" range={[40, 200]} />
          <ReferenceLine
            y={3}
            stroke="#334155"
            strokeDasharray="4 4"
            strokeWidth={0.5}
          />
          <Tooltip
            cursor={false}
            wrapperStyle={{ transition: "none" }}
            content={({ payload }) => {
              if (!payload?.length) return null;
              const d = payload[0]?.payload as ChartPoint;
              if (!d) return null;
              const e = d.event;
              return (
                <div className="bg-slate-900/92 border border-slate-700 rounded-lg p-2 text-[10px] text-slate-50 backdrop-blur-md shadow-2xl max-w-[240px]">
                  <div className="font-bold mb-1" style={{ color: d.color }}>
                    {e.is_gap
                      ? "Gap"
                      : (PHASE_LABELS[e.event_type] ?? e.event_type)}
                  </div>
                  <div className="text-slate-300 mb-0.5">{e.source_host}</div>
                  <div className="text-slate-400 font-mono">
                    {new Date(e.timestamp).toLocaleString()}
                  </div>
                  {e.details?.message && (
                    <div className="mt-1.5 text-slate-300 line-clamp-3">
                      {e.details.message}
                    </div>
                  )}
                </div>
              );
            }}
          />
          {Object.entries(filteredGroups).map(([phase, pts]) => (
            <Scatter
              key={phase}
              data={pts}
              fill={PHASE_COLORS[phase] ?? "#4d94e8"}
              fillOpacity={filter === "all" ? 0.82 : 0.9}
              shape={(props: any) => {
                const { cx = 0, cy = 0, r = 5 } = props;
                const isGap = props.payload?.event?.is_gap;
                if (isGap) {
                  return (
                    <rect
                      x={cx - r / 2}
                      y={cy - r / 2}
                      width={r}
                      height={r}
                      fill="#f97316"
                      opacity={0.5}
                      rx={1}
                    />
                  );
                }
                return (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={r}
                    fill={props.payload?.color ?? "#4d94e8"}
                    opacity={0.85}
                    stroke="#0f172a"
                    strokeWidth={1.5}
                  />
                );
              }}
            />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
