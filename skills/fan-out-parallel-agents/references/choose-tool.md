# Choosing between Workflow, Agent, and solo

Pick the smallest mechanism that matches the shape of the work.

| Shape | Choose | Why |
| --- | --- | --- |
| Conversational turn, one-line edit, tight edit-test loop on one file | **Solo** | Context stays live and fast. Delegation adds latency without help. |
| 2 to 6 focused investigations or adaptive branch-and-merge work | **Agent tool (nested subagents)** | Deep adaptive trees without writing a script. |
| Wide, repeatable fan-out (many files, items, or angles) with verify/fix/merge | **Workflow tool** | Control flow and intermediate data stay in script variables, not in the main context. |
| Large task whose per-item work splits cleanly into sub-parts | **Workflow + nested Agent calls** | The workflow handles the wide loop; each worker fans out its own sub-parts. |

## Hard workflow limits

Know these before writing or running a script:

- **1,000 agents per run**: keep one workflow under about 900 planned agents, then chain a second run for the rest.
- **4,096 items per `pipeline()` or `parallel()` call**: passing more throws an error. Split larger lists.
- **One nesting level for `workflow()`**: calling `workflow()` inside a child workflow throws.
- **No mid-run user input**: workers return `open_questions` and `rulings`. Ask the user once between runs.
- **No `import()`, `Date.now()`, `Math.random()`, or argless `new Date()`**: scripts must replay deterministically on resume. Pass timestamps through `args`.
- **Stall timeout**: set `stallMs` (for example `1200000` for 20 minutes) on long work agents that run tests or builds.

## Hybrid scouting

When the item list is unknown, scout briefly first (or run a cheap `haiku` discovery stage) to build the work list, then hand that list to `pipeline()`.
