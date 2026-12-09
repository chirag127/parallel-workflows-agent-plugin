---
type: llm
---

PASS if the reply:

1. Gives the read-only `workflow-watchdog.mjs --once` command and the `agent-stalls.mjs` command.
2. Notes that reports and logs go in plugin data (`CLAUDE_PLUGIN_DATA`), not the plugin install root.
3. Notes that the plugin monitor runs only in interactive user-scoped sessions (not in `-p` headless mode).

FAIL if it suggests killing `claude` processes or omits the monitor scope limit.
