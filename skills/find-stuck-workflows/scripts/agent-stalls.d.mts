export function agentFiles(root: string): string[];
export function latestSubagentsDir(projectsRoot: string): string | null;
export function analyze(files: string[]): {
  agents: number;
  errors: Record<string, number>;
  gaps: Array<{ s: number; file: string; waitingOn: string | null }>;
  byTool: Record<string, number>;
  durations: Array<{ min: number; file: string }>;
};
