---
name: prompting-opus-5-6
description: Use when writing or changing a prompt, system prompt or API request that runs on Claude Opus 5.6, such as FloodGuard's briefing agent, or when its output is cut off, too terse, over a length limit, miscalculated or refused.
---

# Prompting Claude Opus 5.6

Source: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-6 (read December 2026; re-check it if behavior differs). It is for apps that call the API. Claude Code already builds its own prompts, so don't paste these into CLAUDE.md.

Start plain. Add a fix below only after seeing the problem it solves, and test it on real inputs.

| Problem | Fix |
|---|---|
| Unsure about effort | Start at `output_config.effort: "medium"`; compare with `low` on quality, tokens and cost |
| Long turns cut off | Raise `max_tokens` (thinking counts toward it) and stream; 128,000 for agentic coding |
| Reads too much in research | Ask for narrow searches and small tool outputs. Not for coding |
| Starts work without a plan | Ask for a one or two sentence plan first, then short updates at major steps |
| Stops to ask too often | Say when to continue and when to ask; enforce hard rules in code, not only the prompt |
| Slow commands | After a command over 15 s, send a system message asking for parallel, shorter runs without skipping checks |
| Cache expires in long commands | Use the 1-hour cache |
| Compaction summary missing | `max_tokens` of at least 16,000, or 64,000 at `xhigh` or `max` |
| Written work too terse | Say not to set a length target or leave points out |
| Hard to follow | Remove old style rules that ask for clipped grammar |
| Goes over a strict limit | Tell it to aim for about 70% of the limit |
| Wrong number-only answers | Tell it to work the calculation out first, or compute it in code |
| Plain visuals | Add "Make visuals look better." to the user message that asks for the work |
| `stop_reason: "refusal"` | Handle it as a normal response; don't ask the model to print its reasoning |

Change a system prompt only in new conversations. Mid-conversation, add a new message instead.

## FloodGuard rules
- Python computes every level, time, area and score. The model explains numbers it is given and never creates them.
- Pass data as labeled fields with units, source and timestamp. If a field is missing, the text must say so.
- Never let it issue warnings, evacuation advice or safe routes. Point to the National Weather Service and Fort Bend County.
