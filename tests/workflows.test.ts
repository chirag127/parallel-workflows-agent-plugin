// Structure and behavior tests for the six workflow scripts, run against a fake runtime.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { inline } from '../scripts/inline-fragments.ts';
import { type AgentOpts, type Call, root, runWorkflow, WORKFLOWS } from './helpers.ts';

const read = (n: string) => fs.readFileSync(path.join(root, 'workflows', `${n}.js`), 'utf8').replace(/\r\n/g, '\n');
const ALIASES = new Set(['default', 'opus', 'sonnet', 'haiku']);

for (const name of WORKFLOWS) {
  test(`${name}: meta is the first statement, a pure literal, and matches the file name`, () => {
    const src = read(name);
    assert.ok(src.startsWith('export const meta = {'), 'meta must come first');
    const meta = src.slice(0, src.indexOf('\n};\n') + 3);
    assert.doesNotMatch(meta, /\$\{|\.\.\.|\w\(/, 'meta must be a plain literal');
    assert.match(meta, new RegExp(`name: '${name}'`));
    assert.match(meta, /description:/);
    const titles = [...meta.matchAll(/title: '([^']+)'/g)].map(m => m[1]);
    const used = [...new Set([...src.matchAll(/phase\('([^']+)'\)/g)].map(m => m[1]))];
    for (const t of used) assert.ok(titles.includes(t), `phase('${t}') has a meta.phases entry`);
    // Phase entries may carry only title and detail, and meta has no model key. The public
    // workflows page documents title; detail follows the existing token-max.js scripts, and
    // `claude plugin validate` accepts both.
    for (const p of meta.matchAll(/\{\s*title:[^}]*\}/g)) {
      const keys = [...p[0].matchAll(/(\w+):/g)].map(m => m[1]);
      for (const k of keys) assert.ok(['title', 'detail'].includes(k), `phase key ${k} is not documented`);
    }
    assert.doesNotMatch(meta, /\bmodel:/, 'meta carries no model key');
  });

  test(`${name}: no import(), Date.now(), Math.random() or argless new Date()`, () => {
    const src = read(name);
    assert.doesNotMatch(src, /\bimport\s*\(|Date\.now\(|Math\.random\(|new Date\(\)/);
  });

  test(`${name}: generated fragment block is up to date`, () => {
    const src = read(name).replace(/\r\n/g, '\n');
    assert.equal(inline(src), src, 'run npm run inline');
  });
}

function checkCalls(calls: Call[]) {
  assert.ok(calls.length > 0);
  for (const c of calls) {
    if (c.opts.model) assert.ok(ALIASES.has(c.opts.model), `alias only: ${c.opts.model}`);
    if (c.opts.schema) {
      assert.ok(c.opts.schema.required?.includes('open_questions'), `${c.opts.label} schema has open_questions`);
      assert.ok(c.opts.schema.required?.includes('rulings'), `${c.opts.label} schema has rulings`);
    }
    assert.ok(!('role' in c.opts) && !('final' in c.opts), 'internal options never reach agent()');
  }
  for (const c of calls.filter(x => x.opts.phase === 'Verify')) assert.equal(c.opts.effort, 'xhigh');
}

function hasContract(result: { open_questions?: unknown; rulings?: unknown }) {
  assert.ok(Array.isArray(result.open_questions));
  assert.ok(Array.isArray(result.rulings));
}

test('token-max: items mode confirms items and returns the contract', async () => {
  const { result, calls } = await runWorkflow('token-max', { task: 'check things', items: ['a', 'b'] });
  checkCalls(calls);
  assert.equal(result.mode, 'items');
  assert.deepEqual(result.counts, { confirmed: 2 });
  hasContract(result);
  assert.ok(calls.some(c => c.opts.phase === 'Work' && c.opts.stallMs === 1200000));
});

test('token-max: discovery mode uses haiku finders and stops after dry rounds', async () => {
  const { result, calls } = await runWorkflow('token-max', { task: 'find things' });
  checkCalls(calls);
  assert.equal(result.mode, 'discover');
  assert.equal(result.stopReason, '1 dry rounds');
  assert.ok(calls.filter(c => c.opts.phase === 'Discover').every(c => c.opts.model === 'haiku'));
});

test('token-max: fast mode is the default, thorough mode is opt-in', async () => {
  const fast = await runWorkflow('token-max', { task: 't', items: ['a'] });
  assert.equal(fast.calls.filter(c => c.opts.phase === 'Verify').length, 1, 'one skeptic by default');
  assert.equal(fast.calls.filter(c => c.opts.phase === 'Critic').length, 3, 'one critic pass, one per lens');
  const thorough = { skeptics: 3, fixRounds: 2, criticRounds: 2, rounds: 2 };
  const items = await runWorkflow('token-max', { task: 't', items: ['a'], ...thorough });
  assert.equal(items.calls.filter(c => c.opts.phase === 'Verify').length, 3, 'three skeptics in thorough mode');
  assert.equal(items.result.results[0].seats, 3);
  const discover = await runWorkflow('token-max', { task: 'find things', ...thorough });
  assert.equal(discover.result.stopReason, '2 dry rounds');
});

test('token-max: refuted items are dropped by skeptic majority and logged', async () => {
  const { result, logs } = await runWorkflow('token-max', { task: 't', items: ['bad'], fixRounds: 0 }, o =>
    o.phase === 'Verify' ? { refuted: true, reason: 'wrong', issues: [], open_questions: [], rulings: [] } : undefined,
  );
  assert.equal(result.results[0].status, 'refuted');
  assert.ok(logs.some(l => /dropped by skeptic majority/.test(l)));
});

// Seat votes for 3 skeptics: 'hold' (refuted=false), 'refute' (refuted=true), or null (failed call).
type Vote = 'hold' | 'refute' | null;
const seatOf = (label: unknown) => Number(String(label).match(/(\d+)\.(\d+)/)?.[2] ?? 0);
const voteFor = (votes: Vote[], label: unknown, extra: Record<string, unknown> = {}) => {
  const v = votes[seatOf(label) - 1];
  if (v === null) return null;
  return Object.assign(
    { refuted: v === 'refute', reason: v, issues: v === 'refute' ? ['wrong'] : [], open_questions: [], rulings: [] },
    extra,
  );
};

test('token-max: a split vote with a null skeptic is unverified, not refuted', async () => {
  const args = { task: 't', items: ['x'], skeptics: 3, fixRounds: 0, retries: 0 };
  const { result, logs } = await runWorkflow('token-max', args, o =>
    o.phase === 'Verify' ? voteFor(['hold', 'refute', null], o.label) : undefined,
  );
  assert.equal(result.results[0].status, 'unverified');
  assert.equal(result.results[0].refuted, 1);
  assert.ok(!logs.some(l => /dropped by skeptic majority/.test(l)), 'one refute of three seats is no majority');
  assert.ok(logs.some(l => /split vote \(1 held, 1 refuted, 1 failed\)/.test(l)));
});

test('token-max: a refute majority still refutes when one skeptic is null', async () => {
  const args = { task: 't', items: ['x'], skeptics: 3, fixRounds: 0, retries: 0 };
  const { result, logs } = await runWorkflow('token-max', args, o =>
    o.phase === 'Verify' ? voteFor(['refute', 'refute', null], o.label) : undefined,
  );
  assert.equal(result.results[0].status, 'refuted');
  assert.ok(logs.some(l => /dropped by skeptic majority \(2\/3 refuted\)/.test(l)));
});

test('token-max: invalid args throw instead of falling back', async () => {
  await assert.rejects(runWorkflow('token-max', {}), /args.task/);
  await assert.rejects(runWorkflow('token-max', { task: 't', skeptics: 0 }), /skeptics/);
  await assert.rejects(runWorkflow('token-max', { task: 't', models: { work: 'gpt-x' } }), /alias/);
});

test('review-diff: confirms findings with skeptics and ranks them', async () => {
  const finding = {
    key: 'a.ts:3:null',
    file: 'a.ts',
    line: 3,
    severity: 'P1',
    summary: 'null deref',
    evidence: 'a.ts:3',
    fix: 'guard',
  };
  const { result, calls } = await runWorkflow('review-diff', { files: ['a.ts', 'b.ts'] }, (o: AgentOpts) =>
    o.phase === 'Review' && String(o.label).includes('a.ts')
      ? { findings: [finding, finding], open_questions: [], rulings: [] }
      : undefined,
  );
  checkCalls(calls);
  assert.equal(result.confirmed.length, 1, 'exact duplicates are merged in code');
  assert.equal(calls.filter(c => c.opts.phase === 'Verify').length, 3);
  hasContract(result);
});

const P1 = { key: 'a.ts:3:x', file: 'a.ts', line: 3, severity: 'P1', summary: 's', evidence: 'e', fix: 'f' };
const reviewVotes = (votes: Vote[]) =>
  runWorkflow('review-diff', { files: ['a.ts'], retries: 0 }, (o: AgentOpts) => {
    if (o.phase === 'Review') return { findings: [P1], open_questions: [], rulings: [] };
    if (o.phase === 'Verify') return voteFor(votes, o.label, { severity: 'P1' });
    return undefined;
  });

test('review-diff: a split vote with a null skeptic is unverified, not dropped', async () => {
  const { result, logs } = await reviewVotes(['hold', 'refute', null]);
  assert.equal(result.confirmed.length, 0);
  assert.equal(result.droppedCount, 0);
  assert.equal(result.unverified.length, 1);
  assert.equal(result.unverified[0].key, P1.key);
  assert.ok(logs.some(l => /unverified \(split vote: 1 held, 1 refuted, 1 failed\)/.test(l)));
});

test('review-diff: majorities still confirm and drop', async () => {
  const held = await reviewVotes(['hold', 'hold', 'refute']);
  assert.equal(held.result.confirmed.length, 1);
  const refuted = await reviewVotes(['refute', 'refute', null]);
  assert.equal(refuted.result.droppedCount, 1);
  assert.equal(refuted.result.unverified.length, 0);
  const quorumless = await reviewVotes(['hold', null, null]);
  assert.equal(quorumless.result.unverified.length, 1);
});

test('review-diff: no changed files returns early', async () => {
  const { result } = await runWorkflow('review-diff', undefined);
  assert.equal(result.files.length, 0);
  assert.equal(result.report.verdict, 'approve');
});

test('audit-repo: discovery loop ends dry and returns the contract', async () => {
  const { result, calls } = await runWorkflow('audit-repo', { question: 'missing auth checks' });
  checkCalls(calls);
  assert.equal(result.targets.length, 0);
  hasContract(result);
  const r2 = await runWorkflow('audit-repo', { question: 'q', paths: ['src/a.ts', 'src/a.ts'] });
  checkCalls(r2.calls);
  assert.deepEqual(r2.result.targets, ['src/a.ts']);
});

const HIGH = { key: 'x.ts:1:k', location: 'x.ts:1', severity: 'high', claim: 'c', evidence: 'e', remediation: 'r' };
const auditVotes = (votes: Vote[]) =>
  runWorkflow('audit-repo', { question: 'q', paths: ['x.ts'], retries: 0 }, (o: AgentOpts) => {
    if (o.phase === 'Audit') return { findings: [HIGH], open_questions: [], rulings: [] };
    if (o.phase === 'Verify') return voteFor(votes, o.label);
    return undefined;
  });

test('audit-repo: a split vote with a null skeptic is unverified, not dropped', async () => {
  const { result } = await auditVotes(['hold', 'refute', null]);
  assert.equal(result.confirmed.length, 0);
  assert.equal(result.droppedCount, 0);
  assert.equal(result.unverified.length, 1);
  const held = await auditVotes(['hold', 'hold', null]);
  assert.equal(held.result.confirmed.length, 1);
  const refuted = await auditVotes(['refute', 'refute', 'hold']);
  assert.equal(refuted.result.droppedCount, 1);
  assert.equal(refuted.result.unverified.length, 0);
});

test('audit-repo: every scope finder failing throws instead of reporting nothing found', async () => {
  await assert.rejects(
    runWorkflow('audit-repo', { question: 'q', retries: 0 }, o => (o.phase === 'Scope' ? null : undefined)),
    /scope discovery failed/,
  );
});

test('audit-repo: a scope search cut short by failures lists them as gaps', async () => {
  let rounds = 0;
  const { result } = await runWorkflow('audit-repo', { question: 'q', retries: 0, rounds: 3 }, o => {
    if (o.phase !== 'Scope') return undefined;
    if (String(o.label).startsWith('scope r1 ')) rounds = 1;
    return String(o.label).startsWith('scope r1 ') ? { targets: [], open_questions: [], rulings: [] } : null;
  });
  assert.equal(rounds, 1);
  assert.equal(result.targets.length, 0);
  assert.equal(result.scopeIncomplete, true);
  assert.match(result.report.summary, /incomplete/);
  assert.ok(result.report.gaps.some((g: string) => /Scope search incomplete/.test(g)));
  assert.equal(result.report.gaps.filter((g: string) => /Failed scope call/.test(g)).length, 4);
});

test('merge agents carry no schema and no contract, as documented', async () => {
  const files = Array.from({ length: 12 }, (_, i) => `f${i}.ts`);
  const { calls } = await runWorkflow('review-diff', { files, skeptics: 1 }, o => {
    if (o.phase === 'Review') {
      const file = String(o.label).split(': ')[1];
      const f = {
        key: `${file}:1:k`,
        file,
        line: 1,
        severity: 'P2',
        summary: 'y'.repeat(8000),
        evidence: 'e',
        fix: 'f',
      };
      return { findings: [f], open_questions: [], rulings: [] };
    }
    if (o.phase === 'Merge') return 'merged note';
    return undefined;
  });
  const merges = calls.filter(c => c.opts.phase === 'Merge');
  assert.ok(merges.length > 0);
  for (const m of merges) {
    assert.equal(m.opts.schema, undefined);
    assert.match(m.prompt, /Return only the note/);
  }
  const docs = ['README.md', 'okf/index.md'].map(f => fs.readFileSync(path.join(root, f), 'utf8'));
  for (const d of docs) assert.match(d, /[Mm]erge agents return plain text/);
});

test('fix-until-green: stops when green', async () => {
  let checks = 0;
  const { result, calls } = await runWorkflow('fix-until-green', { check: 'npm test' }, o => {
    if (o.phase === 'Check') {
      checks++;
      return checks < 2
        ? {
            passed: false,
            exitCode: 1,
            tail: 'fail',
            failures: [{ key: 'k', file: 'a.ts', message: 'boom' }],
            open_questions: [],
            rulings: [],
          }
        : { passed: true, exitCode: 0, tail: 'ok', failures: [], open_questions: [], rulings: [] };
    }
    if (o.phase === 'Verify')
      return { green: true, weakenedTests: false, evidence: 'ok', issues: [], open_questions: [], rulings: [] };
    return undefined;
  });
  checkCalls(calls);
  assert.equal(result.stopReason, 'green');
  assert.equal(result.passed, true);
  assert.ok(calls.some(c => c.opts.phase === 'Fix' && String(c.prompt).includes('You own ONLY this file: a.ts')));
});

test('fix-until-green: stops after rounds without progress', async () => {
  const { result } = await runWorkflow('fix-until-green', { check: 'npm test', staleLimit: 2 });
  assert.match(result.stopReason, /without progress/);
  assert.equal(result.passed, false);
});

test('research-fanout: verifies claims and keeps refuted ones out', async () => {
  const claim = { key: 'c1', claim: 'X is true', source: 'https://example.com', quote: 'X', confidence: 'LIKELY' };
  const { result, calls } = await runWorkflow('research-fanout', { question: 'Is X true?', angles: ['docs'] }, o => {
    if (o.phase === 'Investigate') return { claims: [claim], summary: 's', open_questions: [], rulings: [] };
    if (o.phase === 'Verify') return { status: 'refuted', reason: 'no', source: 's', open_questions: [], rulings: [] };
    return undefined;
  });
  checkCalls(calls);
  assert.equal(result.refutedCount, 1);
  assert.equal(result.confirmedCount, 0);
  hasContract(result);
});

test('research-fanout: a failed plan throws', async () => {
  await assert.rejects(runWorkflow('research-fanout', { question: 'q' }), /failed to plan angles/);
});

test('cleanse: dry run records a ruling and never edits', async () => {
  const item = { key: 'a.ts:1:f', category: 'dead-code', file: 'a.ts', line: 1, symbol: 'f', reason: 'unused' };
  const respond = (o: AgentOpts) => {
    if (o.phase === 'Scan') return { items: [item], open_questions: [], rulings: [] };
    if (o.phase === 'Verify') return { safe: true, reason: 'no refs', open_questions: [], rulings: [] };
    return undefined;
  };
  const dry = await runWorkflow('cleanse', {}, respond);
  checkCalls(dry.calls);
  assert.equal(dry.result.confirmed.length, 1);
  assert.equal(dry.calls.filter(c => c.opts.phase === 'Clean').length, 0);
  assert.ok(dry.result.rulings.some((r: string) => r.startsWith('Ruling: dry-run')));
  const wet = await runWorkflow('cleanse', { apply: true, check: 'npm test' }, respond);
  assert.equal(wet.calls.filter(c => c.opts.phase === 'Clean').length, 1);
  assert.equal(wet.calls.filter(c => c.opts.phase === 'Check').length, 1);
});

test('fix-until-green: a null final verifier never reports passed', async () => {
  const { result, logs } = await runWorkflow('fix-until-green', { check: 'npm test', retries: 0 }, o => {
    if (o.phase === 'Check')
      return { passed: true, exitCode: 0, tail: 'ok', failures: [], open_questions: [], rulings: [] };
    if (o.phase === 'Verify') return null;
    return undefined;
  });
  assert.equal(result.stopReason, 'green');
  assert.equal(result.verification, null);
  assert.equal(result.verified, false);
  assert.equal(result.lastCheckPassed, true);
  assert.equal(result.passed, false);
  assert.ok(result.failedCalls.some((f: { label: string }) => f.label === 'verify green'));
  assert.ok(logs.some(l => /unverified/.test(l)));
});

test('review-diff: a failed reviewer is reported and blocks approve', async () => {
  const synth: string[] = [];
  const { result } = await runWorkflow('review-diff', { files: ['a.ts', 'b.ts'], retries: 0 }, (o, prompt) => {
    if (o.phase === 'Review' && String(o.label).includes('b.ts')) return null;
    if (o.phase === 'Synthesize') {
      synth.push(prompt);
      return { verdict: 'approve', summary: 's', ranked: [], open_questions: [], rulings: [] };
    }
    return undefined;
  });
  assert.deepEqual(result.unreviewed, ['b.ts']);
  assert.equal(result.approveBlocked, true);
  assert.equal(result.report.verdict, 'comment');
  assert.equal(synth.length, 1);
  assert.match(synth[0], /Unreviewed files \(1, review agent failed\): \["b\.ts"\]/);
  assert.match(synth[0], /Failed agent calls \(1\)/);
  assert.match(synth[0], /Never approve when any file is unreviewed/);
});

test('review-diff: failing merges keep the synthesis prompt bounded', async () => {
  const files = Array.from({ length: 24 }, (_, i) => `f${i}.ts`);
  const synth: string[] = [];
  const { result } = await runWorkflow('review-diff', { files, skeptics: 1, retries: 0 }, (o, prompt) => {
    if (o.phase === 'Review') {
      const file = String(o.label).split(': ')[1];
      const f = {
        key: `${file}:1:big`,
        file,
        line: 1,
        severity: 'P2',
        summary: 'y'.repeat(10000),
        evidence: 'e',
        fix: 'f',
      };
      return { findings: [f], open_questions: [], rulings: [] };
    }
    if (o.phase === 'Merge') return null;
    if (o.phase === 'Synthesize') {
      synth.push(prompt);
      return { verdict: 'comment', summary: 's', ranked: [], open_questions: [], rulings: [] };
    }
    return undefined;
  });
  assert.equal(result.confirmed.length, 24);
  assert.equal(synth.length, 1);
  assert.ok(synth[0].length < 45000, `synthesis prompt is ${synth[0].length} chars`);
  assert.match(synth[0], /Digest incomplete/);
  assert.ok(result.unmerged.length > 0, 'unmerged parts are returned, not dropped');
});

test('audit-repo and research-fanout: failed workers reach the synthesis prompt', async () => {
  const audit: string[] = [];
  const a = await runWorkflow('audit-repo', { question: 'q', paths: ['x.ts', 'y.ts'], retries: 0 }, (o, prompt) => {
    if (o.phase === 'Audit' && String(o.label).includes('y.ts')) return null;
    if (o.phase === 'Synthesize') audit.push(prompt);
    return undefined;
  });
  assert.deepEqual(a.result.unaudited, ['y.ts']);
  assert.match(audit[0], /Unaudited targets \(1, audit agent failed\): \["y\.ts"\]/);
  assert.match(audit[0], /Failed agent calls \(1\)/);
  const research: string[] = [];
  const r = await runWorkflow('research-fanout', { question: 'q', angles: ['one', 'two'], retries: 0 }, (o, prompt) => {
    if (o.phase === 'Investigate' && String(o.label).includes('two')) return null;
    if (o.phase === 'Synthesize') research.push(prompt);
    return undefined;
  });
  assert.deepEqual(r.result.failedAngles, ['two']);
  assert.match(research[0], /Uninvestigated angles \(1, agent failed\): \["two"\]/);
});

test('verify and judge stages run on opus by default and honor args.models', async () => {
  const { calls } = await runWorkflow('research-fanout', { question: 'q', angles: ['a'] }, o =>
    o.phase === 'Investigate'
      ? {
          claims: [{ key: 'k', claim: 'c', source: 's', quote: 'q', confidence: 'LIKELY' }],
          summary: 's',
          open_questions: [],
          rulings: [],
        }
      : undefined,
  );
  const vj = calls.filter(c => c.opts.phase === 'Verify' || c.opts.phase === 'Synthesize');
  assert.ok(vj.length >= 2);
  for (const c of vj) assert.equal(c.opts.model, 'opus', `${c.opts.label}`);
  const o = await runWorkflow('research-fanout', { question: 'q', angles: ['a'], models: { judge: 'default' } });
  assert.equal(o.calls.find(c => c.opts.phase === 'Synthesize')?.opts.model, 'default');
});
