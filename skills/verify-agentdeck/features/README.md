# AgentDeck verification map

Read this first, then the file of the feature. Expected results come from the specification and the user stories, not from the code.

## Baseline preconditions

- `make build` has just been run on the version to verify.
- `node skills/verify-agentdeck/scripts/verify.ts doctor` passes. It needs a Stream Deck XL that no other program holds, Rex, Claude Code and Codex, the last two signed in.
- Run one thing at a time. There is one deck, and the harness always uses the same temporary folder.
- Journeys start from nothing: their own Rex server without sessions, and empty folders. Desk steps start from `desk.ts setup`.

## Driving conventions

- Commands are run from the project folder. `verify.ts` and `desk.ts` stand for `node skills/verify-agentdeck/scripts/verify.ts` and `.../desk.ts`.
- Agent keys are found by what they show, never by position, except where the position is what is checked. Control keys are where the specification puts them.
- A key press is simulated by reporting it to the program as the deck library would. Everything after that is real. Only a person can press a real key.
- Never drive an agent that this skill did not start.

## Proof and skip reporting

- Name the ID, the command, the result and the evidence folder.
- A simulated press is not proof of a real one, and a picture that was sent is not proof of what is visible. Say `simulated` or `not checked at the desk`.
- A check that could not run is blocked. Say what was missing.

## Feature entry contract

Each file has a title, a paragraph on what the user sees, and these sections: `Sub-features` with IDs, which also appear in the output of `verify.ts`; `How to get to it (user POV)`; `Driving it with verify.ts`, starting with its preconditions; and `Gotchas`.

## Features

- [Start and exit](./start-and-exit.md): starting, options, Ctrl-C, and handing over the deck.
- [Agent keys](./agent-keys.md): one key per agent, what it shows, and its order.
- [Selecting agents](./selecting-agents.md): jumping to a pane, the border, and NEXT.
- [Answering and stopping](./answering-and-stopping.md): APPROVE, DENY and STOP.
- [Brightness](./brightness.md): BRIGHT.
- [Recovery](./recovery.md): the deck or Rex going away and coming back.

## Not mapped here

These have only automated tests (`make test`), or evidence from when they were built:

- More than 21 agents, and presses while the deck is being redrawn.
- Events still arriving after 30 minutes. Checked once, during Coding.
- Five approvals in a row without a change of the permission mode. Checked once, for every known prompt, during Coding. The journeys check one.
- Bash and edit prompts. The journeys use the prompt for writing a file.
- What happens when the Mac sleeps. The desk checklist asks to look, without a pass or fail.
- Rex on other machines, and other Stream Decks, which are not supported.
