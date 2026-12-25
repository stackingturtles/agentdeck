# Rex Agent Deck: specification of work

| | |
|---|---|
| Increment | Rex Agent Deck (`rex-agent-deck`) |
| Product name | AgentDeck (command: `agentdeck`) |
| Revision | 1, drafted 2026-12-25 |
| Status | Revision 1 accepted by the user on 2026-12-25 (section 7, "Specification acceptance"), with one amendment (D17) and three clarifications accepted the same day. |
| Source of truth | This document. `user-stories.md` and `build-plan.md` are derived from it. |

How to read this document: sections 1 to 4 say what is being built. Section 5 shows it. Sections 6 to 9 record what was decided, what is only assumed, and what is still open. Sections 10 and 11 say how we will know it works.

Three labels are used throughout and are not interchangeable:

- **Decision**: the user chose it (section 7).
- **Verified**: observed on this Mac on 2026-12-25 during the authorised spikes (section 12).
- **Assumption**: proposed by the planner or the parent session; not chosen by the user (section 8).

---

## 1. Problem and intended outcome

### Problem

The user runs several coding agents at once in Rex, spread over sessions, tabs and panes. An agent that stops to ask for permission, asks a question or finishes its turn is easy to miss, and answering it means finding the right pane first.

### Original request

> "I've just attached a Stream Deck XL with 32 keys to this Mac. Please try and detect it and build me a solution that allows me to control my agents that I'm running in Rex, similar to the Vibe Deck app."

### Intended outcome

The user starts one command, `agentdeck`. The Stream Deck XL then shows every agent at a glance, puts the ones that need the user first, takes the user to an agent's pane with one tap, and lets the user approve, deny or stop the selected Claude Code agent from the deck.

### Product reference

Vibe Deck (https://getvibedeck.com/) is inspiration only: state-coloured keys, answer keys, tap to focus. Its layout, artwork and wording are not copied. The layout in this document is our own.

---

## 2. What is included in this increment

### 2.1 Agent keys

- One key for every agent pane across all sessions on the local Rex server. (Decision D7, D8)
- Each key shows the agent's state as a colour, the project name, and the number of subagents. (Decision D7)
- Claude Code and Codex panes both get a key. (Decision D3, D13)
- Keys fill the top three rows, 24 keys, in needs-you order: agents that need the user come first. (Decision D10)
- Keys update on their own as agents change state, appear and disappear.

### 2.2 Tap to jump

Tapping an agent key does three things (Decision D11):

1. selects that agent for the control row;
2. shows its pane in the Rex app;
3. brings Rex to the front, even if the user is in another app.

### 2.3 Control row

The bottom row holds five control keys. Unused keys stay dark. (Decision D10)

| Control key | What it does | Works for |
|---|---|---|
| Approve | Sends a one-time "yes" to the selected agent, only when that agent shows a permission prompt AgentDeck recognises. It never chooses "always allow". For any other prompt (for example trust-folder) it jumps the user to the pane and sends nothing. (Decision D12) | Claude Code only (D13) |
| Deny | Sends Escape to the selected agent. (Decision D12; when it is allowed to act is Assumption A5) | Claude Code only (D13) |
| Stop | Sends Escape to the selected agent to interrupt a running turn. (Decision D7; details are Assumption A6) | Claude Code only (D13) |
| Next waiting | Selects and jumps to the next waiting agent. (Decision D10; details are Assumption A7) | Any agent |
| Brightness | Changes the deck's brightness. (Decision D10; details are Assumption A8) | n/a |

### 2.4 Running and recovering

- AgentDeck is a command the user starts themselves. (Decision D4)
- It drives the deck directly over USB and owns all 32 keys. The Elgato app is not involved. (Decision D1)
- On exit it clears the deck, hands it back and releases the device. (Assumption A11)
- If the deck is unplugged, or Rex cannot be reached, AgentDeck says so clearly and recovers by itself when they return. (Assumption A11)

---

## 3. Modules

The work is split into seven modules. Each can be built and checked on its own. Only two of them touch the outside world, and both are kept thin (Decision D15).

```mermaid
flowchart LR
    deck[("Stream Deck XL")]
    rex[("Rex server and Rex app")]

    subgraph agentdeck["AgentDeck"]
        da["M1 Deck adapter"]
        kr["M2 Key-face renderer"]
        ra["M3 Rex adapter"]
        sm["M4 Agent state model and ordering"]
        lc["M5 Layout and selection controller"]
        ca["M6 Control actions and prompt recognition"]
        sh["M7 App shell (agentdeck command)"]
    end

    deck -- "key presses" --> da
    da -- "key images, brightness" --> deck
    rex -- "status snapshot and events" --> ra
    ra -- "jump, key presses to a pane" --> rex

    ra --> sm --> lc
    da --> lc
    lc --> kr --> da
    lc --> ca --> ra
    sh -. "starts, wires, recovers" .-> da
    sh -.-> ra
```

| Module | Responsibility | How it is checked on its own |
|---|---|---|
| **M1 Deck adapter** | The only code that talks to the Stream Deck library. Finds and opens the XL, sets brightness, draws a key image, reports key presses, reports loss of the device, and clears and releases it on close. | Unit tests against a fake device object. Real-hardware check in the verification run. |
| **M2 Key-face renderer** | Turns a description of a key face (colour, texts, count, selected or not) into a 96 x 96 image. No device and no Rex knowledge. | Unit tests on the produced image and on text fitting. Saved images can be looked at. |
| **M3 Rex adapter** | The only code that talks to Rex. One interface for: reading the current agent panes, following changes, jumping to a pane, and sending the allowed key presses to a pane. Hides how Rex is reached (Assumption A2). | Unit tests against a fake Rex (recorded outputs). Real-Rex check in the verification run. |
| **M4 Agent state model and ordering** | Keeps the list of agents from a snapshot plus events: state, what it is blocked on, project name, subagent count. Produces the needs-you order and the overflow count. Pure logic. | Unit tests with recorded status records and event sequences. |
| **M5 Layout and selection controller** | Decides what all 32 keys show, tracks the selected agent, and turns a key press into an intent (select and jump, approve, deny, stop, next waiting, brightness). Works out which keys changed so only those are redrawn. Pure logic. | Unit tests: given agents and presses, expect faces and intents. |
| **M6 Control actions and prompt recognition** | Decides, from the selected agent's fresh status, whether Approve, Deny or Stop may act and exactly which keys to send; otherwise falls back to a jump or to nothing. Holds the list of recognised prompts. | Unit tests over every state and prompt kind, including the unsafe ones. Real prompts in the verification run. |
| **M7 App shell** | The `agentdeck` command: start-up checks, wiring, plain messages in the terminal, clean exit, and the retry loops for a lost deck or lost Rex. | Unit tests with both adapters faked. Start, stop and recovery in the verification run. |

---

## 4. Exclusions and deferrals

### Deferred to later increments (Decision D7, D8, D3, D4)

- Launching new agents from the deck.
- Canned prompts.
- Usage meters.
- Dictation.
- Starting automatically at login.
- Agents on a remote Rex host (for example `Minime`).
- Control-row actions for agents other than Claude Code. Codex is status-and-jump only in this version.
- Agents other than Claude Code and Codex.

### Not part of this increment (boundaries set by the planner so the work stays bounded; see section 8)

- Answering an agent's question from the deck. A question prompt is shown as blocked; Approve and Deny do not answer it.
- Any "always allow", "accept edits" or permission-mode change. AgentDeck never selects these.
- Sending free text to an agent.
- Paging or scrolling through more than 24 agents (Assumption A4).
- Stream Deck models other than the XL, and more than one deck at a time.
- Working alongside the Elgato app. The two cannot share the deck (accepted cost of D1).
- Settings files, saved preferences, or any stored state between runs.
- Animations and blinking keys.
- Changing the user's `~/.claude/settings.json`, Claude Code hooks, or Rex configuration (Decision D6).
- Pushing to a remote git host or publishing a package (Decision D14).

---

## 5. Visual material

### 5.1 Deck layout

The deck is 8 keys wide and 4 high. Key numbers are the device's own: 0 is top-left, 7 top-right, 24 bottom-left, 31 bottom-right (verified).

| | col 0 | col 1 | col 2 | col 3 | col 4 | col 5 | col 6 | col 7 |
|---|---|---|---|---|---|---|---|---|
| **Row 0** agent area | 0: agent 1 | 1: agent 2 | 2: agent 3 | 3: agent 4 | 4: agent 5 | 5: agent 6 | 6: agent 7 | 7: agent 8 |
| **Row 1** agent area | 8: agent 9 | 9: agent 10 | 10: agent 11 | 11: agent 12 | 12: agent 13 | 13: agent 14 | 14: agent 15 | 15: agent 16 |
| **Row 2** agent area | 16: agent 17 | 17: agent 18 | 18: agent 19 | 19: agent 20 | 20: agent 21 | 21: agent 22 | 22: agent 23 | 23: agent 24 |
| **Row 3** control row | 24: **Approve** | 25: **Deny** | 26: dark | 27: **Stop** | 28: dark | 29: **Next waiting** | 30: dark, or "+N more" | 31: **Brightness** |

- "agent 1" is the first agent in needs-you order. Agent keys fill left to right, then top to bottom. Empty agent keys are dark.
- That the top three rows are agent keys and the bottom row is the control row is Decision D10. The exact key each control sits on, the gaps between them, and the "+N more" indicator on key 30 are Assumption A9.

### 5.2 An agent key

```
+----------------+        +----------------+        +================+
| agentdeck    2 |        | billing-api    |        ‖ agentdeck    2 ‖
|                |        |                |        ‖                ‖
|   PERMISSION   |        |    WORKING     |        ‖   PERMISSION   ‖
|                |        |     codex      |        ‖                ‖
+----------------+        +----------------+        +================+
 amber background          blue background           selected: bright border
 project name, top left    no subagents: no number
 subagent count, top right "codex" tag on Codex keys
```

Project name, state colour and subagent count are Decision D7. The state word, the "codex" tag and the selection border are Assumption A10.

### 5.3 States and colours

| Order | State | Meaning | Word on key | Colour (proposed) |
|---|---|---|---|---|
| 1 | Blocked | The agent is waiting for the user. Three kinds: permission, question, sign-in. | PERMISSION, QUESTION or SIGN-IN | Amber |
| 2 | Error | The agent reported an error. | ERROR | Red |
| 3 | Done | The agent finished its turn. | DONE | Green |
| 4 | Working | The agent is busy. | WORKING | Blue |
| 5 | Idle | The agent is doing nothing. | IDLE | Dark grey |
| | (no agent) | Empty agent key or unused control key. | none | Black (dark) |

The "Order" column is the needs-you order (Assumption A3). The colours are proposals (Assumption A10); the set of states comes from Rex (verified).

Control keys are lit only when pressing them would do something for the selected agent, and dim otherwise (Assumption A10).

### 5.4 What happens when Approve is pressed

```mermaid
flowchart TD
    press["Approve pressed"] --> sel{"Is an agent selected?"}
    sel -- no --> none["Send nothing. Brief 'not available' feedback on the key."]
    sel -- yes --> cc{"Is it a Claude Code agent?"}
    cc -- "no (Codex)" --> none
    cc -- yes --> fresh["Read that pane's status from Rex again, now"]
    fresh --> blocked{"Is it blocked?"}
    blocked -- no --> none
    blocked -- yes --> rec{"Is it a permission prompt<br/>AgentDeck recognises?"}
    rec -- yes --> send["Send the verified one-time 'yes' keys to that pane only"]
    send --> watch["Watch for the status to change; show success or failure on the key"]
    rec -- "no: trust-folder, question, sign-in, or anything unknown" --> jump["Send nothing. Jump the user to the pane."]
```

Rules behind the picture:

- The check uses status read at the moment of the press, not what the key showed a moment ago. (Derived from D12.)
- "Recognised" is a short allow-list. A prompt shape is added to it only after it has been approved correctly on a real Claude Code prompt. Everything else is unrecognised. (Derived from D12; see open question T3.)
- The keys sent must approve once and leave the agent's permission mode unchanged. (D12; see open question T1.)
- **How "success or failure" is decided (planner clarification, 2026-12-25; accepted by the user on 2026-12-25, see section 7).** The face tells the user whether the press worked. After Approve or Deny sends keys, success is shown as soon as the agent's main status is no longer blocked, **or** it is blocked on something other than what was answered: its message or report time has changed since the read made just before sending. This covers queued prompts, where the next prompt appears at once and the agent never leaves blocked (observed during the build). Failure is shown only when the same, unchanged block is still there 5 seconds after the send. In neither case is anything sent again. Stop is not affected.
- **Answer pause (Decision D17).** For one second after Approve or Deny has sent an answer, a press of either key is ignored, whichever agent is selected: nothing is read, nothing is sent, and there is no jump. The pause starts at the send and applies only when keys were actually sent. It does not shorten the rule that a control action in progress blocks further sends; whichever ends later applies. Stop, agent keys, Next waiting and Brightness are not affected. This stops a quick double press from answering a second, queued prompt the user has not seen.
- **Faces during the answer pause.** Approve and Deny both show their dim face for the length of the pause, because a press would do nothing, except that the key that was pressed still shows its "ok" or "failed" feedback when that is due. An ignored press changes nothing on the deck and prints nothing. When the pause ends each key returns to its normal lit or dim face.

### 5.5 What happens when an agent key is tapped

```mermaid
flowchart LR
    tap["Agent key tapped"] --> select["Mark agent as selected (border moves to this key)"]
    select --> show["Ask the Rex app to show the pane's session and tab, and focus the pane"]
    show --> front["Bring Rex to the front"]
    show -- "Rex app not controllable" --> warn["Keep the selection. Show a brief failure on the key and a message in the terminal."]
```

---

## 6. Glossary

| Term | Meaning |
|---|---|
| **AgentDeck** | The product described here. |
| **Deck** | The user's Stream Deck XL: 32 keys in 4 rows of 8, each with a small screen. |
| **Key** | One physical button on the deck. |
| **Key face** | The picture currently shown on a key. |
| **Session, tab, pane** | Rex's three levels: a session holds tabs, a tab holds panes. A pane is one terminal. (Rex's own technical names for tab and pane are "window" and "block".) |
| **Agent** | A coding assistant running in a pane and reporting its status to Rex. In this increment: Claude Code or Codex. |
| **Agent pane** | A pane in which an agent is running. One agent pane gives one agent key. |
| **Agent area** | The top three rows of the deck, 24 keys. |
| **Agent key** | A key in the agent area that stands for one agent. |
| **Control row** | The bottom row of the deck. |
| **Control key** | A key in the control row: Approve, Deny, Stop, Next waiting, Brightness. |
| **State** | What an agent says it is doing: blocked, error, done, working or idle. |
| **Blocked** | The agent cannot continue without the user. It has a kind: permission, question or sign-in. |
| **Waiting agent** | An agent whose state is blocked. |
| **Needs-you order** | The order of agent keys: the agents that most need the user come first. |
| **Subagent** | A helper task an agent has started and reports on separately. |
| **Subagent count** | The number of subagents shown on an agent key. |
| **Selected agent** | The one agent the control row acts on. At most one. Chosen by tapping its key or by Next waiting. |
| **Jump** | Showing an agent's pane in the Rex app and bringing Rex to the front. |
| **Permission prompt** | An agent asking the user to allow one action, such as writing a file. |
| **Recognised prompt** | A permission prompt whose shape AgentDeck knows and for which a safe one-time "yes" has been proven. |
| **Approve** | Answering a recognised prompt with a one-time "yes". |
| **Deny** | Refusing a permission prompt. |
| **Stop** | Interrupting an agent's running turn. |
| **Overflow** | The agents that do not fit when there are more than 24. |
| **Verification run** | A separate check of the built program on the real deck and the real Rex, as opposed to unit tests with fakes. |

---

## 7. Decisions and approvals

All decisions below were made by **the user (project owner)** on **2026-12-25**, in three interview rounds run by the parent session and relayed to the planner. In each round the user answered "Yes to all", accepting the recommended answer as worded. D17 was decided later the same day; its origin is given in its row. The scope of each approval is the text in the row and nothing wider.

| ID | Decision | Scope and notes |
|---|---|---|
| D1 | **Direct control.** AgentDeck drives the deck directly over USB and owns all 32 keys. No Elgato app is involved. | Accepted cost: the Elgato app cannot use the deck at the same time. |
| D2 | **Stack.** TypeScript on Node 24 with `@elgato-stream-deck/node`. | Other libraries are not decided (Assumption A12). |
| D3 | **Agents.** Claude Code only in the first increment; other agents in later increments. | Refined by D13. |
| D4 | **How it runs.** A command the user starts themselves (`agentdeck`). | Auto-start at login is deferred. |
| D5 | **Device smoke test authorised.** | One-off; done. Results in section 12. Does not authorise later hardware runs by itself. |
| D6 | **Source of agent state.** Rex's built-in agent status is the only source of agent state. The user's `~/.claude/settings.json` hooks are left untouched. | |
| D7 | **First-increment features.** In: a live key for every agent pane across all local Rex sessions (state colour, project name, subagent count), sorted so agents that need the user come first; tap to jump to that pane; a small control row acting on the selected agent (approve, deny, stop). Deferred: launching new agents, canned prompts, usage meters, dictation, auto-start at login. | |
| D8 | **Local only.** The local Rex server only. The remote host (`Minime`) is a later increment. | |
| D9 | **Rex live spike authorised.** | One-off; done. Results in section 12. |
| D10 | **Layout.** The top three rows (24 keys) are agent keys, sorted needs-you first. The bottom row holds Approve, Deny, Stop, "next waiting agent" and brightness, with unused keys dark. | Exact positions within the bottom row are not decided (A9). |
| D11 | **Tap.** Tapping an agent key selects it for the control row, shows its pane in Rex and brings Rex to the front, even if the user is in another app. | |
| D12 | **Approve and Deny.** Approve sends a one-time "yes" only, and only when the selected agent shows a permission prompt AgentDeck recognises. It never chooses "always allow". For anything unrecognised (such as trust-folder) it jumps the user to the pane instead. Deny sends Escape. | When Deny may act is not decided (A5). |
| D13 | **Codex.** Codex panes are shown as status-and-jump keys. The control row works for Claude Code only in this version. | |
| D14 | **Documents and git.** Planning documents live in the project at `docs/rex-agent-deck/`. A git repository is created there during Setup. The coder may make local commits as stories complete. No pushes or remotes unless the user asks. | |
| D15 | **Quality gate.** The process's complexity-and-coverage gate (CRAP score under 30) applies to all production code. The deck and Rex sit behind thin adapters that are unit-tested with fakes and checked on the real hardware in a separate verification run. | Detail in section 11. |
| D16 | **Model for coding.** Coding work is to be done with the Opus model. | An instruction for how Coding is delegated; it does not change the product. |
| D17 | **Answer pause.** For one second after Approve or Deny has sent an answer, a press of either key is ignored. | Decided 2026-12-25 after revision 1 was accepted, as a direct answer to a question from the parent session (see "Amendment and clarifications accepted after revision 1" below). Covers Approve and Deny only. Detail in 5.4. |

### User observation (not a decision)

During the authorised smoke test, the user confirmed by eye that the test faces drawn on the deck appeared upright, and pressed a key that the test program read. Relayed by the parent session, 2026-12-25.

### Specification acceptance

| Revision | Date | Reviewer | Outcome | Scope |
|---|---|---|---|---|
| 1 | 2026-12-25 | the user (project owner) | **Accepted.** | See below. |

How it was obtained: the parent session presented the revision 1 review (What / Why / How, the top three assumptions, the layout, the state colours, and the defaults U1 to U4 worded as "Defaults you accept with revision 1 (overrule any of them)") and asked "Does revision 1 match what you want?" together with two go-aheads. The user's reply, verbatim, as relayed by the parent:

> "You have my full go-ahead to build the user stories, the build plan, the project setup, go through coding, and get to real deck verification, where you'll probably need my help. You have full authorisation, and you have permission to set up any dependencies that you need."

Scope of this acceptance and authorisation:

- Revision 1 of this specification, as written. The user overruled none of the defaults, so U1 to U4 stand as presented (section 9.1).
- Continue through user stories, the build plan, Setup, Coding, and up to real-deck verification, which is done with the user's help.
- Installing the dependencies the project needs is authorised.
- Not covered, because the reply does not mention them: a machine-wide `agentdeck` command (U4 still needs a later explicit go-ahead), and pushes, remotes or publishing (D14, local commits only, stands). Deployment is not covered.

### Amendment and clarifications accepted after revision 1

On 2026-12-25, during Coding, the parent session asked the user:

> "Quick double press: if an agent has two prompts queued, pressing Approve twice within about a quarter of a second approves both, the second one unseen. Should Approve and Deny ignore further presses for one second after an answer? I recommend yes."

With it, the parent listed three planner clarifications in plain words: "ok" once the answered prompt is gone even if another waits behind it; the number counts only subagents, not background commands; a crashed agent disappears even if Rex still lists it.

The user's reply, verbatim, as relayed by the parent:

> "yes to the one second delay, and the clarifications are fine"

Recorded from that reply, reviewer the user (project owner), 2026-12-25:

| What | Where | Status |
|---|---|---|
| Answer pause of one second for Approve and Deny | D17, section 5.4 | Accepted amendment to revision 1. Scope: exactly as worded in 5.4; nothing wider. |
| "ok" is shown once the answered prompt is gone, even if another prompt waits behind it | Section 5.4 | Planner clarification, accepted. |
| The subagent count counts only subagents, not background commands | A14 | Planner clarification, accepted. |
| A crashed agent's key disappears even if Rex still lists its status | Section 8.1 | Planner clarification, accepted. |

The faces shown during the answer pause (section 5.4) were chosen by the planner to agree with the existing rules; that detail was not put to the user.

### Review-record agreement

The parent proposed keeping code-review records outside the repository, under `~/.local/state/agent-workflows/agentdeck/`. The user's reply above gave the go-ahead and raised no objection to that proposal. No process records are kept inside the repository.

---

## 8. Constraints and assumptions

### 8.1 Constraints

These follow from the decisions or from verified facts.

**Environment**

- Target: this Mac (macOS 27.2, arm64), Node 24, one Stream Deck XL (2022 model), Rex 1.0.1 running locally.
- The deck can be opened by one program at a time (verified). The Elgato app must not be running while AgentDeck runs.
- The `rex` program is not on the default path outside Rex terminals (verified). AgentDeck must find it itself.
- Jumping needs the Rex app's Remote Control setting to be on (currently on), and the Rex app has to be looked up afresh each time, because its identifier changes when it reconnects (verified).

**Safety**

- AgentDeck sends only two things into a pane: Escape, and the verified one-time approval keys. Only to the selected pane. Never free text. Never an option that changes what the agent is allowed to do later.
- Approve acts on status read at the moment of the press.
- AgentDeck makes no network connections of its own, talks only to the local Rex server and the local deck, and stores nothing on disk.
- It does not change Claude Code settings, hooks or Rex configuration (D6).

**Behaviour required by how the deck library works (verified)**

- Redraw only keys whose face changed. A full redraw of 32 keys costs about 90 to 110 ms.
- Listen for device errors; the library drops them silently otherwise.
- The library has no plug-in or unplug notifications; AgentDeck must notice loss and retry by itself.
- Keep pending drawing bounded: when a key changes several times quickly, only the latest face is sent.
- Ask for the deck to be cleared and restored on exit; the library does not do it unprompted.
- Detect and report if the fast image encoder failed to load, because the fallback is slow.

**Behaviour required by how Rex works (verified)**

- Rex sends no history and no starting snapshot. On every connect and reconnect, read the full state first, then apply events.
- Treat an unknown state as idle and an unknown blocked kind as "not said", as Rex's own documentation instructs.
- Ignore the connect and disconnect events that AgentDeck's own Rex calls cause.
- Panes that report no status are not agents and get no key.
- Rex keeps a crashed agent's status record for a while (at least 25 seconds observed after a forced kill; see 9.2.1, T5). A pane whose status record belongs to a process that is no longer running is not shown as an agent, even though Rex still reports the record. Rex remains the only source of agent state (D6): this check only discards a record whose owner has gone; it never creates or changes a state. (Planner clarification, 2026-12-25; accepted by the user on 2026-12-25, see section 7.)

**Process**

- Local git repository, local commits as stories complete, no pushes or remotes (D14).
- Coding is done with the Opus model (D16).
- Every production function must have an unrounded CRAP score under 30 (D15, section 11).
- Nothing is installed outside the project folder, and no system or global setting is changed, without the user's explicit authorisation for that exact action.

### 8.2 Assumptions

None of these were chosen by the user. Each is a default the specification adopts so the work is bounded. The user accepted revision 1 with them as working defaults (section 7); any of them can be changed by a revision. They are listed with the most consequential first.

| ID | Assumption | Origin | If it is wrong |
|---|---|---|---|
| A1 | **Safe answers exist and can be recognised.** For Claude Code's ordinary permission prompts there is a key sequence that approves exactly once without changing the agent's permission mode, Escape cleanly refuses such a prompt, and AgentDeck can reliably tell these prompts apart from all others. To tell them apart it may, at the moment of the press, also read the selected pane's visible text through Rex; the status record alone may not be enough, and Rex's documentation says its message text is not meant to be interpreted. | Planner. Partly verified: one approval worked, but that agent was afterwards in "accept edits" mode for an unexplained reason; refusing with Escape has not been observed. | Approve and/or Deny become jump-only for the affected prompts, and the user answers in Rex. This is the built-in fallback, so nothing unsafe ships, but the control row is worth less. |
| A2 | **Rex is reached through its command-line program.** AgentDeck follows changes with one long-lived `rex events --all --json` process, reads state with `rex` calls, and acts by running `rex` commands, all behind the Rex adapter (M3). | Parent recommendation. Individual calls verified; long-running behaviour not. | The Rex adapter is rewritten to use Rex's WebSocket control API. More build work; no change to what the user sees or to the other modules. |
| A3 | **Needs-you order.** Blocked first (permission, question, sign-in together), then error, then done, then working, then idle. Within a group the order is fixed and does not depend on report times (proposed: project name, then pane), so keys do not move without reason. Because Rex keeps an agent "done" until its next turn (verified), finished agents stay ahead of working ones until the user gives them something to do; AgentDeck keeps no "already seen" memory of its own. | Parent recommendation, extended by planner. | The order rule changes in one module (M4). If the user wants "done" to fade once looked at, AgentDeck needs its own "seen" marker, which is a small addition to scope. |
| A4 | **More than 24 agents.** The 24 highest in needs-you order are shown, and one key in the control row shows how many more exist. No paging. | Parent recommendation. | Paging or a second page becomes a new feature in a later revision. |
| A5 | **When Deny acts.** Deny follows the same gate as Approve: it sends Escape only when the selected Claude Code agent shows a recognised permission prompt. On any other blocked prompt it jumps and sends nothing (Escape on the trust-folder prompt may quit the agent). Otherwise it does nothing. | Planner. D12 says only "Deny sends Escape". | If the user wants Deny to send Escape in any state, the gate is removed; Deny and Stop then do the same thing. |
| A6 | **When Stop acts.** Stop sends Escape only when the selected agent is Claude Code and is working. It does nothing when no agent is selected, the agent is Codex, or the agent is not working. | Parent recommendation (Escape; nothing when unselected or not Claude Code), narrowed by planner (working only). | If Stop should act in other states, the gate widens; the risk is an Escape landing on a prompt where it means something else. |
| A7 | **Next waiting.** The key selects and jumps to the next blocked agent after the selected one in key order, and wraps round. It considers all blocked agents, including Codex and those in overflow. It is dim when no agent is blocked. | Planner. | The rule changes in M5 only. |
| A8 | **Brightness.** Each press steps through a few fixed levels and wraps. Brightness starts at a fixed default on each run and is not remembered. | Planner. | A different control (for example two keys) changes the control row layout. |
| A9 | **Control row positions.** As drawn in 5.1: Approve 24, Deny 25, Stop 27, Next waiting 29, overflow indicator 30, Brightness 31, with gaps so Stop is not next to Deny. | Planner. | Positions change in M5 only. |
| A10 | **Key faces.** Colours as in 5.3. Each agent key also shows a short state word so colour is not the only cue. Codex keys carry a small "codex" tag. The selected agent has a bright border, and the selection follows the agent when keys reorder. Control keys are lit only when they would act. A press gives brief visual feedback, including a distinct "failed" or "not available" cue. | Planner. | Appearance changes in M2 and M5 only. |
| A11 | **Start, exit and recovery.** If no deck is found at start, AgentDeck says so and waits for one. If the deck is held by another program, it names the likely cause (the Elgato app). On Ctrl-C or a terminate signal it clears the deck, restores the logo and releases the device. If the deck is unplugged it retries until it is back, then redraws everything. If Rex is unreachable the agent area shows a clear notice, control keys go dim, and AgentDeck reconnects and re-reads state by itself. | Parent recommendation, detailed by planner. Unplug and replug behaviour is untested. | If the library cannot recover from an unplug inside one process, recovery may mean AgentDeck restarting itself or asking the user to restart it. |
| A12 | **Other libraries.** Key images are drawn with `@napi-rs/canvas` and encoded with `@julusian/jpeg-turbo`, as in the smoke test. | Planner, from the verified spike. | Setup may choose alternatives; only M1 and M2 are affected. |
| A13 | **What counts as an agent pane.** A pane with a status record whose program is `claude-code` or `codex`. Other programs that report status are ignored. Panes not placed in any tab are not shown. | Planner. | The filter changes in M4. |
| A14 | **An agent's state and subagent count.** The key's state is the agent's main status record. The subagent count is the number of that pane's separately reported tasks that are subagents and are currently working or blocked; zero shows no number. A task is taken to be a subagent when its record ID has the subagent form seen in the build: the letter `a` followed by 16 lowercase hexadecimal characters. Other tasks, such as background shell commands (seen as `b` followed by 8 lowercase letters or digits), are not counted. | Planner. Clarified 2026-12-25 from build evidence (9.2.1, T4); the clarification was accepted by the user on 2026-12-25 (section 7). | The ID form is undocumented. If Claude Code changes it, the subagent count disappears from the keys. Nothing else is affected. |
| A15 | **Project name.** The last part of the agent's working folder as Rex reports it. If Rex cannot report it, the session's label is used. Long names are shortened to fit. Two agents in the same project show the same name. | Planner. Working-folder lookup verified. | A second line (for example the session label) is added to the face. |
| A16 | **Jump mechanics.** There is exactly one Rex Mac app on this Mac to control. A jump asks it to show the session and tab, focuses the pane, then brings Rex to the front. If Remote Control is off or the app is not found, the selection still changes, the key shows a failure cue and the terminal explains why. | Planner. Show-tab and bring-to-front verified. | With several Rex apps attached, a rule for choosing one is needed. |
| A17 | **Finding Rex.** AgentDeck uses `rex` from the path if present, otherwise the standard install location, with an optional override given when starting the command. | Planner. | A setting is added. |
| A18 | **Responsiveness targets.** A state change shows on the deck within about one second. A tap brings Rex to the front within about one second. | Planner; consistent with verified timings (Rex reads 20 to 30 ms, about 2.7 ms per key drawn). | The targets are relaxed, or A2 is revisited. |
| A19 | **Terminal output.** AgentDeck prints plain messages: what it connected to, each control action it sent and to which agent, and each problem and recovery. No log files. | Planner. | A log file becomes a later feature. |
| A20 | **Live verification needs the user briefly.** Checking what the deck shows and physical key presses needs a person at the desk for a few minutes, plus a throwaway Claude Code agent in a scratch folder that is safe to approve, deny and stop. | Planner. | Verification relies on saved key images and injected presses only, and physical behaviour rests on the smoke test. |
| A21 | **Not tested from a login item.** Opening the deck worked from a normal terminal inside Rex with no permission prompt. Starting from launchd or a login item is untested and out of scope. | Verified limit. | Matters only for the deferred auto-start feature. |

---

## 9. Unresolved questions

### 9.1 Choices for the user

Each has a default already adopted in section 8. They were put to the user with the revision 1 review on 2026-12-25. The user overruled none, so all four defaults stand.

| ID | Question | Default adopted (stands) |
|---|---|---|
| U1 | Deny and Stop both send Escape. Should each act only where it is safe (Deny on a recognised permission prompt, Stop on a working agent), or in any state? | Only where safe (A5, A6). |
| U2 | A finished agent stays "done", ahead of working agents, until its next turn. Is that acceptable for this increment? | Yes; no "already seen" memory (A3). |
| U3 | May AgentDeck read the selected pane's visible text, at the moment Approve or Deny is pressed, to be sure which prompt it is answering? Agent state on the keys still comes only from Rex status (D6). | Yes, for that check only (A1). |
| U4 | Making `agentdeck` available as a command everywhere on this Mac is an installation outside the project folder. | Not done without the user's explicit authorisation at that time; until then it is started from the project folder. |

### 9.2 Technical questions to settle during the build

These need evidence, not a user decision. If an answer changes scope, behaviour or an assumption above, the specification is revised and reviewed again before the affected work continues.

| ID | Question | Why it matters |
|---|---|---|
| T1 (settled) | What exact key sequence approves a Claude Code permission prompt once, and why was the agent in "accept edits" mode after the spike's approval? | D12 forbids anything that widens permissions. Approve stays jump-only for a prompt until this is proven for it. **Settled, see 9.2.1.** |
| T2 (settled) | Does Escape cleanly refuse a real permission prompt, leaving the agent running and ready for the next instruction? | Deny stays jump-only until proven. **Settled, see 9.2.1.** |
| T3 (settled) | Which prompt shapes go on the recognised list first (file create or edit, shell command, others), and what exactly identifies each? | Defines how useful Approve is on day one. The minimum is the file-write prompt. **Settled, see 9.2.1.** |
| T4 (settled) | How does Claude Code report subagents to Rex, and are their records removed when they finish? | Defines the subagent count (A14). **Settled, see 9.2.1.** |
| T5 (settled) | Does Rex remove an agent's status when the agent exits or crashes, or can a stale record linger? | A dead agent must not keep a key. **Settled, see 9.2.1.** |
| T6 | What does the deck library do on unplug, replug and Mac sleep and wake? | Recovery design (A11). |
| T7 | How does the long-lived Rex event process behave over hours, and when the Rex server restarts? | Reliability of A2. |
| T8 (settled for idle, working and done) | What do Codex panes report in each state? | Codex keys rely on it (D13). **Settled for three states, see 9.2.1.** |

#### 9.2.1 Settled during the build

Evidence reported by Coding and relayed by the parent session, 2026-12-25, with Claude Code 2.1.358 on Rex 1.0.1. Code and fixtures are in local commits `f2173be` and `7426f35` for T1 to T3, and `6a4eab2` and `6b4990f` for T4, T5 and T8. These are build findings, not user decisions. T1 to T3 confirm assumption A1 for the shapes listed; no fallback to jump-only was needed for them. T4 and T5 led to the planner clarifications in A14 and section 8.1.

| ID | Answer | Evidence |
|---|---|---|
| T1 | The one-time approval key is the single character `1`. The "accept edits" mode seen in the spike was not caused by the approval key: that prompt had already been answered when the key arrived, and the stray character reached the input box. How that prompt was answered is not known for certain. | 90 of 90 approvals left the permission mode unchanged. |
| T2 | Yes. Escape refuses the prompt, the action does not run, and the agent stays usable. | 48 of 48 Escape refusals. |
| T3 | Four shapes are proven and on the recognised list: file-write, file-overwrite, file-edit, shell-command. | As above; fixtures in the commits named. |
| T4 | Claude Code reports subagents as task records, and it reports background shell commands as task records too. The only difference seen is the record ID: subagents have `a` followed by 16 lowercase hexadecimal characters; shells have `b` followed by 8 lowercase letters or digits. Counting every task would overstate the count. | 3 subagents plus one background shell gave 4, and the figure stayed at 1 for about 40 seconds after the subagents finished. 5 subagent IDs and 2 shell IDs seen. The ID forms are undocumented. |
| T5 | A normal exit removes the agent's status in about 1 second. After a forced kill, as in a crash, Rex keeps the stale record. | `/exit`, Codex `/quit` and SIGTERM: removed in about 1 second. SIGKILL: record still present after at least 25 seconds. |
| T8 | A real Codex pane is listed as Codex, and its idle, working and done states matched Rex. Blocked and error were not observed for Codex. | One real Codex pane. |

### 9.3 Blockers

None known.

---

## 10. Intended build, installation and runtime outcomes

Target environment for all three: this Mac (macOS 27.2, arm64), Node 24, the attached Stream Deck XL, local Rex 1.0.1 with the Rex app's Remote Control on, Claude Code and Codex available in Rex panes.

### 10.1 Build

From a clean checkout of the local repository, the project's standard commands (defined in Setup):

- install the project's own dependencies into the project folder, using the arm64 prebuilt native parts, with no compiler needed;
- type-check and build with no errors;
- run the unit tests with no deck attached and Rex not running, all passing;
- produce the coverage and complexity measurement, with every production function under CRAP 30 (section 11).

### 10.2 Installation

- After the build, `agentdeck` can be started from the project folder on this Mac.
- It finds the `rex` program without the user setting anything.
- The fast image encoder loads; AgentDeck reports clearly if it did not.
- Nothing is installed outside the project folder and no system setting is changed. Making the command available everywhere is a separate, separately authorised step (U4).

### 10.3 Runtime: what must be observed in the verification run

Each line is something a person or a check can see. Lines marked (user) need the user at the desk (A20). Prompts are produced with a throwaway Claude Code agent in a scratch folder.

**Start and display**

1. With the deck attached, Rex running and the Elgato app closed, starting `agentdeck` lights the deck within a few seconds: one agent key per Claude Code and Codex pane across all local sessions, the control row on the bottom row, every other key dark. (user)
2. Each agent key shows the right project name and a colour and word matching what Rex reports for that pane. Faces are upright and readable. (user)
3. Starting a new Claude Code agent in a new pane makes a new key appear by itself; closing the pane removes it.
4. While an agent works, its key shows working; when the turn ends, done. The change shows within about a second.
5. An agent running subagents shows their number; the number goes when they finish.
6. A Codex pane has a key with its state and a "codex" tag.

**Order and selection**

7. When an agent asks for permission, its key turns to the blocked colour and moves ahead of every key that is not blocked.
8. Tapping an agent key while another app is in front brings Rex to the front showing that agent's session, tab and pane, and the key gains the selection border. (user)
9. When keys reorder, the selection border stays with the same agent.
10. Next waiting moves the selection to the next blocked agent and jumps to it; with no blocked agents the key is dim and does nothing.

**Control row**

11. Approve on a recognised file-write prompt: the file is written, once. The agent's permission mode is the same as before. A second, similar request asks for permission again.
12. Approve on the trust-folder prompt, on a question prompt, and on a Codex agent: nothing is sent to the pane. For the two prompts, the user is taken to the pane.
13. Deny on a recognised permission prompt: the action does not happen, and the agent is still running and usable.
14. Stop on a working Claude Code agent: the turn stops and the key goes to idle.
15. Approve, Deny and Stop with no agent selected: nothing is sent anywhere.
16. Brightness: each press visibly changes the deck's brightness. (user)

**Exit and recovery**

17. Ctrl-C: the deck is cleared and shows its logo, the command exits, and another program can open the deck straight away.
18. Starting `agentdeck` while another program holds the deck: a plain message says the deck is in use and names the likely cause; no crash.
19. Unplugging the deck while running: a plain message in the terminal, no crash. Plugging it back in: the keys return without restarting. (user)
20. Stopping the Rex server while running: the agent area shows a clear "Rex not reachable" notice. Starting it again: the agent keys return by themselves and match Rex.
21. With Remote Control turned off in the Rex app: tapping an agent key still selects it, shows a failure cue and explains in the terminal.

**Checked by unit tests only**

22. More than 24 agents (the top 24 shown, "+N more" on the control row). Setting this up live is impractical.
23. Every combination of state and prompt kind for Approve, Deny and Stop, including unknown states and kinds.

If a prompt shape cannot be proven safe during the build (T1, T2), items 11 and 13 are replaced for that prompt by "jumps to the pane and sends nothing", and the user is told in the handoff. That is a change to the outcome and goes through a specification revision.

---

## 11. CRAP measurement scope and coverage basis

Agreed in D15; tool selection is left to Setup.

- **Rule.** Every eligible function must have an unrounded CRAP score below 30. CRAP combines a function's cyclomatic complexity with how much of it the tests cover: complexity² × (1 − coverage)³ + complexity. A function with no test coverage fails once its complexity reaches 5.
- **Scope.** All production TypeScript that makes up the `agentdeck` program: all seven modules in section 3, including the deck adapter, the Rex adapter and the command's entry point. Nothing in production code is excluded.
- **Not production code.** Tests, test fakes and fixtures, build and tool configuration, and the throwaway spike scripts. Any helper that ships as part of the program counts as production code.
- **Coverage basis.** Per-function coverage from the automated unit-test run only: the tests that run with no deck attached and Rex not running, using fakes for both. Coverage from the real-hardware verification run does not count towards the score.
- **How the adapters meet it.** They are kept thin and are tested against a fake device object and a fake Rex process, so their branches (errors, loss of device, reconnect) are exercised without hardware.
- **Existing debt.** None. The project folder is empty.
- **Unsupported regions.** None known. If the tools chosen in Setup cannot measure some kind of function in this code, that comes back to Planning to be resolved with the user. It is not handled by excluding functions or by a "no worse than before" rule.

---

## 12. Evidence from the authorised spikes

Verified 2026-12-25 on this Mac. These are facts, not decisions.

### Deck and library

- Device: Stream Deck XL 2022 (rev 2), USB 0x0fd9:0x008f, firmware 2.01.002, 32 keys in 8 x 4, key images 96 x 96 pixels. Mac: macOS 27.2 arm64, Node 24.17.0.
- `@elgato-stream-deck/node` 7.9.0, `node-hid` 3.5.0, `@julusian/jpeg-turbo` 3.2.0 and `@napi-rs/canvas` 1.2.1 all installed as arm64 prebuilds. Open, brightness, draw and key events all worked from a plain Node process started inside Rex, with no permission error and no privacy-log entry.
- Key numbering and orientation as in 5.1; key events carry number, row and column.
- Redrawing all 32 keys with fresh faces takes about 90 to 110 ms, about 2.7 ms per key.
- A second program opening the deck fails with "exclusive access and device already open".
- The library has no hot-plug events, drops read errors unless an error listener is attached, does not restore the logo on close unless asked, has an unbounded write queue, and silently falls back to a slow encoder if the fast one fails to load.
- Not tested: unplug and replug; starting from a login item.

### Rex (version 1.0.1, API revision 31)

- Structure: session, then window (tab), then block (pane), each with a stable identifier and a user-editable label. Panes without an agent report no status.
- Agents report status per pane. A status record has a state (working, idle, done, blocked, error), a kind when blocked (permission, question, auth), the program name, an optional message and title, a time, and the owning process. A record with its own identifier is a subagent or background task.
- Programs seen: `claude-code`, `codex`.
- Seen live with Claude Code 2.1.358: blocked/permission "trust this folder"; blocked/permission "approve Write: <path>"; blocked/question with the question and its choices; working with a description of the activity; done after a turn; idle after a stop. Done did not clear when the pane was shown in the app.
- Rex reports a pane's foreground program and its working folder.
- The event stream gives one JSON object per line, including status changed and removed, pane created and closed, session created and destroyed. No replay, no starting snapshot. The stream ends if the server disconnects. Each separate command-line call appears as a client connecting and disconnecting. Local read calls take 20 to 30 ms.
- Rex also documents a WebSocket control API on the local socket, intended for third-party clients.
- Showing a pane's tab in the Rex app works but does not bring Rex to the front; `open -a Rex` afterwards does. These actions need the app's Remote Control setting (on), and the app must be looked up at run time.
- Sending Escape to a pane stopped a running turn (working to idle).
- Sending the digit for "Yes" approved a file-write prompt once (the file was created). Afterwards that agent was in "accept edits" mode for an unexplained reason. Refusing a permission prompt with Escape has not been observed. The trust-folder prompt's default option is "No, exit", so a blind Enter is wrong.
- Rex can return a pane's visible text (documented; not exercised in the spike).
- Rex has no "jump to next blocked agent" action; AgentDeck works it out from status records.
- The `rex` program is not on the default path outside Rex terminals.

### References (read-only, not product source)

- Rex public documentation index: https://www.superlogical.com/rex/docs/llms.txt
- Throwaway smoke-test script and a cached copy of the Rex server's protocol document, both in the parent session's scratch area. They are evidence only and may be cleared; nothing in the product depends on them.

---

## 13. Revision history

| Revision | Date | Change |
|---|---|---|
| 1 | 2026-12-25 | First full draft from the three interview rounds and the two authorised spikes. |
| 1 (record only) | 2026-12-25 | Recorded the user's acceptance of revision 1, its scope, and the review-record agreement. No change to content or meaning. |
| 1 (clarification) | 2026-12-25 | Planner clarification in 5.4 of how Approve and Deny decide success or failure when another prompt is queued. Marked T1, T2 and T3 settled with the build evidence (9.2.1). Not a new revision. The clarification was accepted by the user on 2026-12-25 (section 7). |
| 1 (clarification) | 2026-12-25 | Planner clarifications from build evidence: the subagent count counts only tasks with the subagent ID form (A14); a status record whose owning process has gone is discarded (section 8.1). Marked T4 and T5 settled, and T8 settled for idle, working and done (9.2.1). Not a new revision. Both clarifications were accepted by the user on 2026-12-25 (section 7). |
| 1 (amendment) | 2026-12-25 | User decision D17: a one-second answer pause for Approve and Deny (section 5.4). Accepted by the user as an amendment to revision 1. Recorded the user's acceptance of the three planner clarifications (section 7). |
