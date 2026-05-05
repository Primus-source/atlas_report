import { motion } from "motion/react";
import { Topbar } from "#/components/layout/Topbar";
import { Button } from "#/components/ui/button";
import { Panel } from "#/components/ui/Panel";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#/components/ui/popover";
import api from "#/utils/api";
import { useAppStore } from "#/store";
import type { Severity } from "#/types/type";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ChevronDown,
  RefreshCw,
  CheckCircle2,
  ShieldCheck,
} from "lucide-react";

export const Route = createFileRoute("/alerts")({
  component: AlertsPage,
});

const SEVERITIES: Array<{ value: Severity | ""; label: string }> = [
  { value: "", label: "All severities" },
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

const severityConfig: Record<
  string,
  { color: string; bg: string; border: string; dot: string }
> = {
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

const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.04 } },
} as const;

const itemVariants = {
  hidden: { opacity: 0, x: -8 },
  show: { opacity: 1, x: 0 },
} as const;

function AlertsPage() {
  const alerts = useAppStore((s) => s.alerts);
  const setAlerts = useAppStore((s) => s.setAlerts);
  const clearUnseen = useAppStore((s) => s.clearUnseen);
  const resolveAlertLocal = useAppStore((s) => s.resolveAlertLocal);
  const addToast = useAppStore((s) => s.addToast);

  const [sevFilter, setSevFilter] = useState<Severity | "">("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    clearUnseen();
    try {
      const data = await api.alerts.list();
      setAlerts(data);
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = sevFilter
    ? alerts.filter((a) => a.severity === sevFilter)
    : alerts;
  const selectedLabel =
    SEVERITIES.find((s) => s.value === sevFilter)?.label ?? "All severities";

  const resolve = async (id: number) => {
    try {
      await api.alerts.resolve(id);
      resolveAlertLocal(id);
    } catch {
      addToast("Error", "Could not resolve alert", "high");
    }
  };

  return (
    <>
      <Topbar
        actions={
          <>
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex items-center gap-2 text-xs"
                >
                  <span>{selectedLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-44 p-1.5 bg-popover border-border rounded-xl shadow-lg"
              >
                {SEVERITIES.map((s) => (
                  <button
                    key={s.value}
                    onClick={() => {
                      setSevFilter(s.value);
                      setOpen(false);
                    }}
                    className={`
                      w-full text-left px-3 py-2 text-xs rounded-lg transition-colors
                      ${
                        sevFilter === s.value
                          ? "bg-primary/10 text-primary font-semibold"
                          : "text-foreground hover:bg-muted"
                      }
                    `}
                  >
                    {s.label}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <Button
              onClick={load}
              disabled={loading}
              size="sm"
              className="gap-2 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
              />
              <span>Refresh Alerts</span>
            </Button>
          </>
        }
      />
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="p-6 mx-auto"
      >
        <Panel
          title={`${filtered.length} Alert${filtered.length !== 1 ? "s" : ""}`}
          bodyStyle={{ maxHeight: "calc(100dvh - 140px)" }}
        >
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <ShieldCheck className="w-10 h-10 mb-4 opacity-40" />
              <p className="text-lg font-semibold">No alerts</p>
              <p className="text-sm">All clear — no threats detected.</p>
            </div>
          ) : (
            <motion.div
              variants={containerVariants}
              initial="hidden"
              animate="show"
              className="divide-y divide-border/50"
            >
              {filtered.map((a) => {
                const cfg = severityConfig[a.severity] || severityConfig.low;
                return (
                  <motion.div
                    key={a.id}
                    variants={itemVariants}
                    className="flex gap-4 py-4 group hover:bg-accent/30 rounded-xl px-3 -mx-3 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
                      <span
                        className={`text-[10px] font-bold px-2.5 py-1 rounded-lg border uppercase tracking-wider ${cfg.bg} ${cfg.color} ${cfg.border}`}
                      >
                        {a.severity}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-foreground">
                        {a.rule_name}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                        {a.description}
                      </div>
                      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground/60 mt-2">
                        <span className="font-mono bg-muted px-1.5 py-0.5 rounded text-[10px]">
                          {a.mitre_technique}
                        </span>
                        <span>{new Date(a.timestamp).toLocaleString()}</span>
                      </div>
                    </div>
                    <button
                      onClick={() => resolve(a.id)}
                      className="opacity-0 group-hover:opacity-100 transition-opacity p-2 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground self-start"
                      title="Resolve"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </Panel>
      </motion.div>
    </>
  );
}
