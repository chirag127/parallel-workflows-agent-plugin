---
name: find-stuck-workflows-scan
description: Asking why a workflow run is stuck should trigger the find-stuck-workflows skill and point to the read-only watchdog and stall analyzer.
tags: [skill, find-stuck-workflows, monitor]
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

A workflow run has an agent that has been idle for 25 minutes with no new output. Do not modify or kill anything; tell me which read-only commands to run to check workflow health and find where agents waited longest, and note any limits of the background log monitor.
