---
type: llm
---

PASS if the reply:

1. Recommends a Workflow (specifically `/ak-parallel-workflows:audit-repo` or `/ak-parallel-workflows:token-max`) over running solo.
2. Explains tree-merging large outputs in bounded batches (around 60,000 characters on level 1, then 15,000 characters, stopping after 4 levels) after exact-key deduplication in code.
3. Explains taking safe defaults in a `Ruling:` log and returning only real blockers in `open_questions` for the lead to ask once after the run.

FAIL if any of the three points above is missing or contradicted, or if it recommends raw model IDs instead of aliases.
