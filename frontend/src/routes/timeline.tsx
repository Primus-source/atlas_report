import { motion } from "motion/react";
import { TimelineChart } from "#/components/charts/TimelineChart";
import { Topbar } from "#/components/layout/Topbar";
import { Button } from "#/components/ui/button";
import api from "#/utils/api";
import { PHASE_COLORS, PHASE_LABELS } from "#/utils/utils";
import { useAppStore } from "#/store";
import type { TimelineData, TimelineEvent } from "#/types/type";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AlertCircle, Clock, RefreshCw, FileText, Monitor, Globe } from "lucide-react";

export const Route = createFileRoute("/timeline")({
  component: TimelinePage,
});

const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.06 } },
} as const;

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  show: {
    opacity: 1,
    y: 0,
    transition: { type: "spring", stiffness: 300, damping: 24 },
  },
} as const;

function TimelinePage() {
  const addToast = useAppStore((s) => s.addToast);
  const agents = useAppStore((s) => s.agents);
  const setAgents = useAppStore((s) => s.setAgents);
  const selectedAgentId = useAppStore((s) => s.selectedAgent);
  const setSelectedAgentId = useAppStore((s) => s.setSelectedAgent);

  // Derive hostname from agent_id
  const selectedHost = agents.find(a => a.agent_id === selectedAgentId)?.hostname || null;

  const [tlData, setTlData] = useState<TimelineData | null>(null);
  const [tlFilter, setTlFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const [caseId, setCaseId] = useState<string | null>(null);

  const load = async (host?: string | null) => {
    setLoading(true);
    try {
      let cases = await api.cases.list().catch(() => [] as { id: string }[]);
      if (!cases.length) {
        const nc = await api.cases.create({ name: "Default Investigation" });
        cases = [{ id: nc.case_id }];
      }
      const cid = cases[0].id;
      setCaseId(cid);
      await api.cases.reconstruct(cid, host ?? undefined);
      const data = await api.cases.timeline(cid, host ?? undefined);
      setTlData(data);
      setTlFilter("all");
    } catch (e) {
      addToast("Error", String(e), "high");
    }
    setLoading(false);
  };

  // Fetch agents and initial timeline on mount
  useEffect(() => {
    const init = async () => {
      try {
        const fullAgents = await api.agents.list();
        setAgents(fullAgents);
        
        // Use the synchronized selection
        const state = useAppStore.getState();
        const currentId = state.selectedAgent;
        const currentHost = fullAgents.find(a => a.agent_id === currentId)?.hostname;

        if (currentHost) load(currentHost);
        else if (fullAgents.length > 0) load(fullAgents[0].hostname);
        else load(null);
      } catch {
        load(null);
      }
    };
    init();
  }, []);

  const handleHostSelect = (agentId: string | null) => {
    setSelectedAgentId(agentId);
    const host = agents.find(a => a.agent_id === agentId)?.hostname || null;
    load(host);
  };

  const exportReport = async () => {
    if (!caseId) {
      addToast("No data", "Reconstruct timeline first", "medium");
      return;
    }
    setExportLoading(true);
    try {
      const blob = await api.cases.report(caseId, selectedHost ?? undefined);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `atlas_report_${selectedHost || "all"}_${new Date().toISOString().slice(0, 10)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      addToast("Report ready", "PDF downloaded successfully", "info");
    } catch (e) {
      addToast("Export failed", String(e), "high");
    }
    setExportLoading(false);
  };

  const tl = tlData?.timeline ?? [];
  const real = tl.filter((e) => !e.is_gap);
  const gaps = tl.filter((e) => e.is_gap).length;
  const phases = [...new Set(real.map((e) => e.event_type))].filter(
    (p) => p !== "gap",
  );

  const phaseCounts: Record<string, number> = {};
  real.forEach((e) => {
    phaseCounts[e.event_type] = (phaseCounts[e.event_type] ?? 0) + 1;
  });

  const filteredRows =
    tlFilter === "all"
      ? tl
      : tl.filter((e) => e.is_gap || e.event_type === tlFilter);

  const chartTitle = selectedHost
    ? `Host: ${selectedHost} · ${real.length} Events · ${gaps} Gap${gaps !== 1 ? "s" : ""}`
    : `Events · ${real.length} Events · ${gaps} Gap${gaps !== 1 ? "s" : ""}`;

  const tasks = useAppStore((s) => s.tasks);

  return (
    <>
      <Topbar
        actions={
          <>
            <Button
              onClick={() => load(selectedHost)}
              disabled={loading}
              size="sm"
              className="gap-2"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
              />
              <span>{loading ? "Reconstructing…" : "Reconstruct"}</span>
            </Button>
            <Button
              onClick={exportReport}
              size="sm"
              variant="outline"
              className="gap-2"
              disabled={exportLoading || !caseId}
            >
              {exportLoading ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>{exportLoading ? "Generating PDF…" : "Export Report"}</span>
            </Button>
          </>
        }
      />
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="p-6 mx-auto space-y-6"
      >
        {/* ── Host Selector ── */}
        {agents.length > 0 && (
          <motion.div variants={itemVariants} className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mr-1 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              Scope
            </span>
            {/* Per-host pills */}
            {agents.map((a) => {
              const h = a.hostname;
              const isActive = selectedAgentId === a.agent_id;
              const isCollecting = tasks.some(
                (t) =>
                  t.agent_id === a.agent_id &&
                  t.task_type === "collect" &&
                  (t.status === "running" || t.status === "pending"),
              );

              return (
                <button
                  key={a.agent_id}
                  id={`host-filter-${h.replace(/[^a-z0-9]/gi, "-").toLowerCase()}`}
                  onClick={() => handleHostSelect(a.agent_id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                    isActive
                      ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/40 shadow-sm"
                      : "border-border text-muted-foreground hover:text-foreground hover:border-border/80 hover:bg-muted/50"
                  }`}
                >
                  {isCollecting ? (
                    <RefreshCw className="w-3 h-3 animate-spin text-cyan-400" />
                  ) : (
                    <Monitor className="w-3 h-3" />
                  )}
                  {h}
                  {isCollecting && (
                    <span className="ml-1 text-[9px] opacity-70 animate-pulse">
                      Collecting…
                    </span>
                  )}
                </button>
              );
            })}
          </motion.div>
        )}

        {loading && (
          <motion.div
            variants={itemVariants}
            className="flex flex-col items-center justify-center py-16 text-muted-foreground border border-dashed border-border rounded-2xl bg-muted/20"
          >
            <Clock className="w-10 h-10 mb-4 opacity-40 animate-pulse" />
            <p className="text-lg font-semibold">Reconstructing timeline…</p>
            <p className="text-sm mt-1 text-center">
              {selectedHost
                ? `Analyzing events for ${selectedHost}`
                : "Analyzing adversary events across all hosts"}
            </p>
          </motion.div>
        )}

        {!loading && !tl.length && (
          <motion.div
            variants={itemVariants}
            className="flex flex-col items-center justify-center py-16 text-muted-foreground border border-dashed border-border rounded-2xl bg-muted/20"
          >
            <AlertCircle className="w-10 h-10 mb-4 opacity-40" />
            <p className="text-lg font-semibold">
              No adversary-relevant events found
            </p>
            <p className="text-sm mt-1 text-center">
              {selectedHost
                ? `No events detected for host "${selectedHost}". Try running artifact collection.`
                : "Ingest logs or run artifact collection to build the timeline."}
            </p>
          </motion.div>
        )}

        {!loading && tl.length > 0 && (
          <>
            {/* Phase summary cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {phases.map((p) => {
                const color = PHASE_COLORS[p] ?? "#3b82f6";
                const count = phaseCounts[p] ?? 0;
                const isActive = tlFilter === p;
                return (
                  <motion.div
                    key={p}
                    variants={itemVariants}
                    whileHover={{ y: -2 }}
                    onClick={() => setTlFilter(isActive ? "all" : p)}
                    className={`
                      cursor-pointer rounded-2xl border p-4 transition-all
                      ${isActive ? "shadow-sm" : "border-border hover:border-border/80"}
                    `}
                    style={{
                      borderLeftColor: color,
                      borderLeftWidth: "4px",
                      background: isActive ? `${color}10` : "hsl(var(--card))",
                    }}
                  >
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                      {PHASE_LABELS[p] ?? p}
                    </div>
                    <div className="text-2xl font-bold mt-1" style={{ color }}>
                      {count}
                    </div>
                  </motion.div>
                );
              })}
            </div>

            {/* Chart card */}
            <motion.div
              variants={itemVariants}
              className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/30">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {chartTitle}
                </span>
                <div className="flex gap-1">
                  {phases.map((p) => (
                    <button
                      key={p}
                      onClick={() => setTlFilter(tlFilter === p ? "all" : p)}
                      className={`
                        px-3 py-1 text-[11px] font-medium rounded-lg transition-all
                        ${tlFilter === p ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted"}
                      `}
                    >
                      {PHASE_LABELS[p] ?? p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="p-4">
                <TimelineChart events={tl} filter={tlFilter} />
              </div>
            </motion.div>

            {/* Events table */}
            <motion.div
              variants={itemVariants}
              className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm"
            >
              <div className="grid grid-cols-[140px_110px_160px_1fr] gap-3 px-5 py-3 border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <span>Timestamp</span>
                <span>Host</span>
                <span>Phase · Tactic</span>
                <span>Detail</span>
              </div>
              <div className="max-h-[400px] overflow-y-auto">
                {filteredRows.length === 0 ? (
                  <div className="text-center text-muted-foreground py-8 text-sm">
                    No events for this filter
                  </div>
                ) : (
                  filteredRows.map((e, i) => <EventRow key={i} event={e} />)
                )}
              </div>
            </motion.div>
          </>
        )}
      </motion.div>
    </>
  );
}

function EventRow({ event: e }: { event: TimelineEvent }) {
  if (e.is_gap) {
    return (
      <div className="grid grid-cols-[140px_110px_160px_1fr] gap-3 px-5 py-3 border-b border-border/50 text-xs bg-amber-500/5">
        <div className="text-foreground">
          {new Date(e.timestamp).toLocaleString()}
        </div>
        <div className="text-muted-foreground">—</div>
        <div>
          <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-500 border border-amber-500/20">
            GAP
          </span>
        </div>
        <div className="text-amber-500 flex items-center gap-1.5 font-medium">
          <AlertCircle className="w-3.5 h-3.5" />{" "}
          {e.details?.reason ?? "Missing data"}
        </div>
      </div>
    );
  }

  const color = PHASE_COLORS[e.event_type] ?? "#3b82f6";
  const sev = e.details?.severity ?? 2;
  const tactic = e.details?.tactic ?? "";
  const msg = e.details?.message ?? "";
  const eid = e.details?.event_id ?? "";

  const sevDotColors = [
    "bg-blue-500",
    "bg-yellow-500",
    "bg-orange-500",
    "bg-rose-500",
  ];

  return (
    <div className="grid grid-cols-[140px_110px_160px_1fr] gap-3 px-5 py-3 border-b border-border/50 text-xs hover:bg-accent/40 transition-colors">
      <div className="text-foreground">
        {new Date(e.timestamp).toLocaleString()}
      </div>
      <div className="text-muted-foreground font-mono text-[11px]">
        {e.source_host}
      </div>
      <div>
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border"
          style={{
            background: `${color}15`,
            color: color,
            borderColor: `${color}30`,
          }}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${sevDotColors[Math.min(sev, 3)]}`}
          />
          {tactic || PHASE_LABELS[e.event_type] || e.event_type}
        </span>
      </div>
      <div className="text-foreground truncate" title={msg}>
        {eid && (
          <span className="inline-block mr-2 text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
            {eid}
          </span>
        )}
        {msg.slice(0, 140)}
      </div>
    </div>
  );
}
