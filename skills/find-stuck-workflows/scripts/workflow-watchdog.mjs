// Read-only health scan for Claude Code workflow runs. It never kills or edits anything.
// Usage:
//   node workflow-watchdog.mjs --once [--minutes 15] [--hours 48] [--root <projects dir>] [--log-dir <dir>]
//   node workflow-watchdog.mjs --tail [--interval 60] [same options]   (used by the plugin monitor)
// --once prints one report and writes report.json and watchdog.log under --log-dir.
// --tail rescans every --interval seconds and prints only new findings, one line each.
// The log dir defaults to CLAUDE_PLUGIN_DATA, else <tmp>/ak-parallel-workflows. Never the plugin root.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WAIT_RE = /(^|[;&|\s(])(sleep\s+\d|until\s|while\s+(true|:|!))/;
const ERROR_KEYS = ['ECONNREFUSED', '429', 'overloaded', 'timed out', 'API Error'];

/** Parses a JSONL file, skipping bad lines. */
export function readLines(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .flatMap(l => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });
}

const blocks = m => (Array.isArray(m?.message?.content) ? m.message.content : []);

/** Why an agent transcript looks parked on a wait, or null. */
export function waitingReason(entries) {
  let last = null;
  for (const m of entries) if (blocks(m).length) last = m;
  if (last?.type !== 'assistant') return null;
  for (const b of blocks(last)) {
    if (b.type !== 'tool_use') continue;
    const cmd = String(b.input?.command ?? '');
    if ((b.name === 'Bash' || b.name === 'PowerShell') && WAIT_RE.test(cmd)) return `wait loop: ${cmd.slice(0, 120)}`;
    if ((b.name === 'Bash' || b.name === 'PowerShell') && b.input?.run_in_background)
      return 'waiting on background shell';
    if (b.name === 'Monitor' || b.name === 'TaskOutput') return `waiting on ${b.name}`;
  }
  return null;
}

/** Name of the last tool the agent called, or null. */
export function lastToolName(entries) {
  let name = null;
  for (const m of entries) for (const b of blocks(m)) if (b.type === 'tool_use') name = b.name;
  return name;
}

/** Counts error markers in tool results and non-user entries. */
export function errorMarkers(entries) {
  const out = {};
  for (const m of entries) {
    const texts = [];
    for (const b of blocks(m)) if (b.type === 'tool_result') texts.push(JSON.stringify(b.content ?? '').slice(0, 400));
    if (m.type !== 'user') texts.push(JSON.stringify(m).slice(0, 2000));
    for (const t of texts) for (const k of ERROR_KEYS) if (t.includes(k)) out[k] = (out[k] || 0) + 1;
  }
  return out;
}

const isEmpty = v => v == null || v === '' || (typeof v === 'object' && Object.keys(v).length === 0);

/** Journal result lines whose value is null or empty. */
export function journalNulls(entries) {
  const labels = new Map(entries.filter(e => e.type === 'started' && e.agentId).map(e => [e.agentId, e.label]));
  return entries
    .filter(e => e.type === 'result' && e.agentId && 'result' in e && isEmpty(e.result))
    .map(e => ({ code: 'NULL_RESULT', agentId: e.agentId, label: labels.get(e.agentId) || e.agentId }));
}

/** Scans one workflow run folder. now in ms, staleMin in minutes. */
export function scanWorkflow(dir, now, staleMin) {
  const journal = path.join(dir, 'journal.jsonl');
  const empty = { dir, agents: 0, open: 0, failed: 0, flagged: [], nulls: [], errors: {} };
  if (!fs.existsSync(journal)) return empty;
  const lines = readLines(journal);
  const started = new Map();
  const done = new Set();
  let failed = 0;
  for (const e of lines) {
    if (e.type === 'started' && e.agentId) started.set(e.agentId, e.label ?? '');
    if ((e.type === 'result' || e.type === 'failed') && e.agentId) done.add(e.agentId);
    if (e.type === 'failed') failed++;
  }
  const flagged = [];
  const errors = {};
  let open = 0;
  for (const [id, label] of started) {
    const f = path.join(dir, `agent-${id}.jsonl`);
    const has = fs.existsSync(f);
    const entries = has ? readLines(f) : [];
    for (const [k, n] of Object.entries(errorMarkers(entries))) errors[k] = (errors[k] || 0) + n;
    if (done.has(id)) continue;
    open++;
    const mtime = has ? fs.statSync(f).mtimeMs : fs.statSync(journal).mtimeMs;
    const idleMin = Math.round((now - mtime) / 60000);
    const reason = has ? waitingReason(entries) : 'no transcript yet';
    const base = { agentId: id, label, idleMin, lastTool: lastToolName(entries) };
    if (idleMin > staleMin)
      flagged.push({ ...base, code: 'STUCK', reason: reason ?? 'no result and no transcript write' });
    else if (reason && has) flagged.push({ ...base, code: 'WAITING', reason });
  }
  return { dir, agents: started.size, open, failed, flagged, nulls: journalNulls(lines), errors };
}

/** Workflow run folders (<root>/<project>/<session>/subagents/workflows/wf_*) touched in the last maxAgeH hours. */
export function findWorkflowDirs(root, now, maxAgeH = 48) {
  const out = [];
  if (!fs.existsSync(root)) return out;
  const dirs = d => {
    try {
      return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory());
    } catch {
      return [];
    }
  };
  for (const p of dirs(root)) {
    for (const s of dirs(path.join(root, p.name))) {
      const wd = path.join(root, p.name, s.name, 'subagents', 'workflows');
      for (const w of dirs(wd)) {
        const d = path.join(wd, w.name);
        if (w.name.startsWith('wf_') && now - fs.statSync(d).mtimeMs < maxAgeH * 3600e3) out.push(d);
      }
    }
  }
  return out;
}

/** One line per finding. The key is stable, so --tail prints each finding once. */
export function findingLines(scans) {
  const out = [];
  for (const w of scans) {
    const run = path.basename(w.dir);
    for (const f of w.flagged)
      out.push({
        key: `${run}|${f.agentId}|${f.code}`,
        text: `${f.code} ${run} ${f.label} idle ${f.idleMin}m: ${f.reason}`,
      });
    for (const n of w.nulls) out.push({ key: `${run}|${n.agentId}|NULL`, text: `NULL_RESULT ${run} ${n.label}` });
  }
  return out;
}

export function defaultRoot() {
  const base = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(base, 'projects');
}

export function parseArgs(argv) {
  const get = (name, def) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : def;
  };
  const num = (name, def, min, max) => {
    const v = Number(get(name, def));
    if (!Number.isFinite(v) || v < min || v > max) throw new Error(`${name} must be a number from ${min} to ${max}`);
    return v;
  };
  return {
    once: argv.includes('--once'),
    tail: argv.includes('--tail'),
    minutes: num('--minutes', 15, 1, 1440),
    hours: num('--hours', 48, 1, 720),
    interval: num('--interval', 60, 5, 3600),
    root: get('--root', defaultRoot()),
    logDir: get('--log-dir', process.env.CLAUDE_PLUGIN_DATA || path.join(os.tmpdir(), 'ak-parallel-workflows')),
  };
}

export function scanAll(opts, now) {
  return findWorkflowDirs(opts.root, now, opts.hours).map(d => scanWorkflow(d, now, opts.minutes));
}

function writeLog(logDir, line) {
  fs.mkdirSync(logDir, { recursive: true });
  fs.appendFileSync(path.join(logDir, 'watchdog.log'), `${new Date().toISOString()} ${line}\n`);
}

export function runOnce(opts, now = Date.now()) {
  const scans = scanAll(opts, now);
  const lines = findingLines(scans);
  const errors = {};
  for (const w of scans) for (const [k, n] of Object.entries(w.errors)) errors[k] = (errors[k] || 0) + n;
  const report = {
    at: new Date(now).toISOString(),
    staleMin: opts.minutes,
    runs: scans.length,
    openAgents: scans.reduce((a, w) => a + w.open, 0),
    failedAgents: scans.reduce((a, w) => a + w.failed, 0),
    findings: lines.map(l => l.text),
    errors,
  };
  fs.mkdirSync(opts.logDir, { recursive: true });
  fs.writeFileSync(path.join(opts.logDir, 'report.json'), JSON.stringify(report, null, 2));
  const summary = `runs ${report.runs}, open agents ${report.openAgents}, failed ${report.failedAgents}, findings ${lines.length}, errors ${JSON.stringify(errors)}`;
  writeLog(opts.logDir, summary);
  return { report, summary };
}

function main(argv) {
  const opts = parseArgs(argv);
  if (opts.tail) {
    const printed = new Set();
    const tick = () => {
      try {
        for (const l of findingLines(scanAll(opts, Date.now()))) {
          if (printed.has(l.key)) continue;
          printed.add(l.key);
          // Log first, so the log already holds every finding the monitor shows.
          writeLog(opts.logDir, l.text);
          console.log(l.text);
        }
      } catch (e) {
        console.error(`workflow-watchdog: scan failed: ${e?.message}`);
      }
    };
    tick();
    setInterval(tick, opts.interval * 1000);
    return;
  }
  if (!opts.once) {
    console.error('Usage: node workflow-watchdog.mjs --once | --tail [--minutes 15] [--root <dir>] [--log-dir <dir>]');
    process.exitCode = 2;
    return;
  }
  const { report, summary } = runOnce(opts);
  console.log(summary);
  for (const f of report.findings) console.log(f);
  console.log(`report: ${path.join(opts.logDir, 'report.json')}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
