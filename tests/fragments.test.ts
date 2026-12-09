// Behavior tests for the inlined workflow fragments.
import assert from 'node:assert/strict';
import test from 'node:test';
import { type AgentOpts, loadFragments } from './helpers.ts';

test('akOpts maps roles to aliases, effort and stall windows', () => {
  const f = loadFragments({ agent: async () => 'ok' });
  assert.deepEqual(f.akOpts({ role: 'discover', label: 'a' }), { label: 'a', model: 'haiku' });
  assert.deepEqual(f.akOpts({ role: 'verify' }), { model: 'opus', effort: 'xhigh' });
  assert.deepEqual(f.akOpts({ role: 'judge', final: true }), { model: 'opus', effort: 'xhigh' });
  assert.equal(f.akOpts({ role: 'merge' }).model, undefined, 'merge inherits the session model');
  assert.equal(f.akOpts({ role: 'work' }).stallMs, 1200000);
  assert.equal(f.akOpts({ role: 'verify', effort: 'high' }).effort, 'high', 'explicit options win');
  assert.throws(() => f.akOpts({ role: 'nope' }), /unknown agent role/);
});

test('akConfigure accepts only aliases and rejects raw model IDs', () => {
  const f = loadFragments({ agent: async () => 'ok' });
  f.akConfigure({
    models: { discover: 'inherit', work: 'sonnet' },
    agentTypes: { verify: 'ak-build-and-test:verifier' },
  });
  assert.equal(f.akOpts({ role: 'discover' }).model, undefined);
  assert.equal(f.akOpts({ role: 'work' }).model, 'sonnet');
  assert.equal(f.akOpts({ role: 'verify' }).agentType, 'ak-build-and-test:verifier');
  assert.equal(f.akOpts({ role: 'verify' }).model, 'opus');
  f.akConfigure({ models: { verify: 'default', judge: 'inherit' } });
  assert.equal(f.akOpts({ role: 'verify' }).model, 'default', 'args.models overrides verify');
  assert.equal(f.akOpts({ role: 'judge' }).model, undefined, 'inherit drops the judge model');
  assert.throws(() => f.akConfigure({ models: { work: 'vendor-model-x-2025-01' } }), /use an alias/);
  assert.throws(() => f.akConfigure({ models: { boss: 'opus' } }), /unknown role/);
  assert.throws(() => f.akConfigure({ retries: 9 }), /retries must be an integer from 0 to 5/);
  f.akConfigure({ retries: '3' });
  assert.equal(f.akState.retries, 3);
});

test('akAgent retries a null, then succeeds, and tracks the contract fields', async () => {
  let n = 0;
  const seen: AgentOpts[] = [];
  const f = loadFragments({
    agent: async (_p: string, o?: AgentOpts) => {
      seen.push(o ?? {});
      n++;
      return n < 2
        ? null
        : { ok: true, open_questions: [{ question: 'Q?', recommended: 'A' }], rulings: ['Ruling: r'] };
    },
  });
  const r = await f.akAgent('do it', { label: 'w', role: 'discover' });
  assert.equal(r.ok, true);
  assert.equal(n, 2);
  assert.match(String(seen[1].label), /attempt 2\/3/);
  assert.equal(seen[1].model, 'haiku');
  assert.deepEqual(f.akQuestions().rulings, ['Ruling: r']);
  assert.equal(f.akState.failed.length, 0);
});

test('akAgent gives up after retries, records the failure, and never retries a throw', async () => {
  let n = 0;
  const f = loadFragments({
    agent: async () => {
      n++;
      return null;
    },
  });
  assert.equal(await f.akAgent('x', { label: 'nul' }), null);
  assert.equal(n, 3);
  assert.equal(f.akState.failed[0].label, 'nul');
  let t = 0;
  const g = loadFragments({
    agent: async () => {
      t++;
      throw new Error('schema bad');
    },
  });
  assert.equal(await g.akAgent('x', { label: 'boom' }), null);
  assert.equal(t, 1);
  assert.match(g.akState.failed[0].reason, /threw: schema bad/);
});

test('akAgent circuit breaker stops retries after a null streak', async () => {
  let n = 0;
  const f = loadFragments({
    agent: async () => {
      n++;
      return null;
    },
  });
  f.akState.breaker = 2;
  await f.akAgent('a', { label: 'a' });
  const before = n;
  await f.akAgent('b', { label: 'b' });
  assert.equal(n - before, 1, 'second call makes one attempt only');
  assert.match(f.akState.failed[1].reason, /circuit breaker/);
});

test('akAgent respects the reserved seats', async () => {
  const f = loadFragments({ agent: async () => 'ok' });
  f.akState.reserve = 10;
  f.akState.used = f.AK_CAP - 10;
  assert.equal(await f.akAgent('x', { label: 'late' }), null);
  assert.equal(await f.akAgent('x', { label: 'final', final: true }), 'ok');
});

test('akDedupe dedups across rounds against everything seen', () => {
  const f = loadFragments({ agent: async () => 'ok' });
  const seen = new Set<string>();
  assert.deepEqual(f.akDedupe(['A', 'a ', 'B'], null, seen), ['A', 'B']);
  assert.deepEqual(f.akDedupe(['b', 'C'], null, seen), ['C']);
  assert.deepEqual(
    f.akGroup([{ f: 'x' }, { f: 'y' }, { f: 'x' }], (i: { f: string }) => i.f).map((g: { key: string }) => g.key),
    ['x', 'y'],
  );
  assert.throws(() => f.akStrings('lenses', [], 5), /non-empty array/);
  assert.throws(() => f.akText('task', ' '), /required/);
});

test('akContract adds required open_questions and rulings; akCollect dedupes', () => {
  const f = loadFragments({ agent: async () => 'ok' });
  const s = f.akSchema({ a: { type: 'string' } });
  assert.deepEqual(s.required, ['a', 'open_questions', 'rulings']);
  assert.ok(s.properties.open_questions);
  const c = f.akCollect([
    { open_questions: [{ question: 'Use X?', recommended: 'yes' }], rulings: ['Ruling: a'] },
    null,
    { open_questions: [{ question: 'use  x?', recommended: 'no' }], rulings: ['ruling: A'] },
  ]);
  assert.equal(c.open_questions.length, 1);
  assert.equal(c.rulings.length, 1);
  const brief = f.akBrief('Do the task.');
  assert.match(brief, /Ruling: <decision> - <why> - <cost if wrong>/);
  assert.match(brief, /Agent tool/);
  assert.doesNotMatch(f.akBrief('x', false), /Agent tool/);
});

test('akTreeMerge keeps batches at 60,000 then 15,000 characters and stops after 4 levels', async () => {
  const sizes: Array<{ level: number; len: number }> = [];
  const f = loadFragments({ agent: async () => 'ok' });
  const merge = async (text: string, m: { level: number; maxOut: number }) => {
    sizes.push({ level: m.level, len: text.length });
    return 'm'.repeat(Math.min(m.maxOut, 3000));
  };
  const parts = Array.from({ length: 60 }, (_, i) => `${i}:${'x'.repeat(9000)}`);
  const r = await f.akTreeMerge(parts, merge);
  assert.equal(r.complete, true);
  assert.ok(r.levels <= 4);
  for (const s of sizes) assert.ok(s.len <= (s.level === 1 ? 60000 : 15000), `level ${s.level} batch ${s.len}`);
  assert.ok(sizes.some(s => s.level === 1));
});

test('akTreeMerge splits one huge part and keeps inputs of a failed merge', async () => {
  const f = loadFragments({ agent: async () => 'ok' });
  const lens: number[] = [];
  const r = await f.akTreeMerge(
    [`${'line\n'.repeat(40000)}`],
    async (t: string) => {
      lens.push(t.length);
      return null;
    },
    { levels: 2 },
  );
  assert.equal(r.complete, false);
  assert.ok(r.failed.length > 0);
  assert.ok(lens.every(l => l <= 60000));
});

test('akDigest joins small inputs without any agent call', async () => {
  let calls = 0;
  const f = loadFragments({
    agent: async () => {
      calls++;
      return 'merged';
    },
  });
  const small = await f.akDigest(['a', 'b'], 'goal', 'lbl');
  assert.equal(small.merged, false);
  assert.equal(calls, 0);
  const big = await f.akDigest(
    Array.from({ length: 10 }, () => 'y'.repeat(10000)),
    'goal',
    'lbl',
  );
  assert.equal(big.merged, true);
  assert.ok(calls > 0);
});

test('akTreeMerge with failing merges caps the text and returns the rest apart', async () => {
  const f = loadFragments({ agent: async () => 'ok' });
  const parts = Array.from({ length: 24 }, (_, i) => `${i}:${'z'.repeat(10000)}`);
  const r = await f.akTreeMerge(parts, async () => null);
  assert.equal(r.complete, false);
  assert.ok(r.text.length <= 30000, `text is ${r.text.length} chars`);
  assert.ok(r.rest.length > 0, 'unmerged parts are returned apart');
  const kept = r.text.length + r.rest.reduce((n: number, p: string) => n + p.length, 0);
  assert.ok(kept >= parts.join('').length, 'no content is lost');
  const capped = await f.akTreeMerge(parts, async () => null, { maxText: 15000 });
  assert.ok(capped.text.length <= 15000);
});

test('akDigest stays bounded when every merge agent fails', async () => {
  let calls = 0;
  const logs: string[] = [];
  const f = loadFragments({
    agent: async () => {
      calls++;
      return null;
    },
    logs,
  });
  const d = await f.akDigest(
    Array.from({ length: 24 }, (_, i) => `${i}:${'q'.repeat(10000)}`),
    'goal',
    'lbl',
  );
  assert.ok(calls > 0);
  assert.equal(d.complete, false);
  assert.ok(d.text.length <= 30000, `digest is ${d.text.length} chars`);
  assert.ok(d.rest.length > 0);
  assert.match(f.akDigestNote(d), /Digest incomplete/);
  assert.equal(f.akDigestNote({ complete: true, rest: [] }), '');
  assert.ok(logs.some(l => /returning \d+ unmerged part/.test(l)));
});

test('akFailedNote lists failed calls and stays bounded', async () => {
  const f = loadFragments({ agent: async () => null });
  assert.equal(f.akFailedNote(), 'Failed agent calls: none.');
  f.akState.retries = 0;
  for (let i = 0; i < 3; i++) await f.akAgent('x', { label: `lost ${i}` });
  assert.match(f.akFailedNote(), /Failed agent calls \(3\): lost 0: null/);
  assert.ok(f.akFailedNote(20).length < 80);
});
