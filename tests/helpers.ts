// Test helpers: load workflow fragments and run workflow scripts against a fake runtime.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FRAGMENTS = ['retry-null', 'dedupe', 'open-questions', 'tree-merge'];
export const WORKFLOWS = ['token-max', 'review-diff', 'audit-repo', 'fix-until-green', 'research-fanout', 'cleanse'];

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export interface Schema {
  type?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  enum?: string[];
}
export interface AgentOpts {
  label?: string;
  phase?: string;
  schema?: Schema;
  model?: string;
  effort?: string;
  stallMs?: number;
  agentType?: string;
  [k: string]: unknown;
}
export interface Call {
  prompt: string;
  opts: AgentOpts;
}
type AgentFn = (prompt: string, opts?: AgentOpts) => Promise<unknown>;

/** Smallest value that matches a schema: empty arrays, first enum value, false, 0, 'x'. */
export function fake(schema: Schema | undefined): Json {
  if (!schema) return 'text result';
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case 'object': {
      const o: Record<string, Json> = {};
      for (const [k, v] of Object.entries(schema.properties ?? {})) o[k] = fake(v);
      return o;
    }
    case 'array':
      return [];
    case 'boolean':
      return false;
    case 'integer':
    case 'number':
      return 0;
    default:
      return 'x';
  }
}

/** Loads the four fragments into one scope with the given runtime globals. */
export function loadFragments(rt: { agent: AgentFn; logs?: string[] }) {
  const src = FRAGMENTS.map(n => fs.readFileSync(path.join(root, 'src', 'workflow-fragments', `${n}.js`), 'utf8')).join(
    '\n',
  );
  const names =
    'akAgent akOpts akConfigure akState akInt akDedupe akNorm akStrings akText akGroup akContract akSchema akBrief akCollect akTrack akQuestions akTreeMerge akChunk akSplitLong akCapText akMergeAgent akDigest akDigestNote akFailedNote AK_CAP AK_MERGE_FIRST AK_MERGE_LATER AK_SEP';
  const body = `${src}\nreturn { ${names.split(' ').join(', ')} };`;
  const logs = rt.logs ?? [];
  const parallel = (thunks: Array<() => Promise<unknown>>) => Promise.all(thunks.map(t => t().catch(() => null)));
  // biome-ignore lint/complexity/noBannedTypes: test loader builds a function from fragment source
  const fn = new Function('agent', 'parallel', 'log', 'budget', body) as Function;
  // biome-ignore lint/suspicious/noExplicitAny: fragment exports are plain JS
  return fn(rt.agent, parallel, (m: string) => logs.push(m), undefined) as any;
}

export interface RunResult {
  // biome-ignore lint/suspicious/noExplicitAny: workflow return values are plain JS
  result: any;
  calls: Call[];
  logs: string[];
  phases: string[];
}

/** Runs a workflow script with a fake runtime. respond(opts, prompt) may return a value; else fake(schema). */
export async function runWorkflow(
  name: string,
  args: unknown,
  respond?: (opts: AgentOpts, prompt: string) => unknown,
): Promise<RunResult> {
  const src = fs.readFileSync(path.join(root, 'workflows', `${name}.js`), 'utf8');
  const body = src.replace(/^export const meta =/m, 'const meta =');
  const calls: Call[] = [];
  const logs: string[] = [];
  const phases: string[] = [];
  const agent: AgentFn = async (prompt, opts = {}) => {
    calls.push({ prompt, opts });
    const r = respond?.(opts, prompt);
    return r === undefined ? fake(opts.schema) : r;
  };
  const parallel = (thunks: Array<() => Promise<unknown>>) => Promise.all(thunks.map(t => t().catch(() => null)));
  const pipeline = (items: unknown[], ...stages: Array<(prev: unknown, item: unknown, i: number) => unknown>) => {
    if (items.length > 4096) throw new Error('too many items');
    return Promise.all(
      items.map(async (item, i) => {
        let prev: unknown = item;
        try {
          for (const s of stages) prev = await s(prev, item, i);
          return prev;
        } catch {
          return null;
        }
      }),
    );
  };
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  const fn = new AsyncFunction('agent', 'parallel', 'pipeline', 'log', 'phase', 'args', 'budget', body);
  const result = await fn(
    agent,
    parallel,
    pipeline,
    (m: string) => logs.push(m),
    (t: string) => phases.push(t),
    args,
    { total: null, spent: () => 0, remaining: () => Number.POSITIVE_INFINITY },
  );
  return { result, calls, logs, phases };
}

/** Reads YAML-ish frontmatter (flat key: value lines) from a Markdown file. */
export function frontmatter(file: string): Record<string, string> {
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return {};
  const out: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

/** Every file in the repo except node_modules, .git and eval results. */
export function repoFiles(dir = root): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'results'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...repoFiles(p));
    else if (e.name !== 'package-lock.json') out.push(p);
  }
  return out;
}
