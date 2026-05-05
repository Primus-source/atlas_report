import { create } from "zustand";
import type { Agent, Alert, Task, WsMessage } from "../types/type";

interface Toast {
  id: string;
  title: string;
  message: string;
  severity: "low" | "medium" | "high" | "info";
}

interface AppState {
  agents: Agent[];
  setAgents: (agents: Agent[]) => void;
  selectedAgent: string | null;
  setSelectedAgent: (id: string | null) => void;
  alerts: Alert[];
  setAlerts: (alerts: Alert[]) => void;
  unseen: number;
  clearUnseen: () => void;
  resolveAlertLocal: (id: number) => void;
  wsOnline: boolean;
  setWsOnline: (online: boolean) => void;
  toasts: Toast[];
  addToast: (
    title: string,
    message: string,
    severity: Toast["severity"],
  ) => void;
  removeToast: (id: string) => void;
  tasks: Task[];
  setTasks: (tasks: Task[]) => void;
  logCount: number | string;
  setLogCount: (count: number | string) => void;
  handleWsMessage: (msg: WsMessage) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  agents: [],
  setAgents: (agents) =>
    set((state) => ({
      agents,
      selectedAgent: state.selectedAgent || (agents.length > 0 ? agents[0].agent_id : null),
    })),
  selectedAgent: null,
  setSelectedAgent: (id) => set({ selectedAgent: id }),
  alerts: [],
  setAlerts: (alerts) => set({ alerts, unseen: 0 }),
  unseen: 0,
  clearUnseen: () => set({ unseen: 0 }),
  resolveAlertLocal: (id) =>
    set((state) => ({
      alerts: state.alerts.map((a) =>
        a.id === id ? { ...a, resolved: true } : a,
      ),
    })),
  wsOnline: false,
  setWsOnline: (online) => set({ wsOnline: online }),
  toasts: [],
  addToast: (title, message, severity) => {
    const id = Date.now().toString();
    set((state) => ({
      toasts: [...state.toasts, { id, title, message, severity }],
    }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 5000);
  },
  removeToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  tasks: [],
  setTasks: (tasks) => set({ tasks }),
  logCount: "—",
  setLogCount: (count) => set({ logCount: count }),
  handleWsMessage: (msg) => {
    const { addToast } = get();

    if (msg.type === "new_alert" && msg.alert) {
      set((state) => ({
        alerts: [msg.alert!, ...state.alerts],
        unseen: state.unseen + 1,
      }));
      addToast("New Alert", msg.alert.rule_name, msg.alert.severity as any);
    }

    if (msg.type === "agent_new" && msg.agent) {
      set((state) => ({
        agents: [msg.agent!, ...state.agents],
      }));
      addToast("New Agent", `Agent ${msg.agent.hostname} registered`, "info");
    }

    if (msg.type === "agent_checkin" && msg.agent) {
      set((state) => {
        const exists = state.agents.some(
          (a) => a.agent_id === msg.agent!.agent_id,
        );
        if (exists) {
          return {
            agents: state.agents.map((a) =>
              a.agent_id === msg.agent!.agent_id ? msg.agent! : a,
            ),
          };
        }
        return {
          agents: [msg.agent!, ...state.agents],
        };
      });
    }

    if (msg.type === "task_done" && msg.task_id) {
      set((state) => ({
        tasks: state.tasks.map((t) =>
          t.task_id === msg.task_id
            ? {
                ...t,
                status: msg.status as any,
                result: msg.result,
                error: msg.error,
                completed_at: new Date().toISOString(),
              }
            : t,
        ),
      }));
      addToast(
        "Task Completed",
        `Task ${msg.task_id.slice(0, 8)} finished with status ${msg.status}`,
        "info",
      );
    }

    if (msg.type === "log_count" && typeof msg.count === "number") {
      set({ logCount: msg.count });
    }
  },
  sidebarCollapsed: false,
  toggleSidebar: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
}));
