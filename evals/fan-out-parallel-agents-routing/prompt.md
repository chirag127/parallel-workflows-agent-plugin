---
name: fan-out-parallel-agents-routing
description: Natural prompt asking to orchestrate a multi-file audit should trigger the fan-out-parallel-agents skill and choose a workflow with tree-merge and rulings.
tags: [skill, fan-out, orchestration]
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

I need to orchestrate a wide audit across 40 TypeScript files to find missing error handling and verify every finding with multiple independent skeptics. Do not run anything yet; tell me which orchestration tool to use, which bundled workflow fits, how to keep merge prompts from stalling, and how workers should handle defaults versus questions that need my input.
