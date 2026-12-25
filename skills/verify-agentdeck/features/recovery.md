# Recovery

If Rex or the deck goes away, the command keeps running, says so once, and carries on when it is back. Story S13. Waiting for a deck that another program holds is in [Start and exit](./start-and-exit.md).

## Sub-features

- `rex-away`: within 5 seconds the first key says REX NOT REACHABLE and the other agent keys are dark. It is printed once, and all keys but BRIGHT do nothing.
- `rex-back`: it connects again by itself, and the agents have their keys within 5 seconds.
- `deck-back`: a deck that was lost is opened again, with all keys and the earlier brightness.
- `deck-unplugged`: the same with a real cable. Desk only.

## How to get to it (user POV)

- Unplug the deck and plug it in again.
- Stop the Rex server and start it again. **Never do that to the user's own server.**

## Driving it with verify.ts

Preconditions: the baseline.

- **All but the cable.** Run `verify.ts recovery`. It stops and starts the separate Rex server, and then reports a lost deck to the program as the deck library would. All checks above pass. `rex-away.png` shows the notice.
- **At the desk.** Step 10 of the [desk checklist](../desk-checklist.md), with a real cable and, for Rex, `desk.ts server start` and `desk.ts server stop`.

## Gotchas

- Stopping a Rex server ends every program in it. The user's own holds their work, and perhaps the agent that runs this skill.
- After a restart Rex resumes Claude Code only if it has had a conversation. An agent without one is gone, and rightly has no key.
