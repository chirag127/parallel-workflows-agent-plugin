# Workflow quality patterns

Compose these patterns when correctness matters more than token count.

## 1. Adversarial verify with quorum

- Spawn at least 3 independent skeptics per finding, each with a distinct lens (for example `refute`, `reproduce`, `edge-case`).
- Run skeptics at `effort: 'xhigh'`.
- Require a quorum: more than half of planned seats must return a verdict, or mark the item `unverified` (never treat missing votes as confirmation).
- Drop a finding when a majority refutes it, and `log()` every drop.
- A failed (null) skeptic is a missing vote, never a refute. Confirm on a held majority. Drop on a refute majority. Mark any other result `unverified`, such as one hold, one refute and one null.

## 2. Judge panel

- For design choices with real alternatives, generate at least 3 independent drafts in parallel from distinct angles.
- Score them with at least 3 parallel judges at `effort: 'xhigh'`.
- Synthesize from the winner and graft the best ideas from runners-up.

## 3. Loop-until-dry discovery

- Keep a `Set` of every normalized key ever seen.
- Dedup new candidates against everything seen, not only confirmed items, or rejected items return every round and the loop never converges.
- Stop after 2 consecutive healthy empty rounds (a round where most finders returned null is unhealthy, not dry).
- Enforce a hard `maxRounds` cap and log when it triggers.

## 4. Bounded fix and re-verify

- When skeptics flag valid issues, run a fix agent and re-verify with the same skeptic panel.
- Cap fix loops (`fixRounds`, default 2) and stop early when no progress is made.
- Never weaken, skip, or delete tests to get a pass.

## 5. Completeness critic

- After main work finishes, run one critic per lens against the digest to ask what was missed (unverified claims, unread files, untested angles).
- Dedup the critic's missing items against `seen` and run them as the next bounded round of work.

## 6. Tree-merge sizing

Never pass an entire large result set to one merge or synthesis agent. Oversized prompts (160,000+ characters) stall for hours.

1. Dedupe exact keys in plain JavaScript first.
2. Merge level 1 in batches of at most 60,000 characters.
3. Merge levels 2 to 4 in batches of at most 15,000 characters, asking for compact fields.
4. Stop after 4 levels. If multiple parts remain, return them joined and log that merge was partial.

## 7. Null-result retries and circuit breaker

- `agent()` returns `null` after API retries fail or when a user skips the agent.
- Retry nulls up to 2 times with a short wait hint and a fresh label.
- Pause retries after 8 consecutive nulls across the run (circuit breaker) until one agent succeeds.
- Never retry a thrown `agent()` error (schema or config error).
