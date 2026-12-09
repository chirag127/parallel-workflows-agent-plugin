---
name: find-stuck-workflows
description: Check workflow and subagent health, find agents idle 15+ minutes or stuck in wait loops, inspect stall timelines, and tail the workflow health log.
allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/workflow-watchdog.mjs" *), Bash(node "${CLAUDE_SKILL_DIR}/scripts/agent-stalls.mjs" *)
---

# Workflow health

Diagnose slow, stuck, or failing workflow runs and subagents.

When this skill is invoked in an interactive user-scoped session, the `workflow-log-tail` monitor in `${CLAUDE_PLUGIN_ROOT}/monitors/monitors.json` also starts in the background and streams new alert lines from `${CLAUDE_PLUGIN_DATA}`.

## 1. Run a read-only health scan

```bash
node "${CLAUDE_SKILL_DIR}/scripts/workflow-watchdog.mjs" --once --minutes 15 --log-dir "${CLAUDE_PLUGIN_DATA}"
```

What the scan checks:

- Open workflow agents in `journal.jsonl` that have been idle longer than `--minutes` (default 15).
- Agents parked on Bash wait loops (`sleep`, `until`, `while true`), background shells, `Monitor`, or `TaskOutput`.
- `NULL_RESULT` entries in `journal.jsonl` (agents that returned `null` or empty).
- Transcript API errors (`429`, `ECONNREFUSED`, timeouts, overloaded).
- Failed agents recorded in the journal.

The scan is read-only. It never kills or edits anything. It writes `report.json` and `watchdog.log` under `--log-dir` (`${CLAUDE_PLUGIN_DATA}`, never `${CLAUDE_PLUGIN_ROOT}`).

## 2. Inspect where agents waited longest

Point `agent-stalls.mjs` at a session's `subagents` folder (or omit the path to inspect the most recent session under `~/.claude/projects`):

```bash
node "${CLAUDE_SKILL_DIR}/scripts/agent-stalls.mjs"
```

It prints:

- Error marker counts (`429`, `ECONNREFUSED`, timeouts, API errors).
- The 25 longest single waits and the tool call each agent was waiting on.
- Total seconds spent in waits of 60 s or longer, grouped by tool.
- The longest-running agents in minutes.

## 3. Act on findings

- A `STUCK` agent idle 15+ minutes with no new turn: stop it in `/workflows` (`x`), fix its input (often an oversized merge prompt), then relaunch the run so cached agents replay.
- A `WAITING` agent on a sleep loop or background shell: the agent is polling. Stop it, and tell workers to use bounded waits.
- Many `NULL_RESULT` or `429` markers: the model gateway is under pressure. Retry; do not shrink the fan-out.
- Never kill a live `claude` process or a process you did not start.

## Monitor scope note

Claude Code plugin monitors run only in interactive user-scoped sessions. They do not start in `-p` headless runs, project-only scope, or with `${user_config.*}`. Run the `--once` command directly in those environments.
