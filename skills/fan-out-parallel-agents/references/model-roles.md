# Model roles via aliases

Always name models with Claude Code aliases (`default`, `opus`, `sonnet`, `haiku`), never raw provider or snapshot model IDs. Aliases stay portable across accounts, gateways, and model upgrades.

## Default role mapping

| Role | Default alias | Default effort | Default `stallMs` | Why |
| --- | --- | --- | --- | --- |
| `discover` | `haiku` | session | session | Separate rate bucket and fast file/angle scouting, not to save tokens. |
| `work` | session (`inherit`) | session | `1200000` (20 min) | Heavy reads, edits, builds, and tests that may stay quiet for minutes. |
| `verify` | `opus` | `xhigh` | session | Adversarial skeptics and final checks need peak reasoning, even in a haiku or sonnet session. |
| `judge` | `opus` | `xhigh` | session | Completeness critics and final synthesis need peak reasoning, even in a haiku or sonnet session. |
| `merge` | session (`inherit`) | session | session | Tree-merge condensation in bounded batches. |

## Overriding roles per run

Every workflow in `ak-parallel-workflows` accepts `args.models` and `args.agentTypes`:

```json
{
  "models": {
    "discover": "haiku",
    "work": "sonnet",
    "verify": "opus",
    "judge": "opus"
  },
  "agentTypes": {
    "verify": "verifier"
  }
}
```

Valid values for `args.models.<role>` are `default`, `opus`, `sonnet`, `haiku`, and `inherit`. Any other value throws immediately instead of falling back silently.

To run verify and judge on the session model instead of `opus`, pass `{"models": {"verify": "default", "judge": "default"}}`. Use `inherit` to send no model at all.
