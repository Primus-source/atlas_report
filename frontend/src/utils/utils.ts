import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function timeDiff(date: string | Date): string {
  const now = new Date();
  const then = new Date(date);
  const diff = Math.floor((now.getTime() - then.getTime()) / 1000);
  
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export const PHASE_COLORS: Record<string, string> = {
  initial_access: '#3b82f6',
  execution: '#22c55e',
  persistence: '#a855f7',
  privilege_escalation: '#f97316',
  defense_evasion: '#ef4444',
  credential_access: '#ec4899',
  discovery: '#06b6d4',
  lateral_movement: '#8b5cf6',
  collection: '#f59e0b',
  command_and_control: '#6366f1',
  exfiltration: '#14b8a6',
  impact: '#dc2626',
  gap: '#f97316',
  unknown: '#64748b',
};

export const PHASE_LABELS: Record<string, string> = {
  initial_access: 'Initial Access',
  execution: 'Execution',
  persistence: 'Persistence',
  privilege_escalation: 'Privilege Esc.',
  defense_evasion: 'Defense Evasion',
  credential_access: 'Credential Access',
  discovery: 'Discovery',
  lateral_movement: 'Lateral Movement',
  collection: 'Collection',
  command_and_control: 'C2',
  exfiltration: 'Exfiltration',
  impact: 'Impact',
  gap: 'Gap',
  unknown: 'Unknown',
};