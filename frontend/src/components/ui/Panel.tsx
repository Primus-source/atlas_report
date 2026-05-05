import { motion } from "motion/react";
import type { ReactNode } from "react";

interface PanelProps {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  bodyStyle?: React.CSSProperties;
  className?: string;
  delay?: number;
}

export function Panel({ title, children, actions, bodyStyle, className = "", delay = 0 }: PanelProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.23, 1, 0.32, 1] }}
      className={`
        bg-card text-card-foreground border border-border rounded-2xl shadow-sm 
        overflow-hidden flex flex-col ${className}
      `}
    >
      {(title || actions) && (
        <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/30">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="flex-1 overflow-auto p-5" style={bodyStyle}>
        {children}
      </div>
    </motion.div>
  );
}