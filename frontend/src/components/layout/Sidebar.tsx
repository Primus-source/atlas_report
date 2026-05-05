import { useState, useEffect } from "react";
import { useAppStore } from "#/store";
import { Link, useRouterState } from "@tanstack/react-router";
import { motion, AnimatePresence } from "motion/react";
import { WsStatus } from "./WsStatus";
import {
  LayoutDashboard,
  Users,
  Bell,
  Terminal,
  Clock,
  FileText,
  Shield,
  Server,
  Menu,
  X,
} from "lucide-react";

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    to: "/",
    label: "Dashboard",
    icon: <LayoutDashboard className="w-5 h-5" />,
  },
  { to: "/agents", label: "Agent Fleet", icon: <Users className="w-5 h-5" /> },
  { to: "/alerts", label: "Alerts", icon: <Bell className="w-5 h-5" /> },
  {
    to: "/tasks",
    label: "Task Console",
    icon: <Terminal className="w-5 h-5" />,
  },
  { to: "/timeline", label: "Timeline", icon: <Clock className="w-5 h-5" /> },
  { to: "/logs", label: "Raw Logs", icon: <FileText className="w-5 h-5" /> },
  {
    to: "/rules",
    label: "Detection Rules",
    icon: <Shield className="w-5 h-5" />,
  },
];

const SIDEBAR_WIDTH = 264;
const SIDEBAR_COLLAPSED = 76;

export function Sidebar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const agents = useAppStore((s) => s.agents);
  const selectedAgent = useAppStore((s) => s.selectedAgent);
  const setSelectedAgent = useAppStore((s) => s.setSelectedAgent);
  const unseen = useAppStore((s) => s.unseen);
  const routerState = useRouterState();
  const currentPath = routerState.location.pathname;

  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);

  const onlineCount = agents.filter((a) => a.status === "online").length;

  useEffect(() => {
    setMobileOpen(false);
  }, [currentPath]);

  const navSections = [
    { title: "Monitor", items: NAV_ITEMS.slice(0, 4) },
    { title: "Investigate", items: NAV_ITEMS.slice(4) },
  ];

  return (
    <>
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 lg:hidden"
          />
        )}
      </AnimatePresence>

      <button
        onClick={() => setMobileOpen(true)}
        className="fixed top-3.5 left-4 z-30 lg:hidden p-2 rounded-lg bg-card border border-border shadow-sm"
      >
        <Menu className="w-5 h-5" />
      </button>

      <motion.aside
        initial={false}
        animate={{
          width: sidebarCollapsed ? SIDEBAR_COLLAPSED : SIDEBAR_WIDTH,
        }}
        transition={{ type: "spring", stiffness: 320, damping: 30 }}
        className={`
          fixed lg:sticky top-0 left-0 z-50 h-dvh overflow-hidden
          flex flex-col bg-sidebar text-sidebar-foreground
          border-r border-sidebar-border shrink-0
          ${mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}
          transition-transform duration-300 ease-out lg:transition-none
        `}
      >
        {/* Brand area */}
        <div
          className={`flex items-center h-16 border-b border-sidebar-border shrink-0 transition-all duration-300 ${
            sidebarCollapsed ? "justify-center px-0" : "justify-between px-5"
          }`}
        >
          <div className="flex items-center gap-3 overflow-visible">
            <AnimatePresence mode="wait">
              {sidebarCollapsed ? (
                <motion.div
                  key="collapsed"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary text-primary-foreground"
                >
                  <Server className="w-4 h-4" />
                </motion.div>
              ) : (
                <motion.div
                  key="expanded"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  className="flex items-center gap-3"
                >
                  <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary text-primary-foreground shrink-0">
                    <Server className="w-4 h-4" />
                  </div>
                  <div className="flex flex-col items-start gap-0">
                    <div className="text-lg font-bold tracking-tight whitespace-nowrap">
                      ATLAS
                    </div>
                    <div className="text-[10px] font-medium text-sidebar-foreground/50 uppercase tracking-wider whitespace-nowrap">
                      SOC Platform
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {!sidebarCollapsed && (
            <button
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1.5 rounded-md hover:bg-sidebar-accent"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation — no fixed horizontal padding, items wrapper manages it */}
        <nav className="flex-1 overflow-y-auto py-4 space-y-6">
          {navSections.map((section) => (
            <div key={section.title}>
              {/* Section title — completely removed when collapsed */}
              {!sidebarCollapsed && (
                <div className="px-3 mb-2 h-4 text-xs font-semibold text-sidebar-foreground/40 uppercase tracking-wider whitespace-nowrap overflow-hidden">
                  {section.title}
                </div>
              )}

              {/* Items container — px‑3 only when expanded */}
              <div className={`space-y-1 ${sidebarCollapsed ? "" : "px-3"}`}>
                {section.items.map((item) => {
                  const isActive =
                    item.to === "/"
                      ? currentPath === "/"
                      : currentPath.startsWith(item.to);
                  const badge =
                    item.to === "/alerts"
                      ? unseen
                      : item.to === "/agents"
                        ? onlineCount
                        : 0;

                  return (
                    <div
                      key={item.to}
                      className={`flex ${sidebarCollapsed ? "justify-center" : ""}`}
                    >
                      <Link
                        to={item.to}
                        className={`
                          group flex items-center rounded-xl text-sm font-medium
                          transition-all duration-200 relative
                          ${
                            sidebarCollapsed
                              ? "w-11 h-11 justify-center p-0 rounded-full"
                              : "w-full px-3 py-2.5 gap-3"
                          }
                          ${
                            isActive
                              ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
                              : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                          }
                        `}
                      >
                        <span
                          className={`shrink-0 ${
                            isActive
                              ? "text-sidebar-primary-foreground"
                              : "text-sidebar-foreground/60 group-hover:text-sidebar-accent-foreground"
                          }`}
                        >
                          {item.icon}
                        </span>

                        <AnimatePresence>
                          {!sidebarCollapsed && (
                            <motion.span
                              initial={{ opacity: 0, x: -10, width: 0 }}
                              animate={{ opacity: 1, x: 0, width: "auto" }}
                              exit={{ opacity: 0, x: -10, width: 0 }}
                              className="whitespace-nowrap overflow-hidden"
                            >
                              {item.label}
                            </motion.span>
                          )}
                        </AnimatePresence>

                        <AnimatePresence>
                          {!sidebarCollapsed && badge > 0 && (
                            <motion.span
                              initial={{ opacity: 0, scale: 0.5 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.5 }}
                              className={`
                                ml-auto text-[10px] font-bold min-w-[18px] h-[18px] px-1
                                flex items-center justify-center rounded-full shrink-0
                                bg-destructive text-white
                              `}
                            >
                              {badge > 99 ? "99+" : badge}
                            </motion.span>
                          )}
                        </AnimatePresence>

                        {sidebarCollapsed && badge > 0 && (
                          <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-destructive border-2 border-sidebar" />
                        )}
                      </Link>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Agents list — same structure as sections */}
          {agents.length > 0 && (
            <div>
              {!sidebarCollapsed && (
                <div className="px-3 mb-2 h-4 text-xs font-semibold text-sidebar-foreground/40 uppercase tracking-wider whitespace-nowrap overflow-hidden">
                  Agents ({onlineCount}/{agents.length})
                </div>
              )}

              <div className={`space-y-0.5 ${sidebarCollapsed ? "" : "px-3"}`}>
                {agents.slice(0, sidebarCollapsed ? 5 : 10).map((a) => (
                  <div
                    key={a.agent_id}
                    className={`flex ${sidebarCollapsed ? "justify-center" : ""}`}
                  >
                    <button
                      onClick={() =>
                        setSelectedAgent(
                          a.agent_id === selectedAgent ? null : a.agent_id,
                        )
                      }
                      className={`
                        group flex items-center rounded-xl text-left
                        transition-all duration-200 relative
                        ${
                          sidebarCollapsed
                            ? "w-10 h-10 justify-center p-0 rounded-full"
                            : "w-full px-3 py-2 gap-3"
                        }
                        ${
                          selectedAgent === a.agent_id
                            ? "bg-sidebar-accent text-sidebar-accent-foreground"
                            : "hover:bg-sidebar-accent/50 text-sidebar-foreground/70"
                        }
                      `}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          a.status === "online"
                            ? "bg-emerald-500"
                            : "bg-rose-500"
                        }`}
                      />
                      <AnimatePresence>
                        {!sidebarCollapsed && (
                          <motion.div
                            initial={{ opacity: 0, x: -10, width: 0 }}
                            animate={{ opacity: 1, x: 0, width: "auto" }}
                            exit={{ opacity: 0, x: -10, width: 0 }}
                            className="flex items-center gap-3 flex-1 overflow-hidden"
                          >
                            <span className="text-xs font-medium truncate flex-1">
                              {a.hostname}
                            </span>
                            {a.is_admin && (
                              <span className="text-[9px] font-bold text-amber-500 uppercase shrink-0">
                                Admin
                              </span>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </nav>

        <div className="border-t border-sidebar-border p-3 space-y-3 shrink-0">
          <WsStatus collapsed={sidebarCollapsed} />
        </div>
      </motion.aside>
    </>
  );
}
