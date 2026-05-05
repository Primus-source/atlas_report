import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ThemeToggle } from "#/components/ui/theme-toggle";
import { useAppStore } from "#/store";
import { TextAlignJustify, TextQuote } from "lucide-react";

const TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/agents": "Agent Fleet",
  "/alerts": "Alerts",
  "/tasks": "Task Console",
  "/timeline": "Attack Timeline",
  "/logs": "Raw Logs",
  "/rules": "Detection Rules",
};

interface TopbarProps {
  actions?: React.ReactNode;
}

export function Topbar({ actions }: TopbarProps) {
  const routerState = useRouterState();
  const path = routerState.location.pathname;
  const title = TITLES[path] ?? path.slice(1).toUpperCase();

  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);

  const [currentTime, setCurrentTime] = useState("");
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 1024);
    checkMobile();
    window.addEventListener("resize", checkMobile);

    setCurrentTime(new Date().toLocaleTimeString());
    const interval = setInterval(
      () => setCurrentTime(new Date().toLocaleTimeString()),
      1000,
    );

    return () => {
      window.removeEventListener("resize", checkMobile);
      clearInterval(interval);
    };
  }, []);

  return (
    <motion.header
      className="fixed top-0 right-0 h-16 px-4 lg:px-6 flex items-center justify-between bg-card/80 backdrop-blur-xl border-b border-border z-20 transition-all duration-300"
      style={{
        left: isMobile ? 0 : (sidebarCollapsed ? 76 : 264),
      }}
    >
      <div className="flex items-center gap-4 pl-10 lg:pl-0">
        {/* Desktop sidebar toggle */}
        <button
          onClick={toggleSidebar}
          className="hidden lg:inline-flex items-center justify-center p-1.5 rounded-lg hover:bg-accent text-muted-foreground cursor-pointer"
          aria-label="Toggle sidebar"
        >
          {sidebarCollapsed ? (
            <TextAlignJustify className="w-5 h-5" />
          ) : (
            <TextQuote className="w-5 h-5" />
          )}
        </button>

        <div className="ml-2 lg:ml-0">
          <h1 className="text-lg font-bold tracking-tight text-foreground">{title}</h1>
          <p className="text-xs text-muted-foreground font-medium hidden sm:block">
            SOC Command Center
          </p>
        </div>

        <div className="hidden md:block h-8 w-px bg-border mx-2" />
        <div className="hidden md:flex items-center gap-2 text-xs font-mono text-muted-foreground bg-muted/50 px-3 py-1.5 rounded-full border border-border/50">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          {currentTime}
        </div>
      </div>

      <div className="flex items-center gap-3">
        {/* Actions slot with responsive text hiding */}
        <div className="flex items-center gap-2 [&_button]:px-2 lg:[&_button]:px-4 [&_button_span]:hidden lg:[&_button_span]:inline-block [&_button_svg]:mr-0 lg:[&_button_svg]:mr-2">
          {actions}
        </div>
        <div className="h-6 w-px bg-border mx-1" />
        <ThemeToggle />
      </div>
    </motion.header>
  );
}