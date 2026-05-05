import { useAppStore } from "#/store";

interface WsStatusProps {
  collapsed?: boolean;
}

export function WsStatus({ collapsed }: WsStatusProps) {
  const wsOnline = useAppStore((s) => s.wsOnline);

  return (
    <div className={`flex items-center gap-2.5 ${collapsed ? "justify-center" : "px-2"}`}>
      <span
        className={`
          w-2.5 h-2.5 rounded-full shrink-0 transition-colors duration-500
          ${wsOnline ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" : "bg-rose-500"}
        `}
      />
      {!collapsed && (
        <span className="text-xs font-medium text-sidebar-foreground/60">
          {wsOnline ? "Live Connection" : "Reconnecting…"}
        </span>
      )}
    </div>
  );
}