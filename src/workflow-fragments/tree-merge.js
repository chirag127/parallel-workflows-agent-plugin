// ak-parallel-workflows fragment: tree-merge.
// Never pass all results to one merge or synthesis agent. Agents given 160,000 to 1,000,000
// characters made no progress for hours. Merge in batches of about 60,000 characters, then
// about 15,000 at later levels, and stop after 4 levels.
const AK_MERGE_FIRST = 60000;
const AK_MERGE_LATER = 15000;
const AK_MERGE_LEVELS = 4;
// Most characters a digest passes on when merges fail. The rest is returned apart, never dropped.
const AK_DIGEST_MAX = 30000;
const AK_SEP = '\n\n-----\n\n';

// Splits one long string into pieces of at most max characters, at a line break when one is near.
function akSplitLong(s, max) {
  if (s.length <= max) return [s];
  const out = [];
  let i = 0;
  while (i < s.length) {
    let end = Math.min(i + max, s.length);
    if (end < s.length) {
      const nl = s.lastIndexOf('\n', end - 1);
      if (nl > i + max / 2) end = nl + 1;
    }
    out.push(s.slice(i, end));
    i = end;
  }
  return out;
}

// Packs strings into batches of at most max characters. Split long parts with akSplitLong
// first, so no batch is ever over max.
function akChunk(parts, max) {
  const batches = [];
  let cur = [];
  let size = 0;
  for (const p of parts) {
    const add = (cur.length ? AK_SEP.length : 0) + p.length;
    if (cur.length && size + add > max) {
      batches.push(cur);
      cur = [];
      size = 0;
    }
    size += (cur.length ? AK_SEP.length : 0) + p.length;
    cur.push(p);
  }
  if (cur.length) batches.push(cur);
  return batches;
}

// Keeps parts in order up to max characters. Returns {text, rest}; rest holds every part that
// did not fit, so callers can return it beside the report instead of losing it.
function akCapText(parts, max) {
  const lim = max ?? AK_DIGEST_MAX;
  const keep = [];
  const rest = [];
  let size = 0;
  for (const p of (parts || []).flatMap(x => akSplitLong(x, lim))) {
    const add = (keep.length ? AK_SEP.length : 0) + p.length;
    if (!rest.length && size + add <= lim) {
      keep.push(p);
      size += add;
    } else rest.push(p);
  }
  return { text: keep.join(AK_SEP), rest };
}

// merge(text, {level, index, of, maxOut}) returns a string or null. A failed merge keeps its
// inputs for the next level. Returns {text, rest, levels, history, failed, complete}. When
// merges fail, text is capped at opt.maxText (default AK_DIGEST_MAX) and rest holds the remainder.
async function akTreeMerge(parts, merge, o) {
  const opt = o || {};
  const first = opt.first ?? AK_MERGE_FIRST;
  const later = opt.later ?? AK_MERGE_LATER;
  const levels = opt.levels ?? AK_MERGE_LEVELS;
  const maxOut = opt.maxOut ?? Math.floor(later / 3);
  let cur = (parts || []).filter(p => typeof p === 'string' && p.trim());
  const history = [];
  const failed = [];
  if (!cur.length) return { text: '', rest: [], levels: 0, history, failed, complete: true };
  if (cur.length === 1 && cur[0].length <= first) {
    return { text: cur[0], rest: [], levels: 0, history, failed, complete: true };
  }
  for (let level = 1; level <= levels; level++) {
    const cap = level === 1 ? first : later;
    cur = cur.flatMap(p => akSplitLong(p, cap));
    const batches = akChunk(cur, cap);
    const outs = await parallel(
      batches.map(
        (b, index) => () =>
          b.length === 1 && b[0].length <= maxOut
            ? Promise.resolve(b[0])
            : merge(b.join(AK_SEP), { level, index, of: batches.length, maxOut }),
      ),
    );
    const next = [];
    outs.forEach((r, i) => {
      if (typeof r === 'string' && r.trim()) next.push(r);
      else {
        failed.push({ level, index: i });
        next.push(...batches[i]);
      }
    });
    const biggest = Math.max(...batches.map(b => b.join(AK_SEP).length));
    history.push({ level, inputs: cur.length, batches: batches.length, outputs: next.length, biggestBatch: biggest });
    log(
      `tree-merge level ${level}: ${cur.length} part(s) in ${batches.length} batch(es), biggest ${biggest} chars, ${next.length} left`,
    );
    cur = next;
    if (cur.length === 1 && cur[0].length <= later) {
      return { text: cur[0], rest: [], levels: level, history, failed, complete: true };
    }
  }
  const capped = akCapText(cur, opt.maxText ?? AK_DIGEST_MAX);
  log(
    `tree-merge: ${cur.length} part(s) left after ${levels} levels; passing on ${capped.text.length} chars ` +
      `and returning ${capped.rest.length} unmerged part(s) apart`,
  );
  return { text: capped.text, rest: capped.rest, levels, history, failed, complete: false };
}

// A merge function built on akAgent when the retry-null fragment is present, else on agent().
// extra adds agent options, such as {final: true} or a phase.
// Exception to the open_questions contract: merge agents return plain text, have no schema,
// and carry no contract. They only compact notes and make no decisions. Questions and rulings
// come from the structured workers whose notes they merge.
function akMergeAgent(goal, label, extra) {
  const useAk = typeof akAgent === 'function';
  return (text, m) => {
    const opts = Object.assign({ label: `${label} L${m.level} ${m.index + 1}/${m.of}`, phase: 'Merge' }, extra || {});
    const prompt =
      `${goal}\n\nMerge the notes below into one compact note of at most ${m.maxOut} characters. ` +
      'Keep every distinct item with its key, status, location and source, in short fields. ' +
      'Drop repetition. Return only the note.\n\n' +
      `Notes:\n${text}`;
    if (useAk) return akAgent(prompt, Object.assign({ role: 'merge' }, opts));
    const plain = {};
    for (const k of Object.keys(opts)) if (k !== 'final' && k !== 'role') plain[k] = opts[k];
    return agent(prompt, plain);
  };
}

// Joins parts when they fit in one first-level batch, else tree-merges them.
// Returns {text, merged, complete, rest}. text stays bounded even when merges fail.
async function akDigest(parts, goal, label, extra) {
  const clean = (parts || []).filter(p => typeof p === 'string' && p.trim());
  const joined = clean.join(AK_SEP);
  if (joined.length <= AK_MERGE_FIRST) return { text: joined, merged: false, complete: true, rest: [] };
  const r = await akTreeMerge(clean, akMergeAgent(goal, label, extra));
  return { text: r.text, merged: true, complete: r.complete, rest: r.rest };
}

// A note for synthesis prompts when a digest is incomplete. Empty when it is complete.
function akDigestNote(d) {
  if (!d || d.complete) return '';
  const chars = d.rest.reduce((n, p) => n + p.length, 0);
  return d.rest.length
    ? `\n(Digest incomplete: merges failed, so ${d.rest.length} unmerged part(s), ${chars} chars, were left out ` +
        'of this prompt and are returned in unmerged. State this gap in the report.)'
    : '\n(Digest incomplete: merges failed, so the notes above are joined, not merged.)';
}
