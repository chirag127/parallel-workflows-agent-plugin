# parallel-workflows-agent-plugin (ak-parallel-workflows)

Fan-out workflow scripts, orchestration rules, and workflow health diagnostics for Claude Code.

## Install

Run these two commands in Claude Code:

```text
/plugin marketplace add chirag127/agent-plugins
/plugin install ak-parallel-workflows@agent-plugins
```

Requires Claude Code `>=2.1.331` and Node.js `>=23.6` (for local development and TypeScript scripts).

## Components

### Workflows

Each script lives in `workflows/` and runs as `/ak-parallel-workflows:<name>`. Every script inlines shared retry, dedup, tree-merge, and `open_questions` helpers from `src/workflow-fragments/`, sets a long `stallMs` on work agents, uses model aliases only (`default`, `opus`, `sonnet`, `haiku`), and returns `open_questions` and `rulings`.

| Command | Purpose |
| --- | --- |
| `/ak-parallel-workflows:token-max` | Work, adversarial skeptic quorum at `xhigh`, bounded fix/re-verify, completeness critics, tree-merged synthesis. |
| `/ak-parallel-workflows:review-diff` | Per-file diff reviewers, exact-key dedup, skeptic verification, ranked P0-P3 review. |
| `/ak-parallel-workflows:audit-repo` | Loop-until-dry multi-angle repo audit, per-target auditors, skeptic verification, prioritized report. |
| `/ak-parallel-workflows:fix-until-green` | Run a check command, fan out per-file fixers, repeat until green or two rounds make no progress. |
| `/ak-parallel-workflows:research-fanout` | Plan research angles, investigate in parallel, cross-check claims against primary sources. |
| `/ak-parallel-workflows:cleanse` | Sweep dead code, unused exports, stale markers, and duplication. Dry-run by default; pass `apply: true` to edit. |

### Skills

| Skill | Purpose |
| --- | --- |
| `fan-out-parallel-agents` | Choose between Workflow, nested subagents, and solo; apply pipeline-first execution, tree-merge sizing, model roles, `Ruling:` logs, and `open_questions`. Triggered by natural phrases such as `orchestrate`, `fanout`, and `token-max`. |
| `find-stuck-workflows` | Scan recent workflow runs for agents idle 15+ minutes, wait loops, `NULL_RESULT` entries, and API error markers, and analyze stall timelines with `agent-stalls.mjs`. |

### Monitor

`monitors/monitors.json` registers `workflow-log-tail` (`when: "on-skill-invoke:find-stuck-workflows"`). When you invoke `find-stuck-workflows` in an interactive user-scoped session, it runs `workflow-watchdog.mjs --tail` and writes state under `${CLAUDE_PLUGIN_DATA}` (never `${CLAUDE_PLUGIN_ROOT}`). Monitors do not run in `-p` headless mode or project-only scope; run `workflow-watchdog.mjs --once` directly there.

### Shared workflow fragments

Claude Code workflow scripts cannot use `import()`. Shared helpers live in `src/workflow-fragments/` and are inlined into each script by `npm run inline`:

- `retry-null.js` — model roles, null retries, agent cap reserve, circuit breaker.
- `dedupe.js` — exact-key dedup against everything seen, argument validators, grouping.
- `open-questions.js` — `open_questions` and `rulings` schema contract, worker rules, nested fan-out rule. One exception: merge agents return plain text and carry no contract. They only compact notes and make no decisions.
- `tree-merge.js` — bounded tree-merge (60,000 chars level 1, 15,000 chars levels 2–4, max 4 levels).

### Other agents

The `dist/` folder for other agents (OpenCode, agy, Codex, Kilo, Copilot CLI, and skills-only tools) is not here yet. The marketplace `ak-gen` generator will create it from this source. Until then, this repo ships the Claude Code plugin only.

## Environment variables

You do not need a `.env` file. The scripts read these optional variables:

| Variable | Used by | Meaning |
| --- | --- | --- |
| `CLAUDE_CONFIG_DIR` | `workflow-watchdog.mjs`, `agent-stalls.mjs` | Claude Code config folder. Defaults to `~/.claude`. Transcripts are read from its `projects/` folder. |
| `CLAUDE_PLUGIN_DATA` | `workflow-watchdog.mjs` | Claude Code sets it for the monitor. Report and log files go here. Defaults to `<tmp>/ak-parallel-workflows`. |
| `PRIVATE_PATTERNS_FILE` | `tests/structure.test.ts` | Path to a file outside the repo, one regular expression per line. When set, the tests fail on any match. When unset, that one test is skipped. |

## Develop

```bash
npm install
npm run inline
npm run typecheck
npm run lint
npm test
claude plugin validate .
```

## Credits

- `Ruling:` default-decision log pattern adapted from [obra/superpowers](https://github.com/obra/superpowers) (`subagent-driven-development`).
- Keyword-triggered skill routing, model-role tiers, and repository cleanse ideas inspired by [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi).
- Multi-angle review and specialist verification ideas informed by [affaan-m/everything-claude-code](https://github.com/affaan-m/everything-claude-code).
- Built against the [Claude Code workflows](https://code.claude.com/docs/en/workflows) and [plugin reference](https://code.claude.com/docs/en/plugins-reference) specifications.

## License

MIT — Copyright (c) 2026 Chirag Singhal.
