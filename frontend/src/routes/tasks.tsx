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
import type { Agent, TaskType } from "#/types/type";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ChevronDown,
  Terminal,
  Database,
  FileCode,
  Shell,
  Eye,
  EyeOff,
  RefreshCw,
  Send,
} from "lucide-react";

export const Route = createFileRoute("/tasks")({
  component: TasksPage,
});

const TASK_TYPES: Array<{
  type: TaskType;
  icon: React.ReactNode;
  name: string;
  desc: string;
}> = [
  {
    type: "collect",
    icon: <Database className="w-5 h-5" />,
    name: "COLLECT",
    desc: "Full artifact collection",
  },
  {
    type: "query",
    icon: <Terminal className="w-5 h-5" />,
    name: "QUERY",
    desc: "Specific artifact type",
  },
  {
    type: "artifact",
    icon: <FileCode className="w-5 h-5" />,
    name: "ARTIFACT",
    desc: "File/system artifact",
  },
  {
    type: "safe_shell",
    icon: <Shell className="w-5 h-5" />,
    name: "SHELL",
    desc: "Read-only diagnostics",
  },
];

const WIN_QUERY_ARTIFACTS = [
  "processes",
  "network",
  "services",
  "registry",
  "users",
  "prefetch",
  "dns",
  "arp",
  "drivers",
  "startup",
  "ps_history",
  "recent_files",
  "scheduled_tasks",
  "event_logs",
];

const LINUX_QUERY_ARTIFACTS = [
  "processes",
  "network",
  "services",
  "users",
  "groups",
  "dns",
  "arp",
  "drivers",
  "cron_jobs",
  "bash_history",
  "mounts",
  "os_release",
  "ssh_keys",
  "journal_logs",
];

const WIN_SHELL_CMDS = [
  "netstat -ano",
  "ipconfig /all",
  "systeminfo",
  "tasklist /v",
  "sc query state= all",
  "schtasks /query /fo csv /v",
  "net user",
  "net localgroup administrators",
  "wmic process get name,processid,parentprocessid,commandline",
  "reg query HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run",
  "arp -a",
  "route print",
  "driverquery /fo csv",
  "wevtutil el",
];

const LINUX_SHELL_CMDS = [
  "ss -tulpn",
  "ip addr show",
  "uname -a",
  "ps auxf",
  "systemctl list-units --type=service",
  "cat /etc/passwd",
  "lsmod",
  "cat /proc/cpuinfo",
  "df -h",
  "uptime",
  "last -n 20",
  "arp -n",
  "route -n",
  "id",
];

const TASK_STATUSES = ["all", "pending", "running", "done", "failed"] as const;

const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
} as const;

const itemVariants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0 },
} as const;

function TasksPage() {
  const agents = useAppStore((s) => s.agents);
  const selectedAgent = useAppStore((s) => s.selectedAgent);
  const addToast = useAppStore((s) => s.addToast);
  const tasks = useAppStore((s) => s.tasks);
  const setTasks = useAppStore((s) => s.setTasks);
  const setSelectedAgentId = useAppStore((s) => s.setSelectedAgent);

  const [loading, setLoading] = useState(false);
  const [dispatching, setDispatching] = useState(false);

  const [agentOpen, setAgentOpen] = useState(false);
  const [taskType, setTaskType] = useState<TaskType>("collect");
  const [collectHours, setCollectHours] = useState(24);
  const [queryArtifact, setQueryArtifact] = useState("processes");
  const [artifactJson, setArtifactJson] = useState('{"type":"system_info"}');
  const [shellCmd, setShellCmd] = useState("");

  const [queueFilter, setQueueFilter] = useState<string>("all");
  const [expandedTask, setExpandedTask] = useState<string | null>(null);

  const targetAgent = selectedAgent;
  const setTargetAgent = setSelectedAgentId;

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.tasks.list();
      setTasks(data);
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const dispatch = async () => {
    if (!targetAgent) {
      addToast("Error", "Select a target agent", "high");
      return;
    }
    let command = "";
    if (taskType === "collect")
      command = JSON.stringify({ hours: collectHours });
    else if (taskType === "query")
      command = JSON.stringify({ artifact: queryArtifact });
    else if (taskType === "artifact") command = artifactJson;
    else if (taskType === "safe_shell") {
      if (!shellCmd.trim()) {
        addToast("Error", "Enter a command", "medium");
        return;
      }
      command = shellCmd.trim();
    }
    setDispatching(true);
    try {
      const r = await api.tasks.create({
        agent_id: targetAgent,
        task_type: taskType,
        command,
      });
      addToast("Task Dispatched", `ID: ${r.task_id.slice(0, 8)}…`, "info");
      load();
    } catch (e) {
      addToast("Task Failed", String(e), "high");
    }
    setDispatching(false);
  };

  const filteredTasks = tasks.filter((t) => {
    const matchesStatus = queueFilter === "all" || t.status === queueFilter;
    const matchesAgent = !targetAgent || t.agent_id === targetAgent;
    return matchesStatus && matchesAgent;
  });

  const selectedAgentObj = agents.find(
    (a: Agent) => a.agent_id === targetAgent,
  );
  const isWindows =
    selectedAgentObj?.os_info?.toLowerCase().includes("windows") ?? true;
  const currentArtifacts = isWindows
    ? WIN_QUERY_ARTIFACTS
    : LINUX_QUERY_ARTIFACTS;
  const currentShellCmds = isWindows ? WIN_SHELL_CMDS : LINUX_SHELL_CMDS;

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
            <span>Refresh Tasks</span>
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
          {/* Dispatch Panel */}
          <Panel title="Dispatch Task" delay={0}>
            <div className="space-y-5">
              {/* Agent selector */}
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">
                  Target Agent
                </label>
                <Popover open={agentOpen} onOpenChange={setAgentOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className="w-full justify-between text-sm font-normal h-11 rounded-xl border-border bg-muted/50 hover:bg-muted"
                    >
                      <span className="truncate">
                        {selectedAgentObj
                          ? `${selectedAgentObj.hostname} [${selectedAgentObj.status}]`
                          : "— Select agent —"}
                      </span>
                      <ChevronDown className="w-4 h-4 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="w-(--radix-popover-trigger-width) p-1.5 bg-popover border-border rounded-xl shadow-xl max-h-56 overflow-y-auto"
                  >
                    {agents.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-muted-foreground">
                        No agents online
                      </div>
                    ) : (
                      agents.map((a: Agent) => (
                        <button
                          key={a.agent_id}
                          onClick={() => {
                            setTargetAgent(a.agent_id);
                            setAgentOpen(false);
                          }}
                          className={`
                            flex items-center gap-3 w-full text-left px-3 py-2.5 rounded-lg text-xs
                            transition-colors
                            ${
                              targetAgent === a.agent_id
                                ? "bg-primary/10 text-primary font-semibold"
                                : "text-foreground hover:bg-muted"
                            }
                          `}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              a.status === "online"
                                ? "bg-emerald-500"
                                : "bg-muted-foreground"
                            }`}
                          />
                          <span className="flex-1 truncate">{a.hostname}</span>
                          <span className="text-[10px] text-muted-foreground">
                            [{a.status}]
                          </span>
                        </button>
                      ))
                    )}
                  </PopoverContent>
                </Popover>
              </div>

              {/* Task type grid */}
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">
                  Task Type
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {TASK_TYPES.map((t) => (
                    <button
                      key={t.type}
                      onClick={() => setTaskType(t.type)}
                      className={`
                        p-3 rounded-xl text-center transition-all border
                        ${
                          taskType === t.type
                            ? "bg-primary/10 border-primary/30 text-primary shadow-sm"
                            : "bg-muted/50 border-border hover:bg-muted hover:border-border/80 text-foreground"
                        }
                      `}
                    >
                      <div className="flex justify-center mb-2">{t.icon}</div>
                      <div
                        className={`text-xs font-bold tracking-wide ${taskType === t.type ? "text-primary" : "text-foreground"}`}
                      >
                        {t.name}
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5 leading-tight">
                        {t.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Dynamic fields */}
              {taskType === "collect" && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">
                    Hours back
                  </label>
                  <input
                    type="number"
                    value={collectHours}
                    onChange={(e) => setCollectHours(Number(e.target.value))}
                    min={1}
                    max={720}
                    className="w-full h-10 px-3 bg-muted border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                  />
                </div>
              )}

              {taskType === "query" && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">
                    Artifact Type ({isWindows ? "Windows" : "Linux"})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {currentArtifacts.map((a) => (
                      <button
                        key={a}
                        onClick={() => setQueryArtifact(a)}
                        className={`
                          px-3 py-1.5 text-[11px] rounded-lg border transition-colors font-medium
                          ${
                            queryArtifact === a
                              ? "bg-primary/10 text-primary border-primary/30"
                              : "bg-muted text-muted-foreground border-border hover:bg-muted/80"
                          }
                        `}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {taskType === "artifact" && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 block">
                    Artifact spec (JSON)
                  </label>
                  <textarea
                    value={artifactJson}
                    onChange={(e) => setArtifactJson(e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 bg-muted border border-border rounded-xl text-sm text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all resize-y"
                  />
                </div>
              )}

              {taskType === "safe_shell" && (
                <div className="space-y-3">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                    Allowed commands ({isWindows ? "Windows" : "Linux"})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {currentShellCmds.map((c) => (
                      <button
                        key={c}
                        onClick={() => setShellCmd(c)}
                        className="px-3 py-1.5 text-[11px] rounded-lg bg-muted text-muted-foreground border border-border hover:bg-muted/80 transition-colors"
                      >
                        {c.split(" ")[0]}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={shellCmd}
                    onChange={(e) => setShellCmd(e.target.value)}
                    rows={2}
                    placeholder="Read-only command (e.g. netstat -ano)"
                    className="w-full px-3 py-2 bg-muted border border-border rounded-xl text-sm text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all resize-y"
                  />
                  <p className="text-xs text-amber-500 font-medium flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    Only forensic read-only commands permitted
                  </p>
                </div>
              )}

              <Button
                className="w-full h-11 gap-2 text-sm font-semibold rounded-xl"
                onClick={dispatch}
                disabled={dispatching}
              >
                <Send className="w-4 h-4" />
                {dispatching ? "Dispatching…" : "Dispatch Task"}
              </Button>
            </div>
          </Panel>

          {/* Task Queue Panel */}
          <Panel
            title={
              selectedAgentObj
                ? `Task Queue — ${selectedAgentObj.hostname}`
                : "Task Queue"
            }
            delay={0.1}
            actions={
              <div className="flex gap-1 bg-muted p-1 rounded-xl">
                {TASK_STATUSES.map((s) => (
                  <button
                    key={s}
                    onClick={() => setQueueFilter(s)}
                    className={`px-3 py-1.5 text-[11px] font-medium rounded-lg transition-all ${
                      queueFilter === s
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground hover:bg-accent"
                    }`}
                  >
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
            }
            bodyStyle={{ maxHeight: 640 }}
          >
            {filteredTasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                <Terminal className="w-8 h-8 mb-3 opacity-40" />
                <p className="text-sm font-medium">No tasks</p>
                <p className="text-xs mt-1">Dispatch a task to see it here</p>
              </div>
            ) : (
              <motion.div
                variants={containerVariants}
                initial="hidden"
                animate="show"
                className="space-y-3"
              >
                {filteredTasks.map((t) => (
                  <motion.div
                    key={t.task_id}
                    variants={itemVariants}
                    className="border border-border/60 rounded-xl p-4 bg-muted/20 hover:bg-muted/40 transition-colors"
                  >
                    <div className="flex items-start gap-3">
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
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10px] font-bold px-2 py-1 rounded-md bg-muted text-muted-foreground uppercase tracking-wider border border-border">
                            {t.task_type}
                          </span>
                          <span className="text-sm font-mono text-foreground truncate">
                            {t.command.slice(0, 70)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground mt-2">
                          <span className="font-mono">
                            {t.agent_id.slice(0, 8)}…
                          </span>
                          <span className="font-semibold uppercase">
                            {t.status}
                          </span>
                          <span>
                            {new Date(t.created_at).toLocaleTimeString()}
                          </span>
                          {t.completed_at && (
                            <span>
                              {new Date(t.completed_at).toLocaleTimeString()}
                            </span>
                          )}
                        </div>
                        {t.error && (
                          <div className="text-xs text-rose-500 mt-2 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
                            Error: {t.error}
                          </div>
                        )}
                        {Boolean(t.result) && (
                          <div className="mt-3">
                            <button
                              onClick={() =>
                                setExpandedTask(
                                  expandedTask === t.task_id ? null : t.task_id,
                                )
                              }
                              className="text-xs text-primary hover:text-primary/80 flex items-center gap-1.5 font-medium transition-colors"
                            >
                              {expandedTask === t.task_id ? (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" /> Hide result
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3.5 h-3.5" /> View result
                                </>
                              )}
                            </button>
                            {expandedTask === t.task_id && (
                              <pre className="mt-2 p-3 bg-muted border border-border rounded-xl text-[11px] text-foreground whitespace-pre-wrap max-h-56 overflow-auto font-mono leading-relaxed">
                                {JSON.stringify(t.result, null, 2)}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </Panel>
        </div>
      </motion.div>
    </>
  );
}
