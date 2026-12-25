---
project: "AgentDeck"
---

## Live agent keys

```yaml
linear_id:
linear_url:
priority: 2
labels: [Epic, Display]
status: Backlog
```

Show every Claude Code and Codex agent pane from the local Rex server as a live key on the top three rows of the Stream Deck XL, in needs-you order. Derived from specification revision 1, sections 2.1, 3 (M1 to M5), 5.1 to 5.3 and 8.

### Scope

- Deck adapter (M1): the only code that talks to the Stream Deck library.
- Key-face renderer (M2).
- Reading and following agent status from Rex (M3, read side).
- Agent state model and needs-you order (M4).
- The 32-key layout and live redraw (M5, display side).

Not in scope: remote Rex hosts, agents other than Claude Code and Codex, paging beyond 24 agents, animation, other Stream Deck models.

### Conventions used by every story in this file

- Criteria are checked by automated tests that run with no deck attached and Rex not running, using a fake deck and a fake Rex, unless the criterion starts with **[REAL]**.
- **[REAL]** marks a real-hardware verification criterion. It needs the real deck, the real Rex, or the user at the desk, and is checked in the verification run, not by unit tests. Each is paired with automated criteria in the same story for the logic behind it.
- Real-Rex checks use a throwaway Claude Code or Codex agent in a throwaway Rex session and scratch folder. They never touch the user's other sessions.
- Key numbers are the device's own: 0 top-left, 7 top-right, 24 bottom-left, 31 bottom-right.
- "Ref" (S01 to S14) is the short name the build plan uses for a story.

### Why is this needed?

The user runs several agents across Rex sessions, tabs and panes, and an agent that stops to ask for something is easy to miss. A key per agent, coloured by state and ordered so the agents that need the user come first, lets the user see the whole picture at a glance without opening any pane.

## As the user, I want AgentDeck to take over my Stream Deck XL so that it can show key faces and read my key presses

```yaml
linear_id:
linear_url:
epic: Live agent keys
priority: 2
labels: [Feature, Deck]
status: Backlog
```

**Ref:** S01. **Module:** M1 Deck adapter. **Specification:** D1, D2, D15, section 8.1 "Behaviour required by how the deck library works".

The deck adapter is the only code that uses `@elgato-stream-deck/node`. It is kept thin. Automated tests replace the library with a fake device object. The adapter has no knowledge of agents or Rex.

### Acceptance Criteria

- [ ] Given a device list containing one Stream Deck XL and one device of another model, the adapter opens the XL and reports 32 keys in 8 columns by 4 rows with 96 x 96 pixel key images.
- [ ] Given a device list with no Stream Deck XL, opening returns the outcome `not-found` and does not throw.
- [ ] Given the library rejects the open with a message containing "exclusive access" or "already open", opening returns the outcome `in-use`; any other open failure returns `failed` together with the library's message.
- [ ] Drawing a 96 x 96 image to key N (0 to 31) produces exactly one image write for key N on the fake device; a key number outside 0 to 31, or an image of any other size, is rejected with an error and writes nothing.
- [ ] When three images are submitted for one key while an earlier write for that key is still in progress, the fake device receives the in-progress write and then only the newest image; the two intermediate images are never written.
- [ ] Setting brightness to an integer from 0 to 100 passes that value to the device; any other value is rejected with an error and nothing is sent.
- [ ] A key-down on the fake device is reported exactly once with its key number (0 to 31); the matching key-up produces no report.
- [ ] An error event from the fake device, or a rejected write, is reported as one `lost` notification; after it, further draw or brightness requests write nothing to that device.
- [ ] Closing clears all 32 keys, then restores the device logo, then closes the device, in that order; if the clear or the restore fails, the device is still closed.
- [ ] When the fast image encoder cannot be loaded, opening still succeeds and the adapter reports one `slow-encoder` warning.
- [ ] **[REAL: real deck, user at desk]** On the attached Stream Deck XL, faces drawn to keys 0, 7, 24 and 31 appear at top-left, top-right, bottom-left and bottom-right, upright; pressing each of those keys reports its number; after close the deck shows its logo and a second program opens the deck without an error.

## As the user, I want each key face to show an agent's state, project and subagent count so that I can read the deck at a glance

```yaml
linear_id:
linear_url:
epic: Live agent keys
priority: 2
labels: [Feature, Display]
status: Backlog
```

**Ref:** S02. **Module:** M2 Key-face renderer. **Specification:** D7, sections 5.2 and 5.3, A10.

The renderer turns a description of a face into a 96 x 96 image. It knows nothing about the deck or Rex. Text content is checked with a recording drawing surface (a fake that records each text string and its colour); pixel results are checked on the real image.

Palette (the concrete form of the colours proposed in specification 5.3): blocked `#E8A200`, error `#C8281E`, done `#1E9646`, working `#1E50D2`, idle `#3A3A3A`, dark `#000000`, lit control `#4A4A4A`, dim control `#141414`, selection border `#FFFFFF`.

### Acceptance Criteria

- [ ] Every face is returned as a 96 x 96 RGBA image of 36,864 bytes, and the same face description always produces a byte-identical image.
- [ ] The most common pixel colour of an agent face is `#E8A200` for blocked, `#C8281E` for error, `#1E9646` for done, `#1E50D2` for working and `#3A3A3A` for idle.
- [ ] An agent face draws exactly one state word: `PERMISSION`, `QUESTION` or `SIGN-IN` for blocked with that kind, `BLOCKED` for blocked with no kind, and `ERROR`, `DONE`, `WORKING` or `IDLE` for the other states.
- [ ] Text on a blocked face is drawn in `#000000`; text on every other agent face is drawn in `#FFFFFF`.
- [ ] The project name is drawn unchanged when its measured width is at most 84 pixels (60 pixels when a subagent count is also drawn); a wider name is shortened so that the drawn text ends in `…` and its measured width is within that limit.
- [ ] A subagent count of 1 or more is drawn as that number; a count of 0 draws no count text.
- [ ] A Codex agent face draws the text `codex`; a Claude Code agent face does not.
- [ ] A selected face has a 6-pixel `#FFFFFF` border: pixels (0,0), (95,0), (0,95), (95,95), (48,2) and (2,48) are `#FFFFFF`. On an unselected face those six pixels are the state colour.
- [ ] A lit control face draws its label (`APPROVE`, `DENY`, `STOP`, `NEXT` or `BRIGHT`) in `#FFFFFF` and its most common pixel colour is `#4A4A4A`; a dim control face draws the same label in `#5A5A5A` and its most common pixel colour is `#141414`.
- [ ] The brightness control face also draws the current level as a percentage, for example `70%`.
- [ ] A dark face has every pixel `#000000`.
- [ ] An overflow face for N draws `+N` and `more`.
- [ ] A notice face draws up to three given lines of text in `#FFFFFF` and its most common pixel colour is `#C8281E`.
- [ ] Three press-feedback faces exist: "ok" (most common pixel colour `#FFFFFF`, the key's label in `#000000`), "failed" (most common pixel colour `#C8281E`, text `FAILED`) and "not available" (most common pixel colour `#141414`, text `N/A`).
- [ ] **[REAL: real deck, user at desk]** With one face for each of the five states, one selected face and one Codex face drawn on the deck, the user confirms each is upright and that they can read the project name and state word on every one from their normal seat.

## As the user, I want AgentDeck to read and follow agent status from my local Rex server so that the deck shows what Rex knows

```yaml
linear_id:
linear_url:
epic: Live agent keys
priority: 2
labels: [Feature, Rex]
status: Backlog
```

**Ref:** S03. **Module:** M3 Rex adapter, read side. **Specification:** D6, D8, A2, A17, section 8.1 "Behaviour required by how Rex works", T7.

The Rex adapter is the only code that talks to Rex. In this increment it runs the `rex` command-line program: one long-lived `rex events --all --json` process to follow changes, and separate read calls for state. Everything sits behind one interface so the transport can be replaced later. Automated tests replace the process runner with a fake that replays recorded Rex output. This story covers reading; jumping and sending keys are covered in S06, S09, S10 and S11.

### Acceptance Criteria

- [ ] The `rex` program is taken from the path given with `--rex` when supplied; otherwise from `rex` on the search path; otherwise from `~/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex`. If none exists the adapter returns `rex-not-found` with the list of locations tried.
- [ ] Given recorded output for two sessions holding three panes with status records and one pane without, a snapshot returns for each of the four panes its session ID, session label, tab ID (absent for a pane not placed in a tab) and pane ID; for the three with records it also returns every record's state, kind, program name, effective program name, record ID, title and message, and the working folder of the pane's foreground program.
- [ ] A snapshot makes no working-folder lookup for a pane that has no status records, and issues only read calls (list sessions, list panes, read program status, read process).
- [ ] Following starts exactly one `rex events --all --json` process; each complete line of valid JSON is delivered as one event, in arrival order; a JSON line that arrives split across two chunks is delivered once and whole.
- [ ] A line that is not valid JSON is skipped and reported as one warning, and the lines after it are still delivered.
- [ ] Events of type `client_connected` and `client_disconnected` are not delivered.
- [ ] Status-changed, status-removed, pane-closed and session-destroyed events are delivered with their session ID, pane ID and, for the two status events, the record or record ID.
- [ ] On connect, the event process is started before the snapshot is read, and events that arrive while the snapshot is being read are delivered after the snapshot, in order.
- [ ] When the event process exits with any code, or a read call fails or takes longer than 5 seconds, the adapter reports `disconnected` exactly once and delivers no further events from that process.
- [ ] Stopping the adapter terminates the event process, and no event is delivered after the stop.
- [ ] **[REAL: real Rex]** Against the local Rex server with a throwaway session holding one Claude Code pane, a snapshot includes that pane with program `claude-code` and the scratch folder as its working folder, and starting a turn in that pane delivers a status-changed event within 1 second.
- [ ] **[REAL: real Rex]** After the event process has run for 30 minutes without interruption, a state change in the throwaway pane is still delivered within 1 second.

## As the user, I want agents listed in needs-you order with their state, project and subagent count so that the ones waiting for me come first

```yaml
linear_id:
linear_url:
epic: Live agent keys
priority: 2
labels: [Feature, Model]
status: Backlog
```

**Ref:** S04. **Module:** M4 Agent state model and ordering. **Specification:** D3, D7, D13, A3, A4, A13, A14, A15, T4, T5, T8.

Pure logic: it takes a snapshot and then events and keeps the current list of agents. The "main record" is a pane's status record without a record ID; a "task record" is one with a record ID. If the real-Rex checks show that Claude Code or Rex behave differently from A14 or T5, that returns to Planning before the rule is changed.

Two rules here are planner clarifications from build evidence, accepted by the user on 2026-12-25 (specification A14, section 8.1, 9.2.1 and section 7): only task records with the subagent ID form are counted, and a status record whose owning process has gone is discarded. Rex stays the only source of agent state (D6); the second rule only discards a record, and how the owner is checked is left to the coder. The subagent ID form is undocumented: if Claude Code changes it, the count disappears and nothing else is affected.

### Acceptance Criteria

- [ ] A pane is an agent when its main record's effective program is `claude-code` or `codex`, or, when it has no main record, when any task record's effective program is one of those; a pane whose records are all for other programs (for example `cargo`) is not an agent; a pane not placed in a tab is not an agent.
- [ ] An agent's state is its main record's state; with no main record it is idle; a state value other than working, idle, done, blocked or error is treated as idle.
- [ ] A blocked agent's kind is permission, question or sign-in (Rex's `auth`); a missing or unknown kind gives "blocked with no kind".
- [ ] The subagent count is the number of the pane's task records whose record ID has the subagent form (the letter `a` followed by exactly 16 lowercase hexadecimal characters) and whose state is working or blocked; subagent records in any other state are not counted.
- [ ] A task record for a background shell command (record ID of `b` followed by 8 lowercase letters or digits) in state working is not counted: a pane with 3 working subagent records and 1 working background-shell record has a subagent count of 3, and a pane with only the background-shell record has a count of 0.
- [ ] When the process that owns a pane's status record is no longer running, the pane is not listed as an agent, although the fake Rex still reports the record; when the owning process is running, the same record lists the pane as an agent.
- [ ] The project name is the last segment of the working folder (`/Users/x/proj/agentdeck` gives `agentdeck`); with no working folder it is the session label; with neither it is `unknown`.
- [ ] Agents are ordered blocked, then error, then done, then working, then idle; within one state by project name (A to Z, ignoring case), then by pane ID. A test with at least six agents covering all five states and one same-state, same-name pair asserts the exact order.
- [ ] Receiving the same state again for an agent with a newer report time leaves the order unchanged.
- [ ] A status-changed event for a known pane replaces that record; for an unknown pane whose record is for `claude-code` or `codex` it adds the agent and makes exactly one working-folder lookup for its project name.
- [ ] A status-removed event removes that record, and removing a pane's last record removes the agent; a pane-closed event removes that agent; a session-destroyed event removes every agent in that session; such events for an unknown pane or session change nothing and raise no error.
- [ ] Applying a new snapshot replaces the whole list: an agent absent from the new snapshot is gone.
- [ ] With 30 agents the visible list is the first 24 in order and the overflow count is 6; with 24 agents the overflow count is 0.
- [ ] **[REAL: real Rex]** While a throwaway Claude Code agent runs subagents, the count equals the number of subagents Claude Code shows as running, and it returns to 0 within 5 seconds of them finishing.
- [ ] **[REAL: real Rex]** Within 5 seconds of the agent program exiting in a throwaway pane, that pane is no longer listed as an agent.
- [ ] **[REAL: real Rex]** A throwaway Codex pane is listed as a Codex agent, and its state matches what Rex reports while it is working and after its turn ends.

## As the user, I want every agent on the top three rows of the deck, kept up to date, so that I can see who needs me without opening Rex

```yaml
linear_id:
linear_url:
epic: Live agent keys
priority: 2
labels: [Feature, Display]
status: Backlog
```

**Ref:** S05. **Module:** M5 Layout and selection controller, display side. **Specification:** D7, D10, sections 2.1 and 5.1, A4, A9, A10, A18.

Decides what all 32 keys show and sends only changed faces to the deck. Uses S01, S02, S03 and S04 through fakes in automated tests. How Approve, Deny and Stop become lit is defined in S09, S10 and S11; with no agent selected they are dim.

### Acceptance Criteria

- [ ] While Rex is connected, with N agents (N from 0 to 24), keys 0 to N-1 show the agents in needs-you order, filling left to right and then top to bottom, and keys N to 23 are dark. (What the agent area shows while Rex is unreachable is defined in S13.)
- [ ] The control row shows `APPROVE` on key 24, `DENY` on key 25, `STOP` on key 27, `NEXT` on key 29 and `BRIGHT` on key 31; keys 26 and 28 are always dark.
- [ ] Key 30 is dark when the overflow count is 0 and shows the overflow face `+6 more` when there are 30 agents.
- [ ] Each agent key's face carries that agent's state, kind, project name, subagent count and Codex tag as given by S04.
- [ ] With no agent selected, `APPROVE`, `DENY` and `STOP` are dim; `NEXT` is lit when at least one agent is blocked (including agents in overflow) and dim otherwise; `BRIGHT` is always lit.
- [ ] The first display after connecting draws all 32 keys exactly once.
- [ ] After the first display, a key is redrawn only when its face differs from the face it last showed, and then exactly once per change.
- [ ] When one agent changes state without changing position, exactly one key is redrawn.
- [ ] With five agents that have five different project names, when the agent at position 5 becomes blocked and moves to position 1, exactly keys 0 to 4 are redrawn and no other key.
- [ ] When an agent appears or disappears, no key before its position is redrawn.
- [ ] For an agent already on the deck, from the fake Rex delivering a status-changed event to the draw request for the changed key, no more than 100 ms passes on the test clock.
- [ ] Pressing a dim control key shows the "not available" face on that key for 1 second, then the key's normal face, and causes no call to Rex; pressing a dark key causes no redraw and no call to Rex. (One exception: a press of `APPROVE` or `DENY` ignored by the answer pause changes no face, as defined in S09 and S10.)
- [ ] **[REAL: real deck, real Rex, user at desk]** With the throwaway session open, the deck shows one agent key for every Claude Code and Codex pane on the local Rex server and no key for panes without an agent; each key's project name, colour and state word match what Rex reports for that pane.
- [ ] **[REAL: real deck, real Rex, user at desk]** Starting a Claude Code agent in a new pane adds a key, and closing that pane removes it, each within 1 second and without restarting AgentDeck.
- [ ] **[REAL: real deck, real Rex, user at desk]** When a throwaway agent starts a turn its key shows working, and when the turn ends it shows done, each within 1 second; when it asks for permission its key shows the blocked colour and sits ahead of every key that is not blocked.

## Select and jump

```yaml
linear_id:
linear_url:
priority: 2
labels: [Epic, Navigation]
status: Backlog
```

Let the user pick an agent from the deck and be taken straight to its pane in Rex. Derived from specification revision 1, sections 2.2, 2.3 (Next waiting), 5.5, D11, A7 and A16.

### Scope

- Tapping an agent key: select it, show its pane in Rex, bring Rex to the front.
- The Next waiting key.
- The Rex adapter's jump action (M3, act side).

Not in scope: following whichever pane the user focuses inside Rex, launching agents, any action on the agent beyond selecting and showing it.

**[REAL]** marks a real-hardware verification criterion, as defined in the epic "Live agent keys".

### Why is this needed?

Knowing that an agent is waiting is only half of the job; the user then has to find its pane among several sessions and tabs. One tap that brings the right pane to the front, even from another app, removes the search. The selection also tells the control row which agent it acts on, so the user always knows what Approve, Deny and Stop will touch.

## As the user, I want to tap an agent key to select that agent and bring its pane to the front in Rex so that I can get to it without searching

```yaml
linear_id:
linear_url:
epic: Select and jump
priority: 2
labels: [Feature, Navigation]
status: Backlog
```

**Ref:** S06. **Modules:** M5 (selection), M3 (jump). **Specification:** D11, section 5.5, A10, A16, section 8.1 (the Rex app is looked up afresh each time; Remote Control must be on).

A jump is four steps: find the Rex app on this Mac, ask it to show the agent's session and tab, focus the agent's pane, bring Rex to the front. The selection is held by pane ID, so it follows the agent when keys reorder.

### Acceptance Criteria

- [ ] Tapping an agent key makes that agent the selected agent: its key shows the selection border and the previously selected agent's key loses it; at most one agent is selected at any time.
- [ ] Tapping an agent key makes these calls on the fake Rex, in this order, with that agent's session, tab and pane IDs: look up the Rex app, show session and tab, focus pane, bring Rex to the front.
- [ ] The Rex app is looked up again on every tap; an identifier from an earlier tap is never reused.
- [ ] When the lookup finds more than one Rex app, the first one listed is used and one warning line is printed.
- [ ] Tapping the already selected agent repeats the jump and leaves it selected.
- [ ] Tapping a dark key in the agent area selects nothing and makes no call to Rex.
- [ ] When the order changes, the selection border is on the selected agent's new key and on no other key.
- [ ] When the selected agent disappears, no agent is selected.
- [ ] After a Rex reconnect the selection is kept if the new snapshot contains the selected pane ID and cleared if it does not.
- [ ] When no Rex app is found, or the show or focus call fails, the tapped agent is still selected, bring-to-front is not attempted, its key shows the "failed" face for 1 second and then its normal face, and one line is printed naming the failed step and stating that Remote Control must be on in the Rex app.
- [ ] When a jump started by `NEXT`, `APPROVE` or `DENY` fails in the same way, the same line is printed and the "failed" face shows for 1 second on the control key that was pressed.
- [ ] **[REAL: real deck, real Rex, user at desk]** With another app in front, tapping a throwaway agent's key makes Rex the frontmost app within 1 second, showing that agent's session and tab with its pane focused, and the key shows the selection border.
- [ ] **[REAL: real deck, real Rex, user at desk]** With one throwaway agent selected, when a second throwaway agent becomes blocked and the keys reorder, the selection border is on the first agent's new key.
- [ ] **[REAL: real deck, real Rex, user at desk]** With Remote Control turned off in the Rex app, tapping an agent key shows the "failed" face, prints the explanatory line, and the key then shows the selection border.

## As the user, I want a Next waiting key so that I can step through the agents that are blocked on me

```yaml
linear_id:
linear_url:
epic: Select and jump
priority: 3
labels: [Feature, Navigation]
status: Backlog
```

**Ref:** S07. **Module:** M5. **Specification:** D10, A7. Rex has no "next blocked agent" action, so AgentDeck works it out from the agent list.

"Next" means the next blocked agent after the selected agent in needs-you order, wrapping round to the first. Blocked agents of both kinds of program count, and so do blocked agents in overflow. The key is lit and dim as defined in S05.

### Acceptance Criteria

- [ ] With blocked agents at positions 1, 2 and 3 and no agent selected, pressing `NEXT` selects the agent at position 1 and makes the same four jump calls as a tap (S06).
- [ ] With the blocked agent at position 1 selected, pressing `NEXT` selects position 2; with the last blocked agent selected, it selects position 1.
- [ ] With a working agent selected and blocked agents at positions 1 and 2, pressing `NEXT` selects position 1.
- [ ] With exactly one blocked agent and that agent already selected, pressing `NEXT` repeats the jump and leaves it selected.
- [ ] A blocked Codex agent is selected and jumped to in its turn like any other.
- [ ] With 26 blocked agents and the agent at position 24 selected, pressing `NEXT` selects the agent at position 25 and jumps to it; no agent key shows the selection border.
- [ ] With no blocked agent, pressing `NEXT` changes no selection and makes no call to Rex.
- [ ] **[REAL: real deck, real Rex, user at desk]** With two throwaway agents at permission prompts, successive presses of `NEXT` bring first one pane and then the other to the front in Rex; once neither is blocked the key is dim and a press changes nothing in Rex.

## Answer and stop the selected agent

```yaml
linear_id:
linear_url:
priority: 1
labels: [Epic, Control]
status: Backlog
```

Let the user approve or deny a permission prompt and stop a running turn for the selected Claude Code agent from the control row, without ever widening what the agent is allowed to do. Derived from specification revision 1, sections 2.3, 5.4, D12, D13, A1, A5, A6, U1, U3 and T1 to T3.

### Scope

- The list of recognised prompts and the evidence behind it (M6).
- Approve, Deny and Stop (M6), and the Rex adapter's actions for sending keys to a pane and reading a pane's visible text (M3, act side).

Safety rules that hold for every story in this epic:

- The only things ever sent into a pane are Escape and a proven one-time approval key sequence, and only to the selected pane.
- Nothing is sent to Codex agents.
- Every decision uses status read from Rex at the moment of the press.
- A prompt that is not on the recognised list is never answered; the user is taken to the pane instead.

Not in scope: answering questions, "always allow" or any permission-mode change, sending free text, control actions for Codex.

**[REAL]** marks a real-hardware verification criterion, as defined in the epic "Live agent keys".

### Why is this needed?

Most interruptions are a single yes or no. Answering from the deck saves a trip to the pane, but a wrong key press into an agent's terminal can grant standing permissions or quit the agent. The control row is only worth having if each key is proven to do exactly one safe thing and otherwise does nothing but show the user the pane.

## As the user, I want AgentDeck to answer only permission prompts it has been proven to answer safely so that a deck key can never widen an agent's permissions

```yaml
linear_id:
linear_url:
epic: Answer and stop the selected agent
priority: 1
labels: [Feature, Control, Safety]
status: Backlog
```

**Ref:** S08. **Module:** M6 Control actions and prompt recognition. **Specification:** D12, A1, U3, T1, T2, T3, section 5.4.

This story settles the three open safety questions and builds the recognised-prompt list from the answers. A "shape" is one kind of Claude Code permission prompt (for example, file write). Each shape on the list has: a rule that identifies it from the pane's status and visible text, its proven one-time approval key sequence, and a flag saying whether Escape is proven to refuse it. Test fixtures are the visible text and status of real prompts, captured from a throwaway Claude Code agent, with the Claude Code version recorded beside each.

The coder may establish these facts on a throwaway Claude Code agent in a throwaway Rex session without the user present. If the file-write shape cannot be proven safe to approve, Approve stays jump-only for it and that outcome returns to Planning as a specification revision.

### Acceptance Criteria

- [ ] Recognition takes a pane's status records and visible text and returns exactly one of: `recognised` with the shape's name, `blocked-unrecognised`, or `not-blocked`.
- [ ] It returns `recognised` only when all three hold: the main record's program is `claude-code`; its state is blocked with kind permission; the visible text matches a shape on the recognised list.
- [ ] The captured file-write prompt fixture is `recognised` as the file-write shape.
- [ ] Each of these is `blocked-unrecognised`: the captured trust-folder fixture; the captured question fixture; a blocked record with kind `auth`; a blocked record with no kind; a blocked permission record whose visible text matches no shape; a copy of the file-write fixture edited so that its first option is not the one-time "Yes".
- [ ] A record whose state is working, idle, done or error is `not-blocked` whatever the visible text contains, including the text of a recognised prompt.
- [ ] A Codex pane is never `recognised`.
- [ ] Every shape on the list has an approval key sequence and an Escape-proven flag, and a fixture file recording the Claude Code version it was captured from; a test fails if a shape lacks any of the three.
- [ ] The shell-command prompt shape is either on the list with its own captured fixture, or absent, in which case its captured fixture is `blocked-unrecognised`.
- [ ] **[REAL: real Rex]** The file-write shape is on the list, and for every shape on the list, on a throwaway Claude Code agent: sending its approval key sequence performs the requested action exactly once, and a second request of the same kind prompts again.
- [ ] **[REAL: real Rex]** For every shape on the list, across 5 consecutive approvals the permission mode shown in the agent's pane is the same after each approval as before it.
- [ ] **[REAL: real Rex]** For every shape whose Escape-proven flag is set: after Escape the requested action has not happened, the agent program is still running, and it carries out a new instruction typed afterwards.

## As the user, I want an Approve key that gives a one-time yes to the selected agent's permission prompt so that I can unblock it from the deck

```yaml
linear_id:
linear_url:
epic: Answer and stop the selected agent
priority: 1
labels: [Feature, Control, Safety]
status: Backlog
```

**Ref:** S09. **Modules:** M6, M5, M3 (send keys, read visible text). **Specification:** D12, D13, section 5.4, A10, A19.

Follows the flow in specification 5.4. "In progress" means from the moment a control action sends keys until its "ok" or "failed" face is shown. The "not available" behaviour of a dim key is defined in S05.

The "answer pause" (decision D17) is the 1,000 ms that start when `APPROVE` or `DENY` actually sends keys to a pane. During it a press of `APPROVE` or `DENY` is ignored, whichever agent is selected. A press that sent nothing (jumped, not available, failed read) starts no pause. The pause does not shorten "in progress": a press is ignored while either applies. `STOP`, agent keys, `NEXT` and `BRIGHT` are not affected.

### Acceptance Criteria

- [ ] Outside the answer pause, `APPROVE` is lit when the selected agent is a Claude Code agent whose last known state is blocked, and dim in every other case, including when no agent is selected or the selected agent is Codex.
- [ ] On a press with a blocked Claude Code agent selected, the selected pane's status and visible text are read from Rex before anything else; the fake Rex records both reads ahead of any send or jump.
- [ ] When recognition (S08) returns `recognised`, exactly that shape's approval key sequence is sent, once, to the selected pane's ID, and nothing else is sent to any pane.
- [ ] When recognition returns `blocked-unrecognised`, nothing is sent to any pane and the four jump calls (S06) are made for the selected agent.
- [ ] When the fresh read shows the agent is no longer blocked, nothing is sent, no jump is made, and the "not available" face shows for 1 second.
- [ ] When either fresh read fails, nothing is sent and the "failed" face shows for 1 second.
- [ ] After a send, the "ok" face shows for 300 ms as soon as either holds: the agent's main record is no longer blocked, or it is blocked and its message or report time differs from the fresh read made just before the send (specification 5.4, clarification accepted 2026-12-25).
- [ ] Queued second prompt: given a fresh read of blocked/permission with message A, when after the send the fake Rex reports the main record as blocked/permission with message B, the "ok" face shows, the "failed" face never shows, and exactly one send is recorded.
- [ ] Unchanged block: when 5 seconds after the send the main record is still blocked with the same message and the same report time as the fresh read, the "failed" face shows for 1 second and exactly one send is recorded.
- [ ] While any control action is in progress, pressing `APPROVE` sends nothing.
- [ ] Answer pause, double press: with a second prompt queued (after the first send the fake Rex reports blocked/permission with message B), two `APPROVE` presses 250 ms apart produce exactly one send, and the second press causes no read from Rex, no send and no jump.
- [ ] Answer pause, press afterwards: in the same queued case, an `APPROVE` press 1,000 ms or more after the first send, once the first action is no longer in progress, makes a fresh read of status and visible text and then sends one approval for the second prompt, for two sends in total.
- [ ] Answer pause, other key: `APPROVE` followed 250 ms later by `DENY` produces exactly one send (the approval) and no Escape.
- [ ] Answer pause, other agent: after `APPROVE` has sent to one agent, tapping a different blocked Claude Code agent and pressing `APPROVE` less than 1,000 ms after that send causes no read, no send and no jump for the second agent; the tap itself still selects and jumps.
- [ ] No pause without a send: after an `APPROVE` press whose outcome was `jumped` or `not available`, an `APPROVE` press 250 ms later is handled in the normal way, starting with a fresh read.
- [ ] During the answer pause, `STOP`, `NEXT`, `BRIGHT` and agent keys act exactly as they do outside it.
- [ ] From the send until the answer pause ends, `APPROVE` and `DENY` both show their dim face, except that the pressed key shows its "ok" or "failed" face when that is due; a press ignored by the pause changes no face; when the pause ends each key shows its normal lit or dim face.
- [ ] Each press made while an agent is selected prints one line with the action name, the agent's project name and pane ID, and one outcome from: `sent`, `jumped`, `not available`, `failed`; a press with no agent selected, or one ignored by the answer pause, prints nothing.
- [ ] **[REAL: real deck, real Rex, user at desk]** With a throwaway Claude Code agent at a file-write prompt selected, pressing `APPROVE` writes the file once, the agent's permission mode is the same as before, and a second similar request prompts again.
- [ ] **[REAL: real deck, real Rex, user at desk]** With a throwaway agent at the trust-folder prompt selected, and again with one at a question prompt, pressing `APPROVE` leaves the prompt unanswered in the pane and brings that pane to the front in Rex; with a Codex agent selected, the key is dim and a press changes nothing in the Codex pane.

## As the user, I want a Deny key that refuses the selected agent's permission prompt so that I can say no from the deck

```yaml
linear_id:
linear_url:
epic: Answer and stop the selected agent
priority: 2
labels: [Feature, Control, Safety]
status: Backlog
```

**Ref:** S10. **Modules:** M6, M5, M3. **Specification:** D12, D13, A5, U1, T2.

Deny follows the same gate as Approve. It sends Escape only for a recognised shape whose Escape-proven flag is set (S08); Escape on other prompts can mean something else, such as quitting the agent. "In progress" and the "answer pause" (decision D17) are as defined in S09.

### Acceptance Criteria

- [ ] Outside the answer pause, `DENY` is lit when the selected agent is a Claude Code agent whose last known state is blocked, and dim in every other case.
- [ ] On a press with a blocked Claude Code agent selected, the selected pane's status and visible text are read from Rex before any send or jump.
- [ ] When recognition returns `recognised` for a shape whose Escape-proven flag is set, exactly one Escape is sent to the selected pane's ID and nothing else is sent to any pane.
- [ ] When recognition returns `recognised` for a shape whose Escape-proven flag is not set, or returns `blocked-unrecognised`, nothing is sent and the four jump calls (S06) are made for the selected agent.
- [ ] When the fresh read shows the agent is no longer blocked, nothing is sent, no jump is made, and the "not available" face shows for 1 second; when either fresh read fails, nothing is sent and the "failed" face shows for 1 second.
- [ ] After a send, the "ok" face shows for 300 ms as soon as either holds: the agent's main record is no longer blocked, or it is blocked and its message or report time differs from the fresh read made just before the send (specification 5.4, clarification accepted 2026-12-25).
- [ ] Queued second prompt: given a fresh read of blocked/permission with message A, when after the send the fake Rex reports the main record as blocked/permission with message B, the "ok" face shows, the "failed" face never shows, and exactly one Escape is recorded.
- [ ] Unchanged block: when 5 seconds after the send the main record is still blocked with the same message and the same report time as the fresh read, the "failed" face shows for 1 second and exactly one Escape is recorded.
- [ ] While any control action is in progress, pressing `DENY` sends nothing.
- [ ] Answer pause, double press: with a second prompt queued (after the first Escape the fake Rex reports blocked/permission with message B), two `DENY` presses 250 ms apart produce exactly one Escape, and the second press causes no read from Rex, no send and no jump.
- [ ] Answer pause, press afterwards: in the same queued case, a `DENY` press 1,000 ms or more after the first Escape, once the first action is no longer in progress, makes a fresh read of status and visible text and then sends one Escape for the second prompt, for two in total.
- [ ] Answer pause, other key: `DENY` followed 250 ms later by `APPROVE` produces exactly one send (the Escape) and no approval keys.
- [ ] No pause without a send: after a `DENY` press whose outcome was `jumped` or `not available`, a `DENY` press 250 ms later is handled in the normal way, starting with a fresh read.
- [ ] The faces of `APPROVE` and `DENY` during the answer pause, and the unaffected keys, are as defined in S09.
- [ ] Each press made while an agent is selected prints one line with the action name, the agent's project name and pane ID, and one outcome from: `sent`, `jumped`, `not available`, `failed`; a press with no agent selected, or one ignored by the answer pause, prints nothing.
- [ ] **[REAL: real deck, real Rex, user at desk]** With a throwaway Claude Code agent at a file-write prompt selected, pressing `DENY` results in the file not being written, and the agent is still running and carries out a new instruction typed afterwards.

## As the user, I want a Stop key that interrupts the selected agent's running turn so that I can halt it from the deck

```yaml
linear_id:
linear_url:
epic: Answer and stop the selected agent
priority: 2
labels: [Feature, Control]
status: Backlog
```

**Ref:** S11. **Modules:** M6, M5, M3. **Specification:** D7, D13, A6, U1.

Stop sends Escape only to a Claude Code agent that is working at the moment of the press, so an Escape can never land on a prompt. "In progress" is as defined in S09.

### Acceptance Criteria

- [ ] `STOP` is lit when the selected agent is a Claude Code agent whose last known state is working, and dim in every other case, including when no agent is selected or the selected agent is Codex.
- [ ] On a press with a working Claude Code agent selected, the selected pane's status is read from Rex before any send.
- [ ] When the fresh state is working, exactly one Escape is sent to the selected pane's ID and nothing else is sent to any pane.
- [ ] When the fresh state is anything other than working, nothing is sent, no jump is made, and the "not available" face shows for 1 second; when the fresh read fails, nothing is sent and the "failed" face shows for 1 second.
- [ ] After a send, the "ok" face shows for 300 ms as soon as the agent's state is no longer working; if it is still working 5 seconds after the send, the "failed" face shows for 1 second and nothing is sent again.
- [ ] While any control action is in progress, pressing `STOP` sends nothing.
- [ ] Each press made while an agent is selected prints one line with the action name, the agent's project name and pane ID, and one outcome from: `sent`, `not available`, `failed`; a press with no agent selected prints nothing.
- [ ] **[REAL: real deck, real Rex, user at desk]** With a throwaway Claude Code agent in the middle of a turn selected, pressing `STOP` ends the turn and its key shows idle within 5 seconds.
- [ ] **[REAL: real deck, real Rex, user at desk]** With no agent selected, pressing `APPROVE`, `DENY` and `STOP` in turn changes nothing in any throwaway pane.

## Run, exit and recover

```yaml
linear_id:
linear_url:
priority: 2
labels: [Epic, Runtime]
status: Backlog
```

Make AgentDeck a command the user starts themselves, that hands the deck back cleanly on exit and gets over a lost deck or a lost Rex server by itself. Derived from specification revision 1, sections 2.4, 10.1, 10.2, D4, A8, A11, A17, A19 and U4.

### Scope

- The `agentdeck` command (M7): start-up, wiring, terminal messages, clean exit.
- Waiting for and recovering the deck and the Rex connection.
- The Brightness key.

Not in scope: starting at login, a machine-wide `agentdeck` command (needs a later explicit go-ahead from the user), settings files or remembered preferences, log files.

**[REAL]** marks a real-hardware verification criterion, as defined in the epic "Live agent keys".

### Why is this needed?

The deck is opened exclusively and the library neither restores it on exit nor notices an unplug, and Rex sends no history after a reconnect. Without deliberate start, exit and recovery behaviour the user would be left with a frozen or stale deck and have to restart by hand, which defeats a tool meant to be glanced at and trusted.

## As the user, I want to start AgentDeck with one command and have it hand the deck back when I quit so that it is simple to run and leaves nothing behind

```yaml
linear_id:
linear_url:
epic: Run, exit and recover
priority: 2
labels: [Feature, Runtime]
status: Backlog
```

**Ref:** S12. **Module:** M7 App shell. **Specification:** D4, sections 10.1 and 10.2, A11, A17, A19, U4.

The `agentdeck` command wires the modules together. In automated tests both adapters are fakes. The command is started from the project folder; making it available machine-wide is not part of this story. A missing `rex` program ends the command; a Rex server that cannot be reached does not (S13).

### Acceptance Criteria

- [ ] The package declares a command named `agentdeck`, and running the built command with an unknown option prints a usage line and exits with code 2 without opening the deck.
- [ ] Started with a fake deck that opens and a fake Rex that connects with three agents, the command prints one line naming the deck model opened and one line saying Rex is connected with 3 agents, and all 32 keys are drawn.
- [ ] `--rex <path>` makes the Rex adapter use that path.
- [ ] When the Rex adapter returns `rex-not-found`, the command prints the locations tried, closes the deck if it was opened, and exits with code 1.
- [ ] On an interrupt or terminate signal the command stops the Rex event process, clears all 32 keys, restores the deck logo, closes the device and exits with code 0; a second signal during this does not start a second cleanup.
- [ ] On an unexpected internal error the command prints the error, attempts the same cleanup, and exits with code 1.
- [ ] When the deck adapter reports `slow-encoder`, the command prints one warning line saying key drawing will be slow.
- [ ] **[REAL: real deck, real Rex, user at desk]** Started from the project folder in a terminal where `rex` is not on the search path, with the deck attached, Rex running and the Elgato app closed, the deck shows the agent keys and control row within 3 seconds, and no slow-encoder warning is printed.
- [ ] **[REAL: real deck, user at desk]** Pressing Ctrl-C makes the deck show its logo, the command exits with code 0, and another program opens the deck straight afterwards without an error.

## As the user, I want AgentDeck to wait for and recover the deck and Rex by itself so that I never have to restart it after an unplug or a Rex restart

```yaml
linear_id:
linear_url:
epic: Run, exit and recover
priority: 2
labels: [Feature, Runtime]
status: Backlog
```

**Ref:** S13. **Modules:** M7, M5. **Specification:** section 2.4, A11, section 8.1, T6.

The deck library has no plug or unplug notifications, so AgentDeck retries every 2 seconds. Rex gives no history after a reconnect, so AgentDeck re-reads everything. Each condition is announced once, not on every retry. If the real-deck check shows the library cannot reopen the deck inside one process, that returns to Planning.

### Acceptance Criteria

- [ ] When opening the deck returns `not-found` at start, the command prints one line saying no Stream Deck XL was found and that it is waiting, retries every 2 seconds without printing again, and when an open succeeds draws all 32 keys.
- [ ] When opening returns `in-use` at start, the command prints one line saying the deck is in use by another program and that the Elgato Stream Deck app is the likely cause and must be quit, then retries every 2 seconds without printing again.
- [ ] When opening returns `failed` at start, the command prints one line containing the library's message and retries every 2 seconds without printing again.
- [ ] When the deck adapter reports `lost` while running, the command prints one line, keeps running, and retries opening every 2 seconds; on success it sets the brightness level that was in effect before the loss and draws all 32 keys with the current state.
- [ ] When the Rex adapter reports `disconnected` while running, or Rex cannot be reached at start, key 0 shows a notice face reading `REX` / `NOT` / `REACHABLE`, keys 1 to 23 are dark, `APPROVE`, `DENY`, `STOP` and `NEXT` are dim, `BRIGHT` stays lit, and one line is printed.
- [ ] While Rex is unreachable the command tries to connect every 2 seconds; on success it reads a fresh snapshot, shows the agent keys from that snapshot, and prints one line saying Rex is connected.
- [ ] While Rex is unreachable, pressing any key from 0 to 30 makes no call that sends keys or jumps.
- [ ] Losing the deck does not stop the Rex connection, and losing Rex does not close the deck.
- [ ] **[REAL: real deck, user at desk]** Starting `agentdeck` while another program holds the deck prints the in-use line and does not exit or crash; once the other program releases the deck, the keys appear within 5 seconds.
- [ ] **[REAL: real deck, user at desk]** Unplugging the deck while running prints one line and the command keeps running; within 5 seconds of plugging it back in, all keys show the current state at the earlier brightness.
- [ ] **[REAL: real deck, real Rex, user at desk]** Stopping the local Rex server while running shows the notice on key 0 within 5 seconds; after the server is started again the agent keys return within 5 seconds and match what Rex reports.

## As the user, I want a Brightness key so that I can dim or brighten the deck without leaving my work

```yaml
linear_id:
linear_url:
epic: Run, exit and recover
priority: 4
labels: [Feature, Deck]
status: Backlog
```

**Ref:** S14. **Module:** M5. **Specification:** D10, A8.

Four fixed levels: 100, 70, 40 and 15 percent. Nothing is remembered between runs.

### Acceptance Criteria

- [ ] Each time the `agentdeck` command starts, the deck brightness is set to 70 and the `BRIGHT` key shows `70%`, whatever level was in use in an earlier run. (Reopening the deck after a loss within one run keeps the current level, as defined in S13.)
- [ ] Each press of `BRIGHT` moves one step through 70, 40, 15, 100 and back to 70, sets the deck to that level, and redraws the `BRIGHT` key with the new percentage.
- [ ] Pressing `BRIGHT` redraws no key other than key 31 and makes no call to Rex.
- [ ] `BRIGHT` works the same whether or not an agent is selected and whether or not Rex is reachable.
- [ ] **[REAL: real deck, user at desk]** Four presses of `BRIGHT` produce four visibly different brightness levels and return the deck to the level it started at, with the percentage on the key matching each step.
