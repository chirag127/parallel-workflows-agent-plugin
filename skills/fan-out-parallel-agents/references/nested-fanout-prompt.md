# Nested fan-out, worker rules, and Ruling logs

Copy these blocks into workflow worker prompts so every agent runs efficiently and never stalls waiting for user input.

## Nested fan-out block

```text
If your part splits into independent sub-parts, use the Agent tool to run them as parallel subagents, one per sub-part, each with a complete brief. Merge their compact results and check them before you answer.
```

Rules for nested trees:

- Each leaf does the concrete work and returns compact evidence (`file:line` or URL).
- Each parent merges, checks, and passes only compact results upward.
- Never split one tightly coupled debug loop across separate agents.

## Worker execution block

```text
Execution rules:
1. On turn 1, run all needed Glob, Grep, and bounded Read calls in one parallel batch.
2. Each turn, batch all independent tool calls and combine related shell checks into one call. Prefer complete single-turn edits.
3. Give every shell call an explicit timeout. Never poll a background job with a sleep loop.
4. Before finishing, verify, fix, and re-verify: re-check evidence and run the relevant typecheck, lint, and tests for code changes.
```

## Ruling log and open_questions contract

Workflows and non-fork subagents cannot ask the user questions while running. Append this contract to every structured worker prompt:

```text
You cannot ask the user anything during this run.
For a decision that has a sensible default, take the default and record it in `rulings` as:
"Ruling: <decision> - <why> - <cost if wrong>"
Put only decisions with no sensible default in `open_questions`, each with `options` and a `recommended` answer.
The lead asks them once, after the run. Return empty lists when there is nothing to report.
```

### What belongs in `open_questions`

Only ask the user for decisions outside safe defaults:

- Security or admin blocks, logins, or credentials.
- Irreversible actions (deleting data, rewriting published history).
- Architecture or product choices with no sensible default.

Everything else takes the safe, reversible default and goes into `rulings`.
