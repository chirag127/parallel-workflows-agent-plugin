---
name: model-roles-and-aliases
description: Asking how to split model tiers across workflow stages should use aliases only and keep verification at xhigh.
tags: [skill, fan-out, models]
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

I want to fanout a research sweep and adversarial verification workflow. How should I assign models and effort levels across discovery, work, and verification stages so I stay portable across gateways and get high verification quality?
