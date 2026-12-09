// Structure tests: manifest, skills, monitors, hooks, evals, docs and the public-repo privacy rules.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { frontmatter, repoFiles, root } from './helpers.ts';

const readJson = (p: string) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

test('plugin.json has the required metadata', () => {
  const m = readJson('.claude-plugin/plugin.json');
  assert.equal(m.name, 'ak-parallel-workflows');
  assert.equal(m.version, '0.3.0');
  assert.equal(m.license, 'MIT');
  assert.equal(m.author.name, 'chirag127');
  assert.equal(m.repository, 'https://github.com/chirag127/parallel-workflows-agent-plugin');
  assert.ok(m.description.length > 20);
  assert.ok(Array.isArray(m.keywords) && m.keywords.length);
  assert.equal(m.engines['claude-code'], '>=2.1.331');
});

const skills = fs.readdirSync(path.join(root, 'skills'));

test('every skill has name and a one-line description under 200 characters', () => {
  assert.deepEqual(skills.sort(), ['fan-out-parallel-agents', 'find-stuck-workflows', 'run-big-task-fast']);
  for (const s of skills) {
    const fm = frontmatter(path.join(root, 'skills', s, 'SKILL.md'));
    assert.equal(fm.name, s);
    assert.ok(fm.description, `${s} has a description`);
    assert.ok(fm.description.length < 200, `${s} description is ${fm.description.length} chars`);
    assert.ok(!/[\r\n]/.test(fm.description), `${s} description is one line`);
  }
});

test('fan-out-parallel-agents description carries the trigger words', () => {
  const d = frontmatter(path.join(root, 'skills', 'fan-out-parallel-agents', 'SKILL.md')).description;
  for (const w of ['orchestrate', 'fanout', 'token-max']) assert.ok(d.includes(w), w);
});

test('every reference named in a skill exists', () => {
  for (const s of skills) {
    const text = fs.readFileSync(path.join(root, 'skills', s, 'SKILL.md'), 'utf8');
    for (const m of text.matchAll(/\$\{CLAUDE_SKILL_DIR\}\/([\w./-]+)/g)) {
      assert.ok(fs.existsSync(path.join(root, 'skills', s, m[1])), `${s}: ${m[1]}`);
    }
    for (const m of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g)) {
      assert.ok(fs.existsSync(path.join(root, m[1])), `${s}: ${m[1]}`);
    }
  }
});

test('agents, if any, have name and a short description', () => {
  const dir = path.join(root, 'agents');
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.md'))) {
    const fm = frontmatter(path.join(dir, f));
    assert.ok(fm.name && fm.description && fm.description.length < 300, f);
  }
});

test('hooks.json, if present, wraps hooks and every entry is async', () => {
  const p = path.join(root, 'hooks', 'hooks.json');
  if (!fs.existsSync(p)) return;
  const h = JSON.parse(fs.readFileSync(p, 'utf8'));
  assert.ok(h.hooks && typeof h.hooks === 'object');
  for (const groups of Object.values(h.hooks) as Array<Array<{ hooks: Array<{ async?: boolean }> }>>)
    for (const g of groups) for (const e of g.hooks) assert.equal(e.async, true);
});

test('monitors.json entries use only documented keys and start on the skill', () => {
  const mons = readJson('monitors/monitors.json');
  assert.ok(Array.isArray(mons) && mons.length === 1);
  for (const m of mons) {
    for (const k of Object.keys(m)) assert.ok(['name', 'command', 'description', 'when'].includes(k), k);
    assert.equal(m.when, 'on-skill-invoke:find-stuck-workflows');
    assert.doesNotMatch(m.command, /user_config/);
    assert.match(m.command, /CLAUDE_PLUGIN_DATA/);
    const script = m.command.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)/)[1];
    assert.ok(fs.existsSync(path.join(root, script)));
  }
});

test('evals have a prompt and at least one grader each', () => {
  const cases = fs.readdirSync(path.join(root, 'evals')).filter(c => c !== 'results');
  assert.ok(cases.length >= 2);
  for (const c of cases) {
    assert.ok(fs.existsSync(path.join(root, 'evals', c, 'prompt.md')), `${c}/prompt.md`);
    const graders = fs.readdirSync(path.join(root, 'evals', c, 'graders'));
    assert.ok(graders.length >= 1, c);
    for (const g of graders) assert.ok(frontmatter(path.join(root, 'evals', c, 'graders', g)).type, `${c}/${g} type`);
  }
});

test('required docs exist and okf/index.md has OKF frontmatter', () => {
  for (const f of ['README.md', 'LICENSE', 'CHANGELOG.md', 'AGENTS.md', '.gitignore', 'okf/index.md'])
    assert.ok(fs.existsSync(path.join(root, f)), f);
  const fm = frontmatter(path.join(root, 'okf', 'index.md'));
  for (const k of ['type', 'title', 'description', 'tags']) assert.ok(fm[k], k);
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /\/plugin marketplace add chirag127\/agent-plugins/);
  assert.match(readme, /\/plugin install ak-parallel-workflows@agent-plugins/);
  assert.match(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'), /MIT License[\s\S]*2026 Chirag Singhal/);
});

// Old plugin names may appear only in CHANGELOG.md, on its "renamed from" line.
const OLD_NAMES =
  /(?<![\w-])ak-(?:workflows|verify|okf|memory|reviewers|format|research|browser|code-intel|notebooks|ops|forge|delegate|prose|security|guard|red-team|git-and-github|jupyter-notebooks|harness-health)(?![\w-])/;

test('no old or removed plugin names outside the CHANGELOG renamed-from line', () => {
  for (const f of repoFiles()) {
    const rel = path.relative(root, f).split(path.sep).join('/');
    if (rel === 'tests/structure.test.ts') continue;
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      if (!OLD_NAMES.test(line)) continue;
      assert.ok(rel === 'CHANGELOG.md' && /renamed from/i.test(line), `${rel}: ${line.trim()}`);
    }
  }
});

test('no CLAUDE.md, settings.json or bin/ at the plugin root', () => {
  for (const f of ['CLAUDE.md', 'settings.json', 'bin']) assert.ok(!fs.existsSync(path.join(root, f)), f);
});

// Public repo: no private details. Only generic patterns live here; this file is scanned too.
const PUBLIC_PATTERNS = [
  /[A-Za-z]:[\\/]+Users[\\/]/,
  /https?:\/\/(?:127\.0\.0\.1|localhost):\d+/,
  /claude-(?:opus|sonnet|haiku)-\d+-\d+-\d{8}/,
];
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;

// Extra patterns come from a file outside Git: one regular expression per line, # for comments.
// Set PRIVATE_PATTERNS_FILE to its path. Without it, only the public patterns run.
function privatePatterns(): RegExp[] | null {
  const file = process.env.PRIVATE_PATTERNS_FILE;
  if (!file) return null;
  if (!fs.existsSync(file)) throw new Error(`PRIVATE_PATTERNS_FILE does not exist: ${file}`);
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'))
    .map(l => new RegExp(l, 'i'));
}

function scan(patterns: RegExp[]) {
  const extra = process.env.PRIVATE_PATTERNS_FILE ? path.resolve(process.env.PRIVATE_PATTERNS_FILE) : '';
  for (const f of repoFiles()) {
    if (path.resolve(f) === extra) continue;
    const text = fs.readFileSync(f, 'utf8');
    const rel = path.relative(root, f);
    for (const re of patterns) assert.doesNotMatch(text, re, `${rel} matches ${re}`);
  }
}

test('no personal paths, loopback URLs, dated model IDs or stray emails in any file', () => {
  scan(PUBLIC_PATTERNS);
  for (const f of repoFiles()) {
    const rel = path.relative(root, f);
    for (const m of fs.readFileSync(f, 'utf8').matchAll(EMAIL))
      assert.match(m[0], /users\.noreply\.github\.com$/, `${rel}: ${m[0]}`);
  }
});

test('no matches for the private denylist (PRIVATE_PATTERNS_FILE)', t => {
  const extra = privatePatterns();
  if (!extra) {
    t.skip('PRIVATE_PATTERNS_FILE not set');
    return;
  }
  assert.ok(extra.length > 0, 'PRIVATE_PATTERNS_FILE has no patterns');
  scan(extra);
});
