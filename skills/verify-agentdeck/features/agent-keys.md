# Agent keys

Every Claude Code and Codex agent in Rex has a key with its folder's name, its state in a colour and a word, and the number of subagents at work. Agents that need the user come first. Stories S02, S04 and S05.

## Sub-features

- `agents-none`: without agents the 24 agent keys are dark.
- `agents-appear`, `agents-disappear`: a key comes and goes with its pane, within a second.
- `agents-face`: the key says the folder's name and the state.
- `agents-state`: it says DONE after a turn.
- `agents-order`: an agent asking for permission is ahead of the others.
- `agents-subagents`: the number counts running subagents, not background commands, and goes within 5 seconds of them finishing.
- `agents-codex`: a Codex agent has a key marked `codex`, which says WORKING and DONE when Rex does.
- `agents-crash`: the key of an agent that was killed goes within 5 seconds, although Rex still reports the agent.
- `agents-readable`: all keys can be read from the user's seat. Desk only.

## How to get to it (user POV)

- Start or close an agent in any Rex pane, or give it something to do.

## Driving it with verify.ts

Preconditions: the baseline. The user's own agents are not involved.

- **All but reading.** Run `verify.ts agents`. It starts Claude Code and Codex agents, has one run 3 subagents and a background command, and kills one that it started. All checks named above pass. `agent-keys.png` and `subagents.png` in the evidence folder show the keys.
- **At the desk.** Steps 2 and 3 of the [desk checklist](../desk-checklist.md). The keys match the panes in Rex, are upright and can be read.

## Gotchas

- An agent whose turn has ended still says WORKING while a background command of it runs. Claude Code reports that, and it is right.
- An agent has no key until it reports a state. For Claude Code that takes about a second.
- Subagents are told from background commands by the form of their ID, which Claude Code does not document. If the number is wrong after an update of Claude Code, compare the IDs printed by the journey.
