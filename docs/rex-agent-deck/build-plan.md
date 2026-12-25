# Rex Agent Deck: build plan

Ordered list of the stories in `user-stories.md`, for the coding agent. It is derived from the reviewed stories and specification revision 1 (accepted 2026-12-25). It adds no requirements: scope and acceptance criteria live in the stories, intent and boundaries in `specification.md`. If this plan and a story disagree, the story wins; if a story and the specification disagree, stop and return to Planning.

Stories are referred to by their "Ref" (S01 to S14), which appears at the top of each story's description.

## Precondition: Setup Tooling

Setup Tooling is a process stage, not a story. Coding starts only after it reports ready. It provides:

- a local git repository in the project folder (no remotes, no pushes; D14);
- `AGENTS.md` and the common command interface (build, test, coverage, CRAP measurement);
- TypeScript on Node 24, a unit-test runner with per-function coverage, and CRAP tooling (specification section 11);
- the project's dependencies installed into the project folder (authorised by the user on 2026-12-25).

## Rules that apply to every step

- **Model.** Coding is done with the Opus model (D16).
- **Commits.** Local commits as stories complete are allowed. No pushes, remotes or publishing (D14).
- **Tests.** Every criterion not marked **[REAL]** is covered by an automated test that runs with no deck attached and Rex not running, using the fake deck and fake Rex.
- **CRAP.** Every production function stays below an unrounded CRAP score of 30, counted from the unit-test run only. Nothing is excluded (specification section 11).
- **Real Rex, without the user.** Criteria marked **[REAL: real Rex]** may be checked by the coder as soon as their story is built, with the user absent, under the throwaway rules below.
- **Real deck.** Criteria marked **user at desk** wait for the final step. Whether the coder may also make non-visual smoke runs against the real deck during Coding (open, draw, close, with the Elgato app closed) is for the parent to state in the Coding brief.
- **Nothing machine-wide.** `agentdeck` is started from the project folder. No machine-wide command is installed (U4).
- **Planning documents are read-only for the coder.** Anything listed under "Return to Planning" below stops the affected work and goes back through the parent.

### Throwaway rules for real-Rex work

- Use a dedicated throwaway Rex session created for this purpose, holding throwaway Claude Code or Codex agents started in a scratch folder outside the project.
- Send keys only to panes in that throwaway session. Never send anything to a pane in any of the user's other sessions. Reading status from all sessions is allowed, because the product does that.
- Approvals are exercised only on harmless requests inside the scratch folder (for example, creating an empty file there).
- Close the throwaway session and remove the scratch folder when the work is finished.

## Build order

The safety unknowns (T1 to T3) come first, because their answers decide how much the control row can do. The Rex side is built before the deck side for the same reason.

| Step | Story | What it delivers | Depends on | Open questions settled here |
|---|---|---|---|---|
| 1 | **S03** Read and follow agent status from Rex | Rex adapter, read side, against the fake Rex; then its two real-Rex criteria. Start the 30-minute run and let it finish in the background while step 2 proceeds. | Setup | T7 (first evidence) |
| 2 | **S08** Answer only prompts proven safe | First, investigation on a throwaway agent: the exact one-time approval keys, why the spike left the agent in "accept edits" mode, and whether Escape refuses cleanly. Then captured fixtures, the recognised-prompt list and recognition logic. | S03 | T1, T2, T3 |
| 3 | **S04** Agents in needs-you order | Agent state model, ordering, overflow; then its real-Rex criteria (subagents, exited agent, Codex). | S03 | T4, T5, T8 |
| 4 | **S01** Take over the Stream Deck XL | Deck adapter against the fake device. | Setup | none |
| 5 | **S02** Key faces | Renderer and the palette. | Setup | none |
| 6 | **S05** Agents on the top three rows, kept up to date | The 32-key layout, changed-keys-only redraw, dim and dark key behaviour. | S01, S02, S03, S04 | none |
| 7 | **S12** Start with one command, hand the deck back on exit | The `agentdeck` command: first end-to-end run of steps 1 to 6. | S05 | none |
| 8 | **S06** Tap to select and jump | Selection and the jump action. | S12 | none |
| 9 | **S07** Next waiting key | Stepping through blocked agents. | S06 | none |
| 10 | **S09** Approve key | Approve with the fresh-read gate and jump fallback. | S06, S08 | none |
| 11 | **S10** Deny key | Deny with the same gate. | S09 | none |
| 12 | **S11** Stop key | Stop for a working agent. | S09 | none |
| 13 | **S14** Brightness key | Four fixed levels. | S12 | none |
| 14 | **S13** Wait for and recover the deck and Rex | Retry loops, the "Rex not reachable" notice, redraw after recovery. | S12, S14 | T6 (logic only; the unplug itself is checked in step 16) |
| 15 | Coding completion (process, not a story) | Simplification, the full test run with coverage, CRAP below 30 for every function, and the project verification skill, as the Coding stage requires. | Steps 1 to 14 | none |
| 16 | **Real-deck verification with the user at the desk** | Every criterion marked **user at desk**, on the real deck and real Rex. See the checklist below. | Step 15 | T6 (unplug and replug) |

Steps 4 and 5 do not depend on steps 1 to 3 and may be done earlier if step 2 is waiting on evidence, but step 2 is not postponed.

### Step 2 decision gate

Step 2 ends with one of these outcomes for each prompt shape tried:

- **Proven.** The shape goes on the recognised list with its approval keys, and with the Escape-proven flag set only if Escape was shown to refuse it cleanly.
- **Not proven.** The shape stays off the list. Approve and Deny then jump to the pane for it and send nothing. This is the fallback already specified; no decision is needed.

If the **file-write** shape cannot be proven safe to approve, or Escape cannot be proven to refuse any shape, stop after step 2 and return to Planning: the specification's runtime outcomes 11 and 13 change, which needs a revision and the user's acceptance. Work that does not depend on S08 (steps 3 to 9, 13, 14) may continue meanwhile if the parent agrees.

## Step 16 checklist: real-deck verification

Before starting: the Elgato app is closed; the Rex app's Remote Control is on; a throwaway session with at least two Claude Code agents and one Codex agent is open in a scratch folder; the user is at the desk.

| Order | Story | Criteria to check (all those marked **user at desk**) | Specification 10.3 items |
|---|---|---|---|
| 1 | S12 | Start from the project folder; deck lights within 3 seconds; no slow-encoder warning | 1 |
| 2 | S01, S02 | Corner keys, upright faces, readable words, key press read | 2 |
| 3 | S05 | One key per agent pane; new pane adds a key; closed pane removes it; working, done and blocked transitions and order | 1 to 4, 6, 7 |
| 4 | S06 | Tap from another app brings Rex to the front on the right pane; border follows the agent on reorder | 8, 9 |
| 5 | S07 | Next waiting alternates between two blocked agents; dim when none | 10 |
| 6 | S09 | Approve on a file-write prompt; no send on trust-folder, question and Codex | 11, 12 |
| 7 | S10 | Deny on a file-write prompt | 13 |
| 8 | S11 | Stop on a working agent; no effect with no agent selected | 14, 15 |
| 9 | S14 | Four brightness steps | 16 |
| 10 | S13 | Deck held by another program at start; unplug and replug; Rex server stopped and started | 18, 19, 20 |
| 11 | S06 | Remote Control off, then back on (the user toggles the setting) | 21 |
| 12 | S12 | Ctrl-C: logo returns, exit code 0, another program can open the deck | 17 |

Specification items 5 (subagent count) and the real-Rex parts of S03, S04 and S08 are checked earlier by the coder under the throwaway rules; their evidence is shown to the user at this step. Items 22 and 23 are covered by unit tests only.

While the user is present, also note what happens to the deck after the Mac sleeps and wakes (T6). This is an observation to report, not a pass or fail criterion.

## Return to Planning

Stop the affected work and go back through the parent if any of these happens:

- The step 2 gate is not met for the file-write shape or for Escape.
- Claude Code reports subagents, or Rex keeps or drops status after an agent exits, in a way that contradicts S04 (assumption A14, questions T4 and T5).
- The long-lived `rex events` process proves unreliable (assumption A2, question T7).
- The deck library cannot reopen the deck inside one process after an unplug (assumption A11, question T6).
- The CRAP gate cannot be met for some function without excluding it, or the chosen tools cannot measure some kind of function.
- Any criterion turns out to need behaviour the specification does not describe, or a change to scope, safety rules or an assumption.
