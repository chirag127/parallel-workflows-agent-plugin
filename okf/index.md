---
type: Reference
okf_version: "0.3"
title: ak-parallel-workflows plugin knowledge
description: Architecture, design choices, and runtime limits for the parallel-workflows-agent-plugin Claude Code plugin.
tags: [claude-code, plugin, workflows, fan-out, orchestration, monitoring]
generated: { by: claude-code, at: 2026-12-09 }
sources:
  - id: workflows-doc
    resource: https://code.claude.com/docs/en/workflows
    title: Claude Code dynamic workflows documentation
  - id: manifest-doc
    resource: https://code.claude.com/docs/en/plugins-reference
    title: Claude Code plugin manifest reference
  - id: components-doc
    resource: https://code.claude.com/docs/en/plugins/components
    title: Claude Code plugin components reference
  - id: evals-doc
    resource: https://code.claude.com/docs/en/plugin-evals
    title: Claude Code plugin evals documentation
---

# ak-parallel-workflows plugin knowledge

`ak-parallel-workflows` packages six fan-out workflow scripts, two skills (`fan-out-parallel-agents` and `find-stuck-workflows`), shared inlined fragments, and one skill-triggered log monitor.

## Key design choices

- **Inlined fragments**: workflow scripts cannot call `import()`[^workflows-doc]. Shared logic lives in `src/workflow-fragments/*.js` and is copied into each `workflows/*.js` by `scripts/inline-fragments.ts`.
- **Bounded tree-merge**: exact-key deduplication runs in plain code first, then oversized result sets merge in batches of at most 60,000 characters on level 1 and 15,000 characters on levels 2–4, stopping after 4 levels.
- **No mid-run user input**: workflows cannot prompt the user mid-run[^workflows-doc]. Every structured worker schema requires `open_questions` and `rulings`; the lead asks `open_questions` once after the run. Exception: merge agents return plain text and carry no contract. They only compact notes and make no decisions.
- **Skeptic votes**: a failed (null) skeptic is a missing vote, never a refute. `review-diff`, `audit-repo` and `token-max` confirm on a held majority, drop on a refute majority, and mark split votes `unverified`.
- **No silent empty audit**: `audit-repo` throws when no scope round was healthy. A scope search cut short by failures returns `scopeIncomplete: true` and lists each failed call in `report.gaps`.
- **Model aliases only**: roles map to `haiku` (discovery), the session model (`work`, `merge`), and `opus` at `effort: 'xhigh'` (`verify`, `judge`). `args.models` overrides any role. Raw model IDs are rejected.
- **No hidden failures**: a null final verifier never reports `passed: true`. Failed reviewers, auditors and investigators are named in the synthesis prompt and the result. `review-diff` never approves when a review failed.
- **Bounded synthesis input**: when tree-merges fail, the digest is capped at 30,000 characters. The rest is returned in `unmerged`, never dropped and never sent to one agent.
- **Workflow lint**: `biome` cannot parse `workflows/*.js`, because workflow scripts use top-level `return`. The fragments in `src/` are linted; the tests parse and run every workflow.
- **No `dist/` yet**: the cross-agent outputs (`dist/opencode`, `agy`, `codex`, `kilo`, `copilot`, `skills`) are deferred to the marketplace `ak-gen` generator. This repo ships the Claude Code plugin only.
- **Read-only health checks**: `workflow-watchdog.mjs` and `agent-stalls.mjs` inspect journals and transcripts without killing or modifying processes. State is written to `CLAUDE_PLUGIN_DATA`, never `CLAUDE_PLUGIN_ROOT`[^manifest-doc].
- **Monitor scope**: `monitors/monitors.json` uses `when: "on-skill-invoke:find-stuck-workflows"` and never references `${user_config.*}`. Monitors run only in interactive user-scoped sessions[^components-doc].

## Eval suite

Three cases live under `evals/` (`fan-out-parallel-agents-routing`, `find-stuck-workflows-scan`, `model-roles-and-aliases`) in the `prompt.md` + `graders/*.md` format[^evals-doc].

[^workflows-doc]: <https://code.claude.com/docs/en/workflows>
[^manifest-doc]: <https://code.claude.com/docs/en/plugins-reference>
[^components-doc]: <https://code.claude.com/docs/en/plugins/components>
[^evals-doc]: <https://code.claude.com/docs/en/plugin-evals>
