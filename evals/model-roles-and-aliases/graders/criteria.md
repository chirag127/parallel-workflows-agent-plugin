---
type: llm
---

PASS if the reply:

1. Uses only Claude Code aliases (`default`, `opus`, `sonnet`, `haiku`), explicitly warning against raw provider or dated model IDs.
2. Assigns `haiku` to discovery/scouting for speed and a separate rate bucket, and runs verify/judge stages on `opus` or `default` at `effort: 'xhigh'`.
3. Mentions overriding roles via `args.models`.

FAIL if it recommends raw model IDs or lowers verification quality to save tokens.
