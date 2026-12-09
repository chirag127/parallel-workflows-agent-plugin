// ak-parallel-workflows fragment: retry-null.
// Agent calls with model roles, null retries, a run-wide agent cap and a circuit breaker.
// agent() returns null after its own API retries fail, or when the user skips it. The script
// cannot tell these apart, so a null is relaunched up to akState.retries times. A thrown
// agent() is never retried. Workflows cannot load modules, so this code is inlined into each script.
const AK_CAP = 1000;
const AK_ALIASES = ['default', 'opus', 'sonnet', 'haiku'];
// Role -> default options. Discovery runs on haiku for a separate rate bucket and speed, never
// to save tokens. Verify and judge run on opus at xhigh, so a haiku or sonnet session never
// weakens them; args.models can still override them. Work agents get a long stall window,
// since tests and builds can keep them silent.
const AK_ROLES = {
  discover: { model: 'haiku' },
  work: { stallMs: 1200000 },
  verify: { model: 'opus', effort: 'xhigh' },
  judge: { model: 'opus', effort: 'xhigh' },
  merge: {},
};
const akState = {
  used: 0,
  reserve: 0,
  retries: 2,
  nullStreak: 0,
  breaker: 8,
  breakerOpen: false,
  failed: [],
  models: {},
  agentTypes: {},
  stallMs: undefined,
};

// Integer arg with a default. Numeric strings are accepted. Invalid values throw; they never fall back silently.
function akInt(name, raw, def, min, max) {
  if (raw === undefined || raw === null) return def;
  const n = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new Error(`args.${name} must be an integer from ${min} to ${max}; got ${JSON.stringify(raw)}`);
  }
  return n;
}

// Reads the shared args: retries, models ({role: alias}) and stallMs.
function akConfigure(a) {
  const o = a && typeof a === 'object' ? a : {};
  akState.retries = akInt('retries', o.retries, 2, 0, 5);
  if (o.stallMs !== undefined) akState.stallMs = akInt('stallMs', o.stallMs, undefined, 60000, 7200000);
  if (o.models !== undefined) {
    if (!o.models || typeof o.models !== 'object' || Array.isArray(o.models)) {
      throw new Error('args.models must be an object that maps a role to a model alias');
    }
    for (const role of Object.keys(o.models)) {
      const m = o.models[role];
      if (!(role in AK_ROLES))
        throw new Error(`args.models: unknown role ${role}; roles: ${Object.keys(AK_ROLES).join(', ')}`);
      if (m !== 'inherit' && !AK_ALIASES.includes(m)) {
        throw new Error(
          `args.models.${role}: use an alias (${AK_ALIASES.join(', ')}) or inherit; got ${JSON.stringify(m)}`,
        );
      }
      akState.models[role] = m;
    }
  }
  if (o.agentTypes !== undefined) {
    if (!o.agentTypes || typeof o.agentTypes !== 'object' || Array.isArray(o.agentTypes)) {
      throw new Error('args.agentTypes must be an object that maps a role to an agent type');
    }
    for (const role of Object.keys(o.agentTypes)) {
      const t = o.agentTypes[role];
      if (!(role in AK_ROLES)) throw new Error(`args.agentTypes: unknown role ${role}`);
      if (typeof t !== 'string' || !/^[A-Za-z0-9_.:-]+$/.test(t)) {
        throw new Error(`args.agentTypes.${role} must be an agent type name, such as my-plugin:verifier`);
      }
      akState.agentTypes[role] = t;
    }
  }
}

// Turns {role, final, ...} into agent() options. Explicit options win over role defaults.
function akOpts(opts) {
  const src = opts || {};
  const out = {};
  for (const k of Object.keys(src)) if (k !== 'role' && k !== 'final') out[k] = src[k];
  if (!src.role) return out;
  const r = AK_ROLES[src.role];
  if (!r) throw new Error(`unknown agent role ${src.role}; roles: ${Object.keys(AK_ROLES).join(', ')}`);
  const m = akState.models[src.role] !== undefined ? akState.models[src.role] : r.model;
  if (m && m !== 'inherit' && out.model === undefined) out.model = m;
  if (r.effort && out.effort === undefined) out.effort = r.effort;
  const stall = src.role === 'work' ? (akState.stallMs ?? r.stallMs) : undefined;
  if (stall && out.stallMs === undefined) out.stallMs = stall;
  if (akState.agentTypes[src.role] && out.agentType === undefined) out.agentType = akState.agentTypes[src.role];
  return out;
}

// One agent call with retries. opts.final lets closing stages use the seats kept in akState.reserve.
async function akAgent(prompt, opts) {
  const o = akOpts(opts);
  const base = o.label || 'agent';
  const limit = opts?.final ? AK_CAP : AK_CAP - akState.reserve;
  let reason = 'not run';
  for (let attempt = 0; attempt <= akState.retries; attempt++) {
    if (typeof budget !== 'undefined' && budget && budget.total && budget.remaining() <= 0) {
      reason = 'token budget spent';
      break;
    }
    if (akState.used >= limit) {
      reason = `agent cap: ${akState.used}/${AK_CAP} used, ${akState.reserve} kept for closing stages`;
      break;
    }
    if (attempt > 0 && akState.nullStreak >= akState.breaker) {
      if (!akState.breakerOpen) {
        akState.breakerOpen = true;
        log(`circuit breaker: ${akState.nullStreak} null agents in a row; retries pause until one succeeds`);
      }
      reason += '; retry skipped by the circuit breaker';
      break;
    }
    const wait = 30 * attempt;
    const label = attempt ? `${base} (attempt ${attempt + 1}/${akState.retries + 1})` : base;
    const text = attempt
      ? `Before anything else, wait about ${wait} seconds so an outage or rate-limit window can pass ` +
        `(PowerShell \`Start-Sleep -Seconds ${wait}\` or Bash \`sleep ${wait}\`; if waiting is blocked, go on at once).\n\n` +
        `${prompt}\n\n(Attempt ${attempt + 1} of ${akState.retries + 1}: an earlier attempt failed. Redo the task fully.)`
      : prompt;
    akState.used++;
    let r;
    try {
      r = await agent(text, Object.assign({}, o, { label }));
    } catch (e) {
      akState.nullStreak++;
      reason = `threw: ${e?.message}`;
      log(`${label} threw; not retrying: ${e?.message}`);
      break;
    }
    if (r !== null && r !== undefined) {
      akState.nullStreak = 0;
      akState.breakerOpen = false;
      if (typeof akTrack === 'function') akTrack(r);
      return r;
    }
    akState.nullStreak++;
    reason = `null after ${attempt + 1} attempt(s) (API failure or user skip)`;
    if (attempt < akState.retries)
      log(`${label} returned null; retry ${attempt + 1}/${akState.retries} asks for a ~${wait + 30} s wait first`);
  }
  akState.failed.push({ label: base, reason });
  log(`failed call: ${base}: ${reason}`);
  return null;
}

// One bounded line about failed agent calls for a synthesis prompt. Reports never hide failures.
function akFailedNote(max) {
  const f = akState.failed;
  if (!f.length) return 'Failed agent calls: none.';
  const lim = max ?? 4000;
  const text = f.map(x => `${x.label}: ${x.reason}`).join('; ');
  return `Failed agent calls (${f.length}): ${text.length > lim ? `${text.slice(0, lim)} ...` : text}`;
}
