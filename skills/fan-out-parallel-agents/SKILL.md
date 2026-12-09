---
name: fan-out-parallel-agents
description: Orchestrate parallel fan-out workflows and nested subagents. Use for orchestrate, fanout, token-max, wide sweeps, multi-file audits, or adversarial verification.
---

# Fan-out orchestration

Use this skill when a task spans many files, modules, search angles, or findings, or when the user asks to orchestrate, fan out, or token-max the work.

## 1. Pick the right tool

Read `${CLAUDE_SKILL_DIR}/references/choose-tool.md` for the full decision table.

- **Workflow**: wide, deterministic fan-out with verify and merge stages (up to 1,000 agents per run, one nesting level).
- **Nested subagents (Agent tool)**: deep, adaptive trees where each branch decides its own splits.
- **Solo**: conversational turns, one-line edits, or tightly coupled edit-test loops on one file.
- **Combine them**: a workflow agent may spawn parallel subagents for independent sub-parts.

State your choice in one line in the final report.

## 2. Run a bundled workflow when one fits

All six scripts live in `${CLAUDE_PLUGIN_ROOT}/workflows/` and inline shared retry, dedup, tree-merge, and open-questions code:

| Command | Purpose |
| --- | --- |
| `/ak-parallel-workflows:token-max` | Wide parallel work in fast mode by default (one skeptic, one fix round, one critic pass), tree-merged synthesis. Args raise it to thorough mode. |
| `/ak-parallel-workflows:review-diff` | Per-file diff reviewers, skeptic verification, ranked P0-P3 report. |
| `/ak-parallel-workflows:audit-repo` | Loop-until-dry multi-angle repo audit with skeptic verification. |
| `/ak-parallel-workflows:fix-until-green` | Run a check command, fix per file in parallel, repeat until green or stalled. |
| `/ak-parallel-workflows:research-fanout` | Plan angles, investigate in parallel, cross-check claims against primary sources. |
| `/ak-parallel-workflows:cleanse` | Sweep dead code, unused exports, stale markers, and duplication (dry-run by default). |

To start token-max from the Workflow tool, use the namespaced name: `Workflow({name: 'ak-parallel-workflows:token-max', args: {task, items}})`. The `run-big-task-fast` skill covers this.

## 3. Speed first by default

- The goal is maximum work in minimum time.
- Fan out wide, then run one light check per result, such as one skeptic.
- Run the `verifier` agent only for big or risky changes.
- Use the thorough patterns (skeptic quorum, judge panel, several fix and critic rounds) only when the user asks, or for security, data loss or a public release. See the thorough mode section in `${CLAUDE_SKILL_DIR}/references/quality-patterns.md`.

## 4. Core rules for every fan-out

- **Pipeline over barrier**: default to `pipeline()`. Use `parallel()` as a barrier only when the next stage needs all prior results together (for example exact-key dedup).
- **Tree-merge large outputs**: dedupe exact keys in code first. Never pass 100,000+ characters to one merge agent. Merge in batches of about 60,000 characters, then about 15,000 at later levels, stopping after 4 levels.
- **Null retries**: `agent()` returns `null` after API errors or skips. Retry nulls up to 2 times with a circuit breaker; never shrink fan-out to avoid rate limits.
- **Ruling log and open questions**: workflows take no user input mid-run. For choices with a sensible default, take the default and log `Ruling: <decision> - <why> - <cost if wrong>`. Return only real blockers in `open_questions` and ask the user once after the run.
- **Model roles**: use aliases only (`default`, `opus`, `sonnet`, `haiku`), never raw model IDs. Run discovery on `haiku` for speed and a separate rate bucket; run verify and judge stages on `opus` or `default` at `effort: 'xhigh'`.

## References

- `${CLAUDE_SKILL_DIR}/references/choose-tool.md` — Workflow vs Agent vs solo decision rules and platform limits.
- `${CLAUDE_SKILL_DIR}/references/nested-fanout-prompt.md` — Prompt blocks for nested fan-out, worker execution, `Ruling:` logs, and `open_questions`.
- `${CLAUDE_SKILL_DIR}/references/quality-patterns.md` — Adversarial verify, judge panel, loop-until-dry, completeness critic, and tree-merge sizing.
- `${CLAUDE_SKILL_DIR}/references/model-roles.md` — Role-to-alias table and `args.models` overrides.
