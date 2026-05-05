import { motion } from "motion/react";
import { Topbar } from "#/components/layout/Topbar";
import { Button } from "#/components/ui/button";
import { Panel } from "#/components/ui/Panel";
import api from "#/utils/api";
import { timeDiff } from "#/utils/utils";
import { useAppStore } from "#/store";
import type { Agent, LogEvent } from "#/types/type";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  MapPin,
  User,
  Cpu,
  Clock,
  ChevronLeft,
  RefreshCw,
  Server,
  Shield,
  Terminal,
} from "lucide-react";

export const Route = createFileRoute("/agents")({
  component: AgentsPage,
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

function AgentsPage() {
  const agents = useAppStore((s) => s.agents);
  const setAgents = useAppStore((s) => s.setAgents);
  const selectedAgent = useAppStore((s) => s.selectedAgent);
  const setSelectedAgent = useAppStore((s) => s.setSelectedAgent);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.agents.list();
      setAgents(data);
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const agent = agents.find((a) => a.agent_id === selectedAgent);

  return (
    <>
      <Topbar
        actions={
          <>
            {selectedAgent && (
              <Button
                onClick={() => setSelectedAgent(null)}
                size="sm"
                variant="outline"
                className="gap-2"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>All Agents</span>
              </Button>
            )}
            <Button
              onClick={load}
              disabled={loading}
              size="sm"
              className="gap-2 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
              />
              <span>Refresh Agents</span>
            </Button>
          </>
        }
      />
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="show"
        className="p-6 mx-auto"
      >
        {agent ? (
          <AgentDetail agent={agent} />
        ) : (
          <AgentGrid agents={agents} onSelect={setSelectedAgent} />
        )}
      </motion.div>
    </>
  );
}

function AgentGrid({
  agents,
  onSelect,
}: {
  agents: Agent[];
  onSelect: (id: string) => void;
}) {
  if (!agents.length) {
    return (
      <motion.div
        variants={itemVariants}
        className="flex flex-col items-center justify-center py-20 text-muted-foreground border border-dashed border-border rounded-2xl bg-muted/20"
      >
        <Server className="w-10 h-10 mb-4 opacity-40" />
        <p className="text-lg font-semibold">No agents registered</p>
        <p className="text-sm mt-1 text-center">
          Deploy the ATLAS agent to endpoints to get started.
        </p>
      </motion.div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
      {agents.map((a, i) => (
        <motion.div
          key={a.agent_id}
          variants={itemVariants}
          custom={i}
          whileHover={{ y: -4, transition: { duration: 0.2 } }}
          onClick={() => onSelect(a.agent_id)}
          className="group bg-card border border-border rounded-2xl p-5 cursor-pointer transition-colors hover:border-primary/30 hover:shadow-md hover:shadow-primary/5"
        >
          <div className="flex items-center gap-3 mb-4">
            <div
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                a.status === "online"
                  ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]"
                  : "bg-rose-500"
              }`}
            />
            <div className="font-semibold text-foreground flex-1 truncate">
              {a.hostname}
            </div>
            <span
              className={`text-[10px] font-bold px-2 py-1 rounded-full border ${
                a.is_admin
                  ? "border-amber-500/30 text-amber-500 bg-amber-500/10"
                  : "border-border text-muted-foreground bg-muted"
              }`}
            >
              {a.is_admin ? "ADMIN" : "USER"}
            </span>
          </div>

          <div className="space-y-2.5 text-sm text-muted-foreground">
            <div className="flex items-center gap-2.5">
              <MapPin className="w-4 h-4 text-primary/70" />
              <span>{a.ip_address}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <User className="w-4 h-4 text-primary/70" />
              <span>{a.username}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Cpu className="w-4 h-4 text-primary/70" />
              <span className="truncate">{a.os_info || "Unknown OS"}</span>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-border flex items-center gap-2 text-xs text-muted-foreground">
            <Clock className="w-3.5 h-3.5" />
            <span>Last seen {timeDiff(a.last_seen)}</span>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

function AgentDetail({ agent }: { agent: Agent }) {
  const [logs, setLogs] = useState<LogEvent[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  useEffect(() => {
    setLoadingLogs(true);
    api.logs
      .list({ limit: 50, hostname: agent.hostname })
      .then((data) => setLogs(data.slice(0, 20)))
      .catch(() => {})
      .finally(() => setLoadingLogs(false));
  }, [agent.hostname]);

  const kv = (k: string, v: React.ReactNode) => (
    <div className="flex py-3 border-b border-border/50 last:border-0" key={k}>
      <div className="w-36 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
        {k}
      </div>
      <div className="flex-1 text-sm text-foreground">{v}</div>
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <Panel title={`Agent — ${agent.hostname}`} delay={0}>
        <div className="space-y-6">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2">
              <Shield className="w-3.5 h-3.5" />
              Identity
            </div>
            <div className="bg-muted/30 rounded-xl px-4">
              {kv(
                "Agent ID",
                <span className="font-mono text-xs">{agent.agent_id}</span>,
              )}
              {kv("Hostname", agent.hostname)}
              {kv("Username", agent.username)}
              {kv("IP Address", agent.ip_address)}
              {kv("OS", agent.os_info)}
            </div>
          </div>
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2">
              <ActivityIcon className="w-3.5 h-3.5" />
              Status
            </div>
            <div className="bg-muted/30 rounded-xl px-4">
              {kv(
                "Status",
                <span className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      agent.status === "online"
                        ? "bg-emerald-500"
                        : "bg-rose-500"
                    }`}
                  />
                  {agent.status}
                </span>,
              )}
              {kv(
                "Privileges",
                agent.is_admin ? (
                  <span className="text-amber-500 font-bold">ADMIN</span>
                ) : (
                  "USER"
                ),
              )}
              {kv("First Seen", new Date(agent.first_seen).toLocaleString())}
              {kv("Last Seen", new Date(agent.last_seen).toLocaleString())}
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="Recent Logs" delay={0.1}>
        {loadingLogs ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <RefreshCw className="w-6 h-6 animate-spin mb-3" />
            <p className="text-sm font-medium">Loading logs…</p>
          </div>
        ) : logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
            <Terminal className="w-8 h-8 mb-3 opacity-40" />
            <p className="text-sm font-medium">No recent logs</p>
            <p className="text-xs mt-1">No activity recorded for this host</p>
          </div>
        ) : (
          <div className="overflow-x-auto -mx-5 -mb-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className="text-left py-3 px-5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Time
                  </th>
                  <th className="text-left py-3 px-5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Source
                  </th>
                  <th className="text-left py-3 px-5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Event ID
                  </th>
                  <th className="text-left py-3 px-5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Message
                  </th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l, i) => (
                  <motion.tr
                    key={i}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: i * 0.03 }}
                    className="border-b border-border/50 hover:bg-accent/40 transition-colors"
                  >
                    <td className="py-3 px-5 text-xs text-foreground whitespace-nowrap font-mono">
                      {new Date(l.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-3 px-5">
                      <SourcePill source={l.source} />
                    </td>
                    <td className="py-3 px-5 font-mono text-xs text-foreground">
                      {l.event_id}
                    </td>
                    <td className="py-3 px-5 text-xs text-muted-foreground max-w-md truncate">
                      {l.message.slice(0, 80)}
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function SourcePill({ source }: { source: string }) {
  const styles: Record<string, string> = {
    windows: "bg-cyan-500/10 text-cyan-500 border-cyan-500/20",
    forensic_artifact: "bg-violet-500/10 text-violet-500 border-violet-500/20",
    linux: "bg-amber-500/10 text-amber-500 border-amber-500/20",
  };
  const cls =
    styles[source] ||
    styles[source.startsWith("forensic") ? "forensic_artifact" : ""] ||
    "bg-muted text-muted-foreground border-border";
  return (
    <span
      className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${cls}`}
    >
      {source}
    </span>
  );
}

function ActivityIcon(props: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" />
    </svg>
  );
}
