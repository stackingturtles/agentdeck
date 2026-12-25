# Selecting agents

Pressing an agent's key selects it, which shows as a white border, and brings its pane to the front in the Rex app. NEXT does the same for the next agent that is waiting for the user. Stories S06 and S07.

## Sub-features

- `select-jump`: Rex comes to the front on the agent's pane, within a second. Desk only.
- `select-follows`: the border stays with the agent when the keys change places.
- `select-failed`: without Remote Control the key says FAILED, the command says why, and the agent is selected all the same.
- `next`: NEXT goes round the waiting agents, and is dim when there are none.

## How to get to it (user POV)

- Press an agent's key.
- Press NEXT, the sixth key of the bottom row.

## Driving it with verify.ts

Preconditions: the baseline.

- **Border and NEXT.** Run `verify.ts control`. The checks `select-follows` and `next` pass. `two-waiting.png` shows the border.
- **Failed jump.** In the same run every jump fails, because no Rex app is connected to the separate server. The check `control-unknown` counts the printed lines.
- **Jump.** Steps 4, 5 and 11 of the [desk checklist](../desk-checklist.md). Rex comes to the front on the right pane.

## Gotchas

- A successful jump changes what the user sees, so do it only with the user at the desk.
- At the desk, NEXT also goes to the user's own waiting agents.
