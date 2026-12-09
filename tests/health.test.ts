// Behavior tests for the find-stuck-workflows scripts, on temporary fixture folders.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { agentFiles, analyze, latestSubagentsDir } from '../skills/find-stuck-workflows/scripts/agent-stalls.mjs';
import {
  findingLines,
  findWorkflowDirs,
  journalNulls,
  parseArgs,
  runOnce,
  scanWorkflow,
  waitingReason,
} from '../skills/find-stuck-workflows/scripts/workflow-watchdog.mjs';
import { root } from './helpers.ts';

const jsonl = (rows: unknown[]) => `${rows.map(r => JSON.stringify(r)).join('\n')}\n`;
const assistant = (name: string, input: unknown, ts: string) => ({
  type: 'assistant',
  timestamp: ts,
  message: { content: [{ type: 'tool_use', name, input }] },
});
const result = (text: string, ts: string) => ({
  type: 'user',
  timestamp: ts,
  message: { content: [{ type: 'tool_result', content: text }] },
});

function fixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'akwf-'));
  const run = path.join(tmp, 'projects', 'proj', 'sess', 'subagents', 'workflows', 'wf_test-1');
  fs.mkdirSync(run, { recursive: true });
  fs.writeFileSync(
    path.join(run, 'journal.jsonl'),
    jsonl([
      { type: 'launched' },
      { type: 'started', agentId: 'aaa', label: 'stuck one' },
      { type: 'started', agentId: 'bbb', label: 'waiter' },
      { type: 'started', agentId: 'ccc', label: 'done but empty' },
      { type: 'result', agentId: 'ccc', result: null },
      { type: 'started', agentId: 'ddd', label: 'failed' },
      { type: 'failed', agentId: 'ddd' },
    ]),
  );
  fs.writeFileSync(
    path.join(run, 'agent-aaa.jsonl'),
    jsonl([assistant('Read', { file: 'x' }, '2026-01-01T00:00:00Z')]),
  );
  fs.writeFileSync(
    path.join(run, 'agent-bbb.jsonl'),
    jsonl([
      result('API Error: 429 rate limit', '2026-01-01T00:00:00Z'),
      assistant('Bash', { command: 'sleep 30; ls' }, '2026-01-01T00:02:00Z'),
    ]),
  );
  const old = Date.now() - 40 * 60000;
  fs.utimesSync(path.join(run, 'agent-aaa.jsonl'), old / 1000, old / 1000);
  return { tmp, run, projects: path.join(tmp, 'projects') };
}

test('waitingReason spots sleep loops, background shells and Monitor waits', () => {
  assert.match(String(waitingReason([assistant('Bash', { command: 'until [ -f x ]; do :; done' }, 't')])), /wait loop/);
  assert.equal(
    waitingReason([assistant('Bash', { command: 'ls', run_in_background: true }, 't')]),
    'waiting on background shell',
  );
  assert.equal(waitingReason([assistant('Monitor', {}, 't')]), 'waiting on Monitor');
  assert.equal(waitingReason([assistant('Read', {}, 't')]), null);
  assert.equal(waitingReason([]), null);
});

test('journalNulls flags null and empty results only', () => {
  const n = journalNulls([
    { type: 'started', agentId: 'a', label: 'A' },
    { type: 'result', agentId: 'a', result: {} },
    { type: 'result', agentId: 'b', result: { ok: 1 } },
    { type: 'result', agentId: 'c' },
  ]);
  assert.deepEqual(n, [{ code: 'NULL_RESULT', agentId: 'a', label: 'A' }]);
});

test('scanWorkflow flags stuck and waiting agents, nulls, failures and errors', t => {
  const fx = fixture();
  t.after(() => fs.rmSync(fx.tmp, { recursive: true, force: true }));
  const s = scanWorkflow(fx.run, Date.now(), 15);
  assert.equal(s.agents, 4);
  assert.equal(s.open, 2);
  assert.equal(s.failed, 1);
  const byId = Object.fromEntries(s.flagged.map(f => [f.agentId, f]));
  assert.equal(byId.aaa.code, 'STUCK');
  assert.ok(byId.aaa.idleMin >= 39);
  assert.equal(byId.bbb.code, 'WAITING');
  assert.equal(s.nulls.length, 1);
  assert.ok(s.errors['429'] >= 1);
  const lines = findingLines([s]);
  assert.equal(new Set(lines.map((l: { key: string }) => l.key)).size, lines.length, 'stable unique keys');
  assert.ok(lines.some((l: { text: string }) => l.text.startsWith('STUCK wf_test-1 stuck one')));
});

test('findWorkflowDirs finds recent wf_ folders only', t => {
  const fx = fixture();
  t.after(() => fs.rmSync(fx.tmp, { recursive: true, force: true }));
  assert.deepEqual(findWorkflowDirs(fx.projects, Date.now(), 48), [fx.run]);
  assert.deepEqual(findWorkflowDirs(fx.projects, Date.now() + 100 * 3600e3, 48), []);
  assert.deepEqual(findWorkflowDirs(path.join(fx.tmp, 'missing'), Date.now()), []);
});

test('runOnce writes report and log to the log dir, never elsewhere', t => {
  const fx = fixture();
  t.after(() => fs.rmSync(fx.tmp, { recursive: true, force: true }));
  const logDir = path.join(fx.tmp, 'data');
  const opts = parseArgs(['--once', '--root', fx.projects, '--log-dir', logDir]);
  const { report, summary } = runOnce(opts);
  assert.match(summary, /runs 1, open agents 2, failed 1/);
  assert.ok(fs.existsSync(path.join(logDir, 'report.json')));
  assert.ok(fs.readFileSync(path.join(logDir, 'watchdog.log'), 'utf8').includes('runs 1'));
  assert.ok(report.findings.length >= 3);
  assert.throws(() => parseArgs(['--minutes', '0']), /--minutes/);
});

test('watchdog CLI --once runs end to end and exits 0', t => {
  const fx = fixture();
  t.after(() => fs.rmSync(fx.tmp, { recursive: true, force: true }));
  const script = path.join(root, 'skills', 'find-stuck-workflows', 'scripts', 'workflow-watchdog.mjs');
  const r = spawnSync(
    process.execPath,
    [script, '--once', '--root', fx.projects, '--log-dir', path.join(fx.tmp, 'd')],
    {
      encoding: 'utf8',
      timeout: 30000,
    },
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /STUCK wf_test-1/);
  const bad = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 30000 });
  assert.equal(bad.status, 2);
});

test('watchdog CLI --tail (the monitor command) prints a new finding as a stdout line', async t => {
  const fx = fixture();
  const logDir = path.join(fx.tmp, 'tail-data');
  const script = path.join(root, 'skills', 'find-stuck-workflows', 'scripts', 'workflow-watchdog.mjs');
  const child = spawn(
    process.execPath,
    [script, '--tail', '--interval', '5', '--root', fx.projects, '--log-dir', logDir],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  t.after(() => {
    if (child.exitCode === null) child.kill();
    fs.rmSync(fx.tmp, { recursive: true, force: true });
  });
  const first = await new Promise<string>((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => reject(new Error(`no stdout line within 20 s; stderr: ${err}`)), 20000);
    child.stderr.on('data', d => {
      err += d;
    });
    child.stdout.on('data', d => {
      out += d;
      const nl = out.indexOf('\n');
      if (nl >= 0) {
        clearTimeout(timer);
        resolve(out.slice(0, nl));
      }
    });
    child.on('exit', code => {
      clearTimeout(timer);
      reject(new Error(`watchdog exited early with ${code}; stderr: ${err}`));
    });
  });
  assert.match(first, /STUCK wf_test-1/);
  child.kill();
  await new Promise(r => (child.exitCode === null ? child.once('exit', r) : r(null)));
  assert.ok(fs.readFileSync(path.join(logDir, 'watchdog.log'), 'utf8').includes('STUCK wf_test-1'));
});

test('agent-stalls finds the longest waits and the tool waited on', t => {
  const fx = fixture();
  t.after(() => fs.rmSync(fx.tmp, { recursive: true, force: true }));
  const files = agentFiles(path.join(fx.projects, 'proj', 'sess', 'subagents'));
  assert.equal(files.length, 2);
  const r = analyze(files);
  assert.equal(r.gaps[0].s, 120);
  assert.equal(r.byTool.user, 120);
  // The fixture has one tool result with "429" and no assistant-side API error.
  assert.deepEqual(r.errors, { '429': 1 });
  assert.equal(latestSubagentsDir(fx.projects), path.join(fx.projects, 'proj', 'sess', 'subagents'));
});
