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
import type { LogEvent } from "#/types/type";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAppStore } from "#/store";
import { ChevronDown, RefreshCw, FileText, Globe, Monitor } from "lucide-react";

export const Route = createFileRoute("/logs")({
  component: LogsPage,
});

const SOURCES = [
  { value: "", label: "All sources" },
  { value: "windows", label: "Windows" },
  { value: "forensic_artifact", label: "Forensic" },
  { value: "linux", label: "Linux" },
];

function LogsPage() {
  const agents = useAppStore((s) => s.agents);
  const setAgents = useAppStore((s) => s.setAgents);
  const selectedAgentId = useAppStore((s) => s.selectedAgent);
  const setSelectedAgentId = useAppStore((s) => s.setSelectedAgent);

  // Derive hostname from agent_id
  const selectedHost = agents.find(a => a.agent_id === selectedAgentId)?.hostname || null;

  const [logs, setLogs] = useState<LogEvent[]>([]);
  const [source, setSource] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = async (src?: string, host?: string | null) => {
    setLoading(true);
    try {
      const data = await api.logs.list({
        limit: 300,
        source: src ?? source,
        hostname: host ?? selectedHost ?? undefined,
      });
      setLogs(data);
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    const init = async () => {
      try {
        const fullAgents = await api.agents.list();
        setAgents(fullAgents);

        const state = useAppStore.getState();
        const currentId = state.selectedAgent;
        const currentHost = fullAgents.find(a => a.agent_id === currentId)?.hostname;

        if (currentHost) load(source, currentHost);
        else if (fullAgents.length > 0) load(source, fullAgents[0].hostname);
        else load();
      } catch {
        load();
      }
    };
    init();
  }, []);

  const handleSourceChange = (val: string) => {
    setSource(val);
    setOpen(false);
    load(val, selectedHost);
  };

  const handleHostSelect = (agentId: string) => {
    setSelectedAgentId(agentId);
    const host = agents.find(a => a.agent_id === agentId)?.hostname || null;
    load(source, host);
  };

  const tasks = useAppStore((s) => s.tasks);
  const selectedLabel =
    SOURCES.find((s) => s.value === source)?.label ?? "All sources";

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
                  <ChevronDown className="w-4 h-4 opacity-70" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="w-44 p-1.5 bg-popover border-border rounded-xl shadow-lg"
              >
                {SOURCES.map((s) => (
                  <button
                    key={s.value}
                    onClick={() => handleSourceChange(s.value)}
                    className={`
                      w-full text-left px-3 py-2 text-xs rounded-lg transition-colors
                      ${source === s.value ? "bg-primary/10 text-primary font-semibold" : "text-foreground hover:bg-muted"}
                    `}
                  >
                    {s.label}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <Button
              onClick={() => load()}
              disabled={loading}
              size="sm"
              className="gap-2 cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
              />
              <span>Refresh Logs</span>
            </Button>
          </>
        }
      />
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="p-6 mx-auto space-y-6"
      >
        {/* ── Host Selector ── */}
        {agents.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mr-1 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              Scope
            </span>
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
          </div>
        )}

        <Panel
          title={`${logs.length} Log Events`}
          bodyStyle={{ overflowX: "auto", maxHeight: "calc(100dvh - 140px)" }}
        >
          <div className="overflow-x-auto -mx-5 -mb-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className="text-left py-3 px-5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Timestamp
                  </th>
                  <th className="text-left py-3 px-5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Host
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
                {logs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="text-center text-muted-foreground py-16"
                    >
                      <div className="flex flex-col items-center">
                        <FileText className="w-8 h-8 mb-3 opacity-40" />
                        <p className="text-sm font-medium">
                          {loading ? "Loading…" : "No logs found"}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  logs.map((l, i) => (
                    <motion.tr
                      key={l.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: Math.min(i * 0.01, 0.5) }}
                      className="border-b border-border/50 hover:bg-accent/40 transition-colors"
                    >
                      <td className="py-3 px-5 text-foreground whitespace-nowrap text-xs">
                        {new Date(l.timestamp).toLocaleString()}
                      </td>
                      <td className="py-3 px-5 font-mono text-xs text-foreground">
                        {l.hostname}
                      </td>
                      <td className="py-3 px-5">
                        <SourcePill source={l.source} />
                      </td>
                      <td className="py-3 px-5 font-mono text-xs text-foreground">
                        {l.event_id}
                      </td>
                      <td className="py-3 px-5 text-xs text-muted-foreground max-w-xl truncate">
                        {fmtMsg(l)}
                      </td>
                    </motion.tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      </motion.div>
    </>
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

function fmtMsg(l: LogEvent): string {
  if (l.source !== "forensic_artifact") return l.message.slice(0, 120);
  const r = l.raw_data ?? {};
  const map: Record<string, string> = {
    PROCESS: `Process: ${r["name"] ?? "?"} PID:${r["pid"] ?? "?"} ${String(r["cmdline"] ?? "").slice(0, 60)}`,
    PS_HISTORY: `PowerShell: ${r["command"] ?? l.message}`,
    PREFETCH: `Executed: ${r["file"] ?? l.message}`,
    REG_PERSIST: `Registry: ${r["key"] ?? ""} → ${String(r["value"] ?? "").slice(0, 50)}`,
    NETSTAT: `Network: ${l.message.slice(0, 100)}`,
    SHELL_RESULT: `CMD: ${String(r["command"] ?? "").slice(0, 50)} | ${String(r["output"] ?? "").slice(0, 60)}`,
    DNS_CACHE: `DNS: ${r["name"] ?? ""} → ${r["data"] ?? ""}`,
  };
  return map[l.event_id] ?? l.message.slice(0, 120);
}
