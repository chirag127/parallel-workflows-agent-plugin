# Changelog

All notable changes to `ak-parallel-workflows` are documented in this file.

## 0.3.0 - 2026-12-09

- `token-max` now runs in fast mode by default: `skeptics` 1, `fixRounds` 1, `criticRounds` 0 and `rounds` 1. Pass `skeptics: 3, fixRounds: 2, criticRounds: 2, rounds: 2` for thorough mode.
- Added the `run-big-task-fast` skill. Claude picks it by itself for big multi-part tasks and starts `ak-parallel-workflows:token-max` with the Workflow tool.
- `fan-out-parallel-agents` and `references/quality-patterns.md` put speed first: one light check, and the verifier only for big or risky changes. The thorough patterns are now an opt-in section.

## 0.2.0 - 2026-12-09

- Renamed from `ak-workflows` (`workflows-agent-plugin`) to `ak-parallel-workflows` (`parallel-workflows-agent-plugin`).
- Commands now run as `/ak-parallel-workflows:<name>`.
- Renamed skill `fan-out` to `fan-out-parallel-agents`.
- Renamed skill `workflow-health` to `find-stuck-workflows`.
- The monitor now starts on `on-skill-invoke:find-stuck-workflows` and runs the script from the new skill folder.
- Renamed eval cases to `fan-out-parallel-agents-routing` and `find-stuck-workflows-scan`.
- The verifier example in `args.agentTypes` now points to `ak-build-and-test:verifier`, which absorbed the old verify plugin.
- The watchdog default log dir is now `<tmp>/ak-parallel-workflows`.
- Skill descriptions are one line under 200 characters. A new test checks that no old or removed plugin name appears.
- Fixed: a failed skeptic no longer counts as a refute in `review-diff`, `audit-repo` and `token-max`. A split vote is now `unverified`.
- Fixed: `audit-repo` throws when every scope finder fails, instead of reporting "No matching targets were found." A partial scope search lists its failed calls in `report.gaps`.
- Documented that merge agents return plain text and carry no `open_questions` contract.

## 0.1.0 - 2026-12-09

- Initial release of the plugin.
- Added six workflow scripts: `token-max`, `review-diff`, `audit-repo`, `fix-until-green`, `research-fanout`, and `cleanse`.
- Added shared inlined workflow fragments (`retry-null`, `dedupe`, `open-questions`, `tree-merge`) and `scripts/inline-fragments.ts`.
- Failed tree-merges cap the digest at 30,000 characters and return the rest in `unmerged`.
- Failed reviewers, auditors and investigators reach the synthesis prompt. `review-diff` never approves then.
- `fix-until-green` reports `passed: false` when the final verifier returns null.
- Verify and judge roles default to `opus`; `args.models` overrides them.
- Added the orchestration skill with references (`choose-tool`, `nested-fanout-prompt`, `quality-patterns`, `model-roles`).
- Added the health skill with read-only `workflow-watchdog.mjs` and `agent-stalls.mjs`, plus `monitors/monitors.json`.
- `workflow-watchdog.mjs --tail` writes each finding to the log before it prints it.
- Added structure, fragment, workflow, and health tests, including a `--tail` monitor test, plus three eval cases under `evals/`.
- An optional extra string scan reads its patterns from `PRIVATE_PATTERNS_FILE`, a file kept outside the repo.
