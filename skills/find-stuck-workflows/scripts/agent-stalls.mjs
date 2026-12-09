// Find where subagents and workflow agents waited longest.
// Usage: node agent-stalls.mjs [<session subagents folder>]
// With no path, it reads the most recently changed session under ~/.claude/projects.
// Prints error markers, the 25 longest single waits with the tool call being waited on,
// total wait time by tool, and the longest-running agents.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ERROR_KEYS = ['ECONNREFUSED', '429', 'timed out', 'timeout', 'moved to the background'];

/** All agent-*.jsonl files under a folder. */
export function agentFiles(root) {
  const files = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^agent-.*\.jsonl$/.test(e.name)) files.push(p);
    }
  };
  walk(root);
  return files;
}

/** Most recently changed <project>/<session>/subagents folder under a projects root, or null. */
export function latestSubagentsDir(projectsRoot) {
  let best = null;
  if (!fs.existsSync(projectsRoot)) return null;
  for (const p of fs.readdirSync(projectsRoot, { withFileTypes: true })) {
    if (!p.isDirectory()) continue;
    const pd = path.join(projectsRoot, p.name);
    for (const s of fs.readdirSync(pd, { withFileTypes: true })) {
      const sd = path.join(pd, s.name, 'subagents');
      if (!s.isDirectory() || !fs.existsSync(sd)) continue;
      const t = fs.statSync(sd).mtimeMs;
      if (!best || t > best.t) best = { dir: sd, t };
    }
  }
  return best ? best.dir : null;
}

/** Analyzes transcripts. Returns { agents, errors, gaps (sorted desc), byTool, durations }. */
export function analyze(files) {
  const gaps = [];
  const durations = [];
  const errors = {};
  for (const f of files) {
    const lines = fs
      .readFileSync(f, 'utf8')
      .split('\n')
      .filter(Boolean)
      .flatMap(l => {
        try {
          return [JSON.parse(l)];
        } catch {
          return [];
        }
      });
    let prev = null;
    let first = null;
    let last = null;
    let pendingTool = null;
    const id = `${path.basename(path.dirname(f))}/${path.basename(f).slice(6, 14)}`;
    for (const m of lines) {
      const t = Date.parse(m.timestamp);
      if (!t) continue;
      first ??= t;
      last = t;
      const c = Array.isArray(m.message?.content) ? m.message.content : [];
      for (const b of c) {
        if (b.type === 'tool_use') pendingTool = `${b.name}: ${JSON.stringify(b.input).slice(0, 140)}`;
        if (b.type === 'tool_result') {
          const txt = JSON.stringify(b.content ?? '').slice(0, 400);
          for (const k of ERROR_KEYS) if (txt.includes(k)) errors[k] = (errors[k] || 0) + 1;
        }
      }
      if (m.type !== 'user' && /API Error|ECONNREFUSED|overloaded|rate.?limit/i.test(JSON.stringify(m).slice(0, 2000)))
        errors.apiError = (errors.apiError || 0) + 1;
      if (prev) gaps.push({ s: Math.round((t - prev.t) / 1000), file: id, waitingOn: prev.tool ?? prev.kind });
      prev = { t, tool: pendingTool, kind: m.type };
      if (c.some(b => b.type === 'tool_result')) pendingTool = null;
    }
    if (first !== null && last !== null) durations.push({ min: Math.round((last - first) / 60000), file: id });
  }
  gaps.sort((a, b) => b.s - a.s);
  durations.sort((a, b) => b.min - a.min);
  const byTool = {};
  for (const g of gaps.filter(x => x.s >= 60)) {
    const k = String(g.waitingOn || 'none').split(':')[0];
    byTool[k] = (byTool[k] || 0) + g.s;
  }
  return { agents: files.length, errors, gaps, byTool, durations };
}

function main(argv) {
  const base = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const root = argv[0] || latestSubagentsDir(path.join(base, 'projects'));
  if (!root || !fs.existsSync(root)) {
    console.error('Usage: node agent-stalls.mjs [<path to a session subagents folder>]');
    process.exitCode = 2;
    return;
  }
  const r = analyze(agentFiles(root));
  console.log('folder', root);
  console.log('agents', r.agents, 'error markers', JSON.stringify(r.errors));
  console.log('--- longest single waits (s)');
  for (const g of r.gaps.slice(0, 25)) console.log(g.s, g.file, '|', String(g.waitingOn || '').slice(0, 170));
  console.log('--- total seconds in waits >= 60 s, by tool', JSON.stringify(r.byTool));
  console.log('--- longest agents (min)');
  for (const d of r.durations.slice(0, 8)) console.log(d.min, d.file);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
