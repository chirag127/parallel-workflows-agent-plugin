---
name: run-big-task-fast
description: "Run any big multi-part task (many files, items, findings or research angles) as one wide parallel workflow in fast mode: maximum work, minimum time."
---

# Run a big task fast

Use this skill by yourself when a task has many independent parts. Examples are many files, many items, many findings, or many research angles. Do not wait for the user to ask for a workflow.

## 1. Start the token-max workflow

Call the Workflow tool with the plugin workflow name `ak-parallel-workflows:token-max`. Plugin workflows are namespaced by the plugin name.

```js
Workflow({
  name: 'ak-parallel-workflows:token-max',
  args: {
    task: 'What to do for each item, in full sentences',
    items: ['src/a.ts', 'src/b.ts'],
  },
});
```

- `task` is required. Give a complete brief, since the agents do not see this conversation.
- Pass `items` when the list is known. Omit `items` to let the workflow discover them.
- Leave the other args out. The defaults are fast mode: `skeptics: 1`, `fixRounds: 1`, `criticRounds: 0`, `rounds: 1`.

The same workflow also runs as the command `/ak-parallel-workflows:token-max`.

## 2. Use thorough mode only when it is needed

Use thorough mode only when the user asks for it, or when the task touches security, data loss, or a public release. Then pass:

```js
args: { task, items, skeptics: 3, fixRounds: 2, criticRounds: 2, rounds: 2 }
```

## 3. Report the result

- Read `counts`, `synthesis`, `droppedItems`, `failedCalls` and `unmerged` from the result.
- Report failed or dropped items. Never hide them.
- Ask the user the `open_questions` once, after the run.
- State in one line that you ran token-max in fast or thorough mode.

For other workflows and fan-out rules, see the `fan-out-parallel-agents` skill.
