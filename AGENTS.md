# parallel-workflows-agent-plugin (`ak-parallel-workflows`)

Instructions for agents working in this repository.

## Layout

- `.claude-plugin/plugin.json` — plugin manifest (`ak-parallel-workflows`, `engines.claude-code >=2.1.331`).
- `src/workflow-fragments/*.js` — single source for shared workflow helpers (`retry-null`, `dedupe`, `open-questions`, `tree-merge`). Edit these, then run `npm run inline`.
- `workflows/*.js` — six workflow scripts with inlined fragment blocks (`// ak:begin` .. `// ak:end`). Do not edit the generated block by hand.
- `scripts/inline-fragments.ts` — inlines fragments and checks drift (`--check`).
- `skills/fan-out-parallel-agents/` — orchestration skill and reference docs.
- `skills/find-stuck-workflows/` — health skill and read-only diagnostic scripts (`workflow-watchdog.mjs`, `agent-stalls.mjs`).
- `monitors/monitors.json` — `on-skill-invoke:find-stuck-workflows` background log tail.
- `evals/` — `claude plugin eval` cases (`prompt.md` + `graders/*.md`).
- `tests/` — `node:test` suites in TypeScript.
- `okf/index.md` — repository knowledge index.

## Rules

- Keep workflow scripts plain JavaScript with a pure literal `export const meta = { ... }` as the first statement. Never use `import()`, `Date.now()`, `Math.random()`, or argless `new Date()` in `workflows/*.js`.
- Use Claude Code model aliases only (`default`, `opus`, `sonnet`, `haiku`), never raw model IDs.
- Keep skill descriptions to one short line, under 200 characters.
- Skill names start with a verb and say their goal. Rename the folder and the frontmatter `name` together.
- No MCP server in this plugin sets `alwaysLoad`.
- Store runtime state in `${CLAUDE_PLUGIN_DATA}`, never `${CLAUDE_PLUGIN_ROOT}`.
- If hooks are added later, every hook entry must set `"async": true`.
- Keep the repository free of private paths, credentials, internal hosts, and personal emails.
- Never commit a private denylist. To scan for private strings, keep one regular expression per line in a file outside the repo and run `PRIVATE_PATTERNS_FILE=<path> npm test`. Without it, that test is skipped.
- `biome.json` leaves out `workflows/**` on purpose. Workflow scripts use top-level `return`, which Biome reports as a parse error. Their shared code is linted in `src/workflow-fragments/`, and the tests parse and run every workflow.
- `dist/` is deferred to the marketplace `ak-gen` generator.

## Verification commands

Run all checks before committing:

```bash
npm run build
npm run typecheck
npm run lint
npm test
claude plugin validate .
```

Example healthy output:

```text
> npm run build
all workflows up to date

> npm run typecheck
(exits 0 with no output)

> npm run lint
Checked 19 files in 21ms. No fixes applied.

> npm test
ℹ tests 78
ℹ pass 77
ℹ fail 0
ℹ skipped 1

> claude plugin validate .
✔ Validation passed
```

The one skipped test is the private denylist scan. It runs only when `PRIVATE_PATTERNS_FILE` is set.
The validator also prints an `ICON_MISSING` plugin directory warning. It does not change the result.
