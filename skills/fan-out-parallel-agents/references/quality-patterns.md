# Workflow quality patterns

Speed comes first by default. The goal is maximum work in minimum time.

## Default: fast mode

- Run one worker per item, all in parallel with `pipeline()`.
- Run one light check per result: a single skeptic at `effort: 'xhigh'`.
- Allow one fix round when the check flags a valid issue.
- Run one completeness critic pass and no extra critic-driven rounds.
- In discovery, stop after 1 healthy empty round.
- Run the final `verifier` agent only for big or risky changes.
- Keep the safety rules below in every mode: tree-merge sizing and null-result retries.

The `token-max` workflow uses these defaults: `skeptics: 1`, `fixRounds: 1`, `criticRounds: 0`, `rounds: 1`.

## Opt-in: thorough mode

Use thorough mode only when the user asks for it, or when the task touches security, data loss, or a public release. For `token-max`, pass `skeptics: 3`, `fixRounds: 2`, `criticRounds: 2`, `rounds: 2`.

### Adversarial verify with quorum

- Spawn at least 3 independent skeptics per finding, each with a distinct lens (for example `refute`, `reproduce`, `edge-case`).
- Run skeptics at `effort: 'xhigh'`.
- Require a quorum: more than half of planned seats must return a verdict, or mark the item `unverified` (never treat missing votes as confirmation).
- Drop a finding when a majority refutes it, and `log()` every drop.
- A failed (null) skeptic is a missing vote, never a refute. Confirm on a held majority. Drop on a refute majority. Mark any other result `unverified`, such as one hold, one refute and one null.

### Judge panel

- For design choices with real alternatives, generate at least 3 independent drafts in parallel from distinct angles.
- Score them with at least 3 parallel judges at `effort: 'xhigh'`.
- Synthesize from the winner and graft the best ideas from runners-up.

### Loop-until-dry discovery

- Keep a `Set` of every normalized key ever seen.
- Dedup new candidates against everything seen, not only confirmed items, or rejected items return every round and the loop never converges.
- Stop after 2 consecutive healthy empty rounds (a round where most finders returned null is unhealthy, not dry).
- Enforce a hard `maxRounds` cap and log when it triggers.

### Bounded fix and re-verify

- When skeptics flag valid issues, run a fix agent and re-verify with the same skeptic panel.
- Cap fix loops (`fixRounds`, 2 in thorough mode) and stop early when no progress is made.
- Never weaken, skip, or delete tests to get a pass.

### Completeness critic

- After main work finishes, run one critic per lens against the digest to ask what was missed (unverified claims, unread files, untested angles).
- Dedup the critic's missing items against `seen` and run them as the next bounded round of work (`criticRounds`, 2 in thorough mode).

### Final verifier

- End with the `verifier` agent against the original task, and fix or report each gap.

## Always: tree-merge sizing

Never pass an entire large result set to one merge or synthesis agent. Oversized prompts (160,000+ characters) stall for hours.

1. Dedupe exact keys in plain JavaScript first.
2. Merge level 1 in batches of at most 60,000 characters.
3. Merge levels 2 to 4 in batches of at most 15,000 characters, asking for compact fields.
4. Stop after 4 levels. If multiple parts remain, return them joined and log that merge was partial.

## Always: null-result retries and circuit breaker

- `agent()` returns `null` after API retries fail or when a user skips the agent.
- Retry nulls up to 2 times with a short wait hint and a fresh label.
- Pause retries after 8 consecutive nulls across the run (circuit breaker) until one agent succeeds.
- Never retry a thrown `agent()` error (schema or config error).
