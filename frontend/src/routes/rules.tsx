import { motion } from "motion/react";
import { Topbar } from "#/components/layout/Topbar";
import { Button } from "#/components/ui/button";
import { Panel } from "#/components/ui/Panel";
import api from "#/utils/api";
import { useAppStore } from "#/store";
import type { HealthStatus } from "#/types/type";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  RefreshCw,
  Shield,
  ShieldCheck,
  Database,
  FileCode,
} from "lucide-react";

export const Route = createFileRoute("/rules")({
  component: RulesPage,
});

const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08 } },
};

function RulesPage() {
  const addToast = useAppStore((s) => s.addToast);
  const [health, setHealth] = useState<HealthStatus>({} as HealthStatus);
  const [loading, setLoading] = useState(false);
  const [reloading, setReloading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const h = await api.health.get();
      setHealth(h);
    } catch {}
    setLoading(false);
  };

  const reloadRules = async () => {
    setReloading(true);
    try {
      await api.rules.reload();
      addToast("Rules Reloaded", "Sigma rules hot-reloaded", "info");
      await load();
    } catch {
      addToast("Reload Failed", "Could not reach server", "medium");
    }
    setReloading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const rl = health.sigma_by_level ?? {};
  const total = health.sigma_rules ?? 0;

  const kv = (k: string, v: React.ReactNode) => (
    <div className="flex py-3 border-b border-border/50 last:border-0" key={k}>
      <div className="w-40 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
        {k}
      </div>
      <div className="flex-1 text-sm text-foreground">{v}</div>
    </div>
  );

  return (
    <>
      <Topbar
        actions={
          <Button
            onClick={reloadRules}
            disabled={reloading}
            size="sm"
            className="gap-2"
          >
            <RefreshCw
              className={`w-4 h-4 ${reloading ? "animate-spin" : ""}`}
            />
            <span>{reloading ? "Reloading…" : "Hot-reload Rules"}</span>
          </Button>
        }
      />
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="p-6 mx-auto"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Panel title="Engine Status" delay={0}>
            <div className="space-y-6">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2">
                  <Shield className="w-3.5 h-3.5" />
                  Components
                </div>
                <div className="bg-muted/30 rounded-xl px-4">
                  {kv(
                    "Sigma Engine",
                    <span className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          health.sigma_enabled
                            ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]"
                            : "bg-rose-500"
                        }`}
                      />
                      {health.sigma_enabled ? "Active" : "Disabled"}
                    </span>,
                  )}
                  {kv("Rules Loaded", String(total))}
                  {kv(
                    "IOC Enrichment",
                    <span className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          health.ioc_enabled
                            ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.4)]"
                            : "bg-rose-500"
                        }`}
                      />
                      {health.ioc_enabled ? "Active" : "Disabled"}
                    </span>,
                  )}
                  {kv("IOC Indicators", String(health.ioc_db_size ?? 0))}
                  {kv("Agents Online", String(health.agents_online ?? 0))}
                </div>
              </div>

              {Object.keys(rl).length > 0 && (
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Rules by Severity
                  </div>
                  <div className="space-y-3">
                    {Object.entries(rl).map(([lvl, n]) => {
                      const color =
                        lvl === "critical"
                          ? "#f43f5e"
                          : lvl === "high"
                            ? "#f59e0b"
                            : lvl === "medium"
                              ? "#eab308"
                              : "#3b82f6";
                      const pct = total ? Math.min(100, (n / total) * 100) : 0;

                      const pillClass =
                        lvl === "critical"
                          ? "bg-rose-500/10 text-rose-500 border-rose-500/20"
                          : lvl === "high"
                            ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                            : lvl === "medium"
                              ? "bg-yellow-500/10 text-yellow-500 border-yellow-500/20"
                              : "bg-blue-500/10 text-blue-500 border-blue-500/20";

                      return (
                        <div key={lvl} className="flex items-center gap-4">
                          <span
                            className={`text-[10px] font-bold px-2.5 py-1 rounded-lg border uppercase tracking-wider w-20 text-center ${pillClass}`}
                          >
                            {lvl}
                          </span>
                          <div className="flex-1">
                            <div className="h-2 bg-muted rounded-full overflow-hidden">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${Math.max(4, pct)}%` }}
                                transition={{ duration: 0.8, ease: "easeOut" }}
                                className="h-full rounded-full"
                                style={{ background: color }}
                              />
                            </div>
                          </div>
                          <span className="text-xs font-mono text-muted-foreground w-8 text-right">
                            {n}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {loading && (
                <div className="text-center text-muted-foreground py-4 text-sm">
                  Loading engine status…
                </div>
              )}
            </div>
          </Panel>

          <Panel title="Add Custom Sigma Rule" delay={0.1}>
            <div className="space-y-4">
              <div className="flex items-start gap-3 text-sm text-muted-foreground leading-relaxed">
                <FileCode className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                <p>
                  Drop a{" "}
                  <code className="text-xs px-1.5 py-0.5 rounded bg-muted text-primary border border-border font-mono">
                    .yml
                  </code>{" "}
                  file in{" "}
                  <code className="text-xs px-1.5 py-0.5 rounded bg-muted text-primary border border-border font-mono">
                    backend/rules/
                  </code>{" "}
                  then click Hot-reload — no restart needed.
                </p>
              </div>

              <div className="bg-muted/50 border border-border rounded-xl p-4 overflow-x-auto">
                <pre className="text-[11px] text-foreground font-mono leading-relaxed">
                  {`title: My Custom Detection
status: experimental
level: high
tags:
  - attack.t1059.001
logsource:
  product: windows
detection:
  keywords:
    - 'invoke-mimikatz'
  condition: keywords`}
                </pre>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <Database className="w-4 h-4 text-muted-foreground" />
                <p className="text-xs text-muted-foreground">
                  4000+ community rules:{" "}
                  <a
                    href="https://github.com/SigmaHQ/sigma"
                    className="text-primary hover:text-primary/80 transition-colors font-medium"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    SigmaHQ/sigma
                  </a>
                </p>
              </div>
            </div>
          </Panel>
        </div>
      </motion.div>
    </>
  );
}
