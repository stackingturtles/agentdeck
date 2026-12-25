---
name: verify-agentdeck
description: Verifies that the built AgentDeck program works on the real Stream Deck XL with real Rex, Claude Code and Codex agents. Use after a change to AgentDeck, in Reviewing, or to prepare and run the checks with the user at the desk.
---

# Verify AgentDeck

## Scope and contract

AgentDeck shows the coding agents running in Rex on a Stream Deck XL, and its keys select, approve, deny and stop them. What must happen comes from `docs/rex-agent-deck/specification.md` (section 10.3 lists the runtime outcomes) and the criteria marked **[REAL]** in `docs/rex-agent-deck/user-stories.md`. If the program does something else, the program is wrong, not the expectation.

There are two parts. Neither replaces the other.

| Part                                    | Needs                                  | Proves                                                                                                                |
| --------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Automated journeys, `scripts/verify.ts` | The deck attached, no person           | The built program against real Rex, Claude Code and Codex, with **simulated key presses**                             |
| [Desk checklist](./desk-checklist.md)   | The user at the desk, about 30 minutes | What can only be seen or done by hand: the picture on the deck, real key presses, Rex coming to the front, unplugging |

[features/README.md](./features/README.md) maps every behaviour to its check. After a change, run the journeys of the features it touches. For a review, run `all`.

Only macOS on Apple silicon with a Stream Deck XL is supported. If something is missing, the check is blocked, not passed.

## Launch

From the project folder:

```sh
make build
node skills/verify-agentdeck/scripts/verify.ts all
```

`all` takes about three minutes and a few short turns of the Haiku model, and one of Codex. Single journeys are `start`, `agents`, `control` and `recovery`. The exit code is 0 only if every check passed.

Each journey starts what it needs and stops it afterwards:

- A **separate Rex server**, with its own socket and state in the temporary folder `agentdeck-verify`. The user's server and Rex app are not involved, so nothing happens on their screen.
- Throwaway agents in that server, each in its own folder.
- The built program from `dist/`. In `start` it is a process of its own, started like a user starts it. In the others it runs inside the harness, on the real deck, so that key presses can be simulated where the deck library reports them.

To start the program itself: `node dist/main.js`. It is ready when it prints `Opened the Stream Deck XL.` and `Connected to Rex with N agents.` Ctrl-C ends it. Started like this it shows the user's real agents, so press nothing on their behalf.

## Doctor

```sh
node skills/verify-agentdeck/scripts/verify.ts doctor
```

It checks the build, Rex, Claude Code, Codex, that no earlier run left anything, and that the deck is attached and free. For the last it opens the deck for a moment. Every journey runs it first. It also prints the Claude Code version whose prompts AgentDeck knows. If the installed version differs and APPROVE stops working, suspect changed wording first.

It cannot tell whether the build is current, so run `make build` first.

## Drive

Run the journey named in the feature file. If a check fails:

1. Read the `seen:` line, and look at the pictures in the evidence folder.
2. Run that journey again on its own. Agents are real, so a turn can take long or go differently. Report both results; never report only the one that passed.
3. If it fails again, it is a finding. Do not change the expectation to match.

For the desk, prepare everything first, then go through [desk-checklist.md](./desk-checklist.md) with the user, one step at a time.

## Evidence

Each run gets a folder in `reports/verify/`, which Git ignores: `results.txt` with every check, and pictures of all 32 keys. The pictures show what was sent to the deck, not what is visible on it. Cleaning up does not remove evidence.

Results of the desk checklist are what the user says they saw. Report them in the conversation.

## Cleanup

Journeys clean up after themselves, also after a failure or Ctrl-C, and leave the deck showing its logo. If a run was killed:

```sh
node skills/verify-agentdeck/scripts/verify.ts clean
node skills/verify-agentdeck/scripts/desk.ts clean
```

The first stops the separate Rex server, by its recorded process ID and only if that process still is this server, and removes its folder. The second also closes the throwaway session on the user's server. Never stop anything by name, and never stop the user's own Rex server: that ends every program running in it.

## Helpers

All are run with `node` from the project folder, need `npm ci` and `make build`, and are covered by the project's lint, static analysis and formatting.

- `scripts/verify.ts` runs the journeys.
- `scripts/desk.ts` prepares the desk checklist. It is the only one that works on the user's own Rex server, in a session labelled `agentdeck-throwaway` that it creates. Run it without arguments for its commands.

Both refuse to send anything to a session that they did not create.
