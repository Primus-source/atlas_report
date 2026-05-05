import { motion } from "motion/react";
import { MitreChart } from "#/components/charts/MitreChart";
import { Topbar } from "#/components/layout/Topbar";
import { Button } from "#/components/ui/button";
import { Panel } from "#/components/ui/Panel";
import api from "#/utils/api";
import { useAppStore } from "#/store";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Activity,
  FileClock,
  Server,
  AlertTriangle,
  CheckCircle2,
} from "lucide-react";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

const SEVS = ["all", "critical", "high", "medium", "low"] as const;
type SevFilter = (typeof SEVS)[number];

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.07 },
  },
} as const;

const itemVariants = {
  hidden: { opacity: 0, y: 16 },
  show: {
    opacity: 1,
    y: 0,
    transition: { type: "spring", stiffness: 300, damping: 24 },
  },
} as const;

function Dashboard() {
  const alerts = useAppStore((s) => s.alerts);
  const agents = useAppStore((s) => s.agents);
  const tasks = useAppStore((s) => s.tasks);
  const setAlerts = useAppStore((s) => s.setAlerts);
  const setAgents = useAppStore((s) => s.setAgents);
  const setTasks = useAppStore((s) => s.setTasks);
  const clearUnseen = useAppStore((s) => s.clearUnseen);

  const logCount = useAppStore((s) => s.logCount);
  const setLogCount = useAppStore((s) => s.setLogCount);
  const [sevFilter, setSevFilter] = useState<SevFilter>("all");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    clearUnseen();
    try {
      const [fa, cd, t, ag] = await Promise.all([
        api.alerts.list(),
        api.logs.count(),
        api.tasks.list(),
        api.agents.list(),
      ]);
      setAlerts(fa);
      setTasks(t);
      setAgents(ag);
      if (typeof cd?.count === "number") {
        setLogCount(cd.count);
      }
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const online = agents.filter((a) => a.status === "online").length;
  const crit = alerts.filter((a) => a.severity === "critical").length;
  const high = alerts.filter((a) => a.severity === "high").length;

  const filteredAlerts =
    sevFilter === "all"
      ? alerts
      : alerts.filter((a) => a.severity === sevFilter);

  const stats = [
    {
      label: "Agents Online",
      value: online,
      total: agents.length,
      icon: Server,
      color: "text-emerald-500",
      bg: "bg-emerald-500/10",
      border: "border-emerald-500/20",
    },
    {
      label: "Total Alerts",
      value: alerts.length,
      icon: ShieldAlert,
      color: "text-blue-500",
      bg: "bg-blue-500/10",
      border: "border-blue-500/20",
    },
    {
      label: "Critical",
      value: crit,
      icon: AlertTriangle,
      color: "text-rose-500",
      bg: "bg-rose-500/10",
      border: "border-rose-500/20",
    },
    {
      label: "High",
      value: high,
      icon: Activity,
      color: "text-amber-500",
      bg: "bg-amber-500/10",
      border: "border-amber-500/20",
    },
    {
      label: "Logs Ingested",
      value: logCount,
      icon: FileClock,
      color: "text-cyan-500",
      bg: "bg-cyan-500/10",
      border: "border-cyan-500/20",
    },
  ];

  const navigate = useNavigate();

  return (
    <>
      <Topbar
        actions={
          <Button
            onClick={load}
            disabled={loading}
            size="sm"
            className="gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "Syncing…" : "Refresh Stats"}</span>
          </Button>
        }
      />

      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="p-4 md:p-6 space-y-6 mx-auto"
      >
        {/* Stats */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {stats.map((stat) => (
            <motion.div
              key={stat.label}
              variants={itemVariants}
              whileHover={{ y: -2, transition: { duration: 0.2 } }}
              className={`
                relative overflow-hidden rounded-2xl border ${stat.border} ${stat.bg}
                p-5 backdrop-blur-sm
              `}
            >
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">
                    {stat.label}
                  </p>
                  <p
                    className={`text-3xl font-bold tracking-tight mt-2 ${stat.color}`}
                  >
                    {stat.value}
                  </p>
                  {stat.total !== undefined && (
                    <p className="text-xs text-muted-foreground mt-1">
                      of {stat.total} total
                    </p>
                  )}
                </div>
                <div className={`p-2.5 rounded-xl ${stat.bg} ${stat.color}`}>
                  <stat.icon className="w-5 h-5" />
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Alerts + MITRE */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Panel
            title="Live Alert Feed"
            delay={0.1}
            actions={
              <div className="flex gap-1 bg-muted p-1 rounded-xl">
                {SEVS.map((s) => (
                  <button
                    key={s}
                    onClick={() => setSevFilter(s)}
                    className={`
                      px-3 py-1.5 text-xs font-medium rounded-lg transition-all cursor-pointer
                      ${
                        sevFilter === s
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground hover:bg-accent"
                      }
                    `}
                  >
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
            }
            bodyStyle={{ maxHeight: 400 }}
          >
            {filteredAlerts.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <ShieldCheck className="w-8 h-8 mb-3 opacity-40" />
                <p className="text-sm font-medium">No alerts found</p>
                <p className="text-xs mt-1">All systems operational</p>
              </div>
            ) : (
              <div className="space-y-1">
                {filteredAlerts.slice(0, 50).map((a, i) => (
                  <motion.div
                    key={a.id}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.03 }}
                  >
                    <AlertRow alert={a} />
                  </motion.div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="MITRE ATT&CK Coverage" delay={0.15}>
            <div className="h-[340px]">
              <MitreChart alerts={alerts} />
            </div>
          </Panel>
        </div>

        {/* Fleet + Tasks */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Panel
            title="Agent Fleet"
            delay={0.2}
            actions={
              <Button
                onClick={() => navigate({ to: "/agents" })}
                size="sm"
                variant="outline"
                className="text-xs cursor-pointer"
              >
                Manage Fleet
              </Button>
            }
            bodyStyle={{ maxHeight: 360 }}
          >
            {agents.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <Server className="w-8 h-8 mb-3 opacity-40" />
                <p className="text-sm font-medium">No agents registered</p>
                <p className="text-xs mt-1">Deploy ATLAS agents to endpoints</p>
              </div>
            ) : (
              <div className="space-y-2">
                {agents.slice(0, 8).map((a, i) => (
                  <motion.div
                    key={a.agent_id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="flex items-center gap-4 p-3 rounded-xl border border-border/50 hover:bg-accent/50 transition-colors group"
                  >
                    <div
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        a.status === "online"
                          ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]"
                          : "bg-rose-500"
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-foreground truncate">
                          {a.hostname}
                        </span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                          {a.status}
                        </span>
                        {a.is_admin && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/20">
                            ADMIN
                          </span>
                        )}
                      </div>
                      <div className="flex gap-4 text-xs text-muted-foreground mt-1">
                        <span className="font-mono">{a.ip_address}</span>
                        <span>{a.username}</span>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="Recent Tasks"
            delay={0.25}
            actions={
              <Button
                onClick={() => navigate({ to: "/tasks" })}
                size="sm"
                variant="outline"
                className="text-xs cursor-pointer"
              >
                Task Console
              </Button>
            }
            bodyStyle={{ maxHeight: 360 }}
          >
            {tasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <Activity className="w-8 h-8 mb-3 opacity-40" />
                <p className="text-sm font-medium">No tasks yet</p>
                <p className="text-xs mt-1">Dispatch tasks from the console</p>
              </div>
            ) : (
              <div className="space-y-2">
                {tasks.slice(0, 8).map((t, i) => (
                  <motion.div
                    key={t.task_id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="flex items-start gap-4 p-3 rounded-xl border border-border/50 hover:bg-accent/50 transition-colors"
                  >
                    <div
                      className={`w-2.5 h-2.5 mt-1.5 rounded-full shrink-0 ${
                        t.status === "done"
                          ? "bg-emerald-500"
                          : t.status === "failed"
                            ? "bg-rose-500"
                            : t.status === "running"
                              ? "bg-blue-500 animate-pulse"
                              : "bg-amber-500"
                      }`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-muted text-muted-foreground uppercase tracking-wider">
                          {t.task_type}
                        </span>
                        <span className="text-sm font-mono text-foreground truncate">
                          {t.command.slice(0, 60)}
                        </span>
                      </div>
                      <div className="flex gap-3 text-xs text-muted-foreground mt-1.5">
                        <span className="font-mono">
                          {t.agent_id.slice(0, 8)}…
                        </span>
                        <span>
                          {new Date(t.created_at).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </motion.div>
    </>
  );
}

function AlertRow({
  alert: a,
}: {
  alert: ReturnType<typeof useAppStore.getState>["alerts"][0];
}) {
  const resolveAlertLocal = useAppStore((s) => s.resolveAlertLocal);
  const addToast = useAppStore((s) => s.addToast);

  const severityConfig = {
    critical: {
      color: "text-rose-500",
      bg: "bg-rose-500/10",
      border: "border-rose-500/20",
      dot: "bg-rose-500",
    },
    high: {
      color: "text-amber-500",
      bg: "bg-amber-500/10",
      border: "border-amber-500/20",
      dot: "bg-amber-500",
    },
    medium: {
      color: "text-yellow-500",
      bg: "bg-yellow-500/10",
      border: "border-yellow-500/20",
      dot: "bg-yellow-500",
    },
    low: {
      color: "text-blue-500",
      bg: "bg-blue-500/10",
      border: "border-blue-500/20",
      dot: "bg-blue-500",
    },
  };

  const cfg =
    severityConfig[a.severity as keyof typeof severityConfig] ||
    severityConfig.low;

  const resolve = async () => {
    try {
      await api.alerts.resolve(a.id);
      resolveAlertLocal(a.id);
    } catch {
      addToast("Error", "Could not resolve alert", "high");
    }
  };

  return (
    <div className="flex gap-4 py-3 border-b border-border/50 last:border-0 group hover:bg-accent/30 rounded-lg px-2 -mx-2 transition-colors">
      <div className="flex items-center gap-2 shrink-0">
        <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
        <span
          className={`
          text-[10px] font-bold px-2.5 py-1 rounded-lg border uppercase tracking-wider
          ${cfg.bg} ${cfg.color} ${cfg.border}
        `}
        >
          {a.severity}
        </span>
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-foreground truncate">
          {a.rule_name}
        </div>
        <div className="text-xs text-muted-foreground mt-1 line-clamp-2">
          {a.description}
        </div>
        <div className="flex gap-3 text-xs text-muted-foreground/60 mt-1.5">
          <span className="font-mono bg-muted px-1.5 py-0.5 rounded text-[10px]">
            {a.mitre_technique}
          </span>
          <span>{new Date(a.timestamp).toLocaleTimeString()}</span>
        </div>
      </div>
      <button
        onClick={resolve}
        className="opacity-0 group-hover:opacity-100 transition-opacity p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
        title="Resolve"
      >
        <CheckCircle2 className="w-4 h-4" />
      </button>
    </div>
  );
}
