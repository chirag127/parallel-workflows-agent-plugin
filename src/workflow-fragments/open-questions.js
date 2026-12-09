// ak-parallel-workflows fragment: open-questions.
// Workflows take no user input mid-run, and workflow agents cannot ask the user. So every
// structured agent returns open_questions and rulings. The lead asks the open questions once,
// after the run, and the rulings show which defaults were taken.
const AK_STR = { type: 'string' };
const AK_STRS = { type: 'array', items: { type: 'string' } };
const AK_CONTRACT_PROPS = {
  open_questions: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        options: { type: 'array', items: { type: 'string' } },
        recommended: { type: 'string' },
        why: { type: 'string' },
      },
      required: ['question', 'recommended'],
    },
  },
  rulings: { type: 'array', items: { type: 'string' } },
};

const AK_WORKER_RULES =
  'Execution rules: (1) On turn 1, run all needed Glob, Grep and bounded Read calls in one parallel batch. ' +
  '(2) Each turn, batch independent tool calls and combine related shell checks into one call. Prefer complete single-turn edits. ' +
  '(3) Give every shell call an explicit timeout. Never poll a background job with a sleep loop. ' +
  '(4) Before you finish, verify, fix and re-verify: re-check your evidence, and run the relevant typecheck, lint and tests for any code change, until green or a concrete blocker is reported.';

const AK_CONTRACT_RULES =
  'You cannot ask the user anything during this run. ' +
  'For a decision that has a sensible default, take the default and record it in rulings as ' +
  '"Ruling: <decision> - <why> - <cost if wrong>". ' +
  'Put only decisions with no sensible default in open_questions, each with options and a recommended answer. ' +
  'The lead asks them once, after the run. Return empty lists when there is nothing to report.';

const AK_NESTED_RULE =
  'If your part splits into independent sub-parts, you may use the Agent tool to run them as parallel ' +
  'subagents, one per sub-part, each with a complete brief. Merge their compact results and check them before you answer.';

// Adds open_questions and rulings to an object schema, as required fields.
function akContract(schema) {
  const props = Object.assign({}, schema.properties, AK_CONTRACT_PROPS);
  const req = (schema.required || []).filter(k => k !== 'open_questions' && k !== 'rulings');
  return Object.assign({}, schema, { properties: props, required: req.concat(['open_questions', 'rulings']) });
}

// An object schema with the contract fields. Every listed property is required unless required is given.
function akSchema(props, required) {
  return akContract({ type: 'object', properties: props, required: required || Object.keys(props) });
}

// Appends the worker rules, the contract rules, and the nested fan-out rule unless nested is false.
function akBrief(prompt, nested) {
  return `${prompt}\n\n${AK_WORKER_RULES}\n\n${AK_CONTRACT_RULES}${nested === false ? '' : `\n\n${AK_NESTED_RULE}`}`;
}

// Collects and dedupes open questions and rulings from structured results (nulls are skipped).
function akCollect(results) {
  const byQ = new Map();
  const rulings = [];
  const seenR = new Set();
  for (const r of results || []) {
    if (!r || typeof r !== 'object') continue;
    for (const q of Array.isArray(r.open_questions) ? r.open_questions : []) {
      if (!q || typeof q.question !== 'string') continue;
      const k = q.question.toLowerCase().replace(/\s+/g, ' ').trim();
      if (k && !byQ.has(k)) byQ.set(k, q);
    }
    for (const x of Array.isArray(r.rulings) ? r.rulings : []) {
      const k = String(x).toLowerCase().replace(/\s+/g, ' ').trim();
      if (k && !seenR.has(k)) {
        seenR.add(k);
        rulings.push(String(x));
      }
    }
  }
  return { open_questions: [...byQ.values()], rulings };
}

// akAgent passes every non-null result here, so the run collects questions and rulings by itself.
const akContractLog = [];
function akTrack(r) {
  if (r && typeof r === 'object' && (Array.isArray(r.open_questions) || Array.isArray(r.rulings))) {
    akContractLog.push({ open_questions: r.open_questions, rulings: r.rulings });
  }
}

// Every open question and ruling seen so far in this run, deduped.
function akQuestions() {
  return akCollect(akContractLog);
}
