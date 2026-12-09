// ak-parallel-workflows fragment: dedupe.
// Exact-key dedup in plain code. Run it before any agent sees a merged list, so no merge or
// dedupe agent gets the whole result set at once.
function akNorm(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Returns the items whose normalized key is new. Pass a Set as seen to dedup across rounds;
// keys are added to it. Dedup against everything seen, not only confirmed items, or a
// loop-until-dry run never converges.
function akDedupe(items, keyOf, seen) {
  const known = seen || new Set();
  const fresh = [];
  for (const it of items || []) {
    const k = akNorm(keyOf ? keyOf(it) : it);
    if (!k || known.has(k)) continue;
    known.add(k);
    fresh.push(it);
  }
  return fresh;
}

// Validates a non-empty list of non-empty strings from args.
function akStrings(name, raw, max) {
  if (!Array.isArray(raw) || !raw.length || !raw.every(x => typeof x === 'string' && x.trim())) {
    throw new Error(`args.${name} must be a non-empty array of non-empty strings`);
  }
  if (raw.length > max) throw new Error(`args.${name} has ${raw.length} entries; the limit is ${max}`);
  return raw.map(x => x.trim());
}

// Validates a required non-empty string from args.
function akText(name, raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error(`args.${name} (non-empty string) is required`);
  return raw.trim();
}

// Groups items by a key, keeping first-seen order. Returns [{key, items}].
function akGroup(items, keyOf) {
  const m = new Map();
  for (const it of items || []) {
    const k = String(keyOf(it) || 'unknown');
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return [...m.entries()].map(([key, list]) => ({ key, items: list }));
}
