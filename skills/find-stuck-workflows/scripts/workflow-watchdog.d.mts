export interface FlaggedAgent {
  agentId: string;
  label: string;
  idleMin: number;
  lastTool: string | null;
  code: 'STUCK' | 'WAITING';
  reason: string;
}
export interface NullEntry {
  code: 'NULL_RESULT';
  agentId: string;
  label: string;
}
export interface WorkflowScan {
  dir: string;
  agents: number;
  open: number;
  failed: number;
  flagged: FlaggedAgent[];
  nulls: NullEntry[];
  errors: Record<string, number>;
}
export interface WatchdogOpts {
  once: boolean;
  tail: boolean;
  minutes: number;
  hours: number;
  interval: number;
  root: string;
  logDir: string;
}
export function readLines(file: string): unknown[];
export function waitingReason(entries: unknown[]): string | null;
export function lastToolName(entries: unknown[]): string | null;
export function errorMarkers(entries: unknown[]): Record<string, number>;
export function journalNulls(entries: unknown[]): NullEntry[];
export function scanWorkflow(dir: string, now: number, staleMin: number): WorkflowScan;
export function findWorkflowDirs(root: string, now: number, maxAgeH?: number): string[];
export function findingLines(scans: WorkflowScan[]): Array<{ key: string; text: string }>;
export function defaultRoot(): string;
export function parseArgs(argv: string[]): WatchdogOpts;
export function scanAll(opts: WatchdogOpts, now: number): WorkflowScan[];
export function runOnce(
  opts: WatchdogOpts,
  now?: number,
): {
  report: {
    at: string;
    staleMin: number;
    runs: number;
    openAgents: number;
    failedAgents: number;
    findings: string[];
    errors: Record<string, number>;
  };
  summary: string;
};
