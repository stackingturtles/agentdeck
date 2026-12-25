# Answering and stopping

APPROVE and DENY answer a permission prompt of the selected Claude Code agent, once, if it is a prompt that AgentDeck knows. For other prompts they show the pane and answer nothing. STOP ends the agent's turn. Stories S08 to S11.

## Sub-features

- `approve-once`: APPROVE lets the action happen, with one key sent.
- `approve-mode`: the permission mode stays the same, and a second request asks again.
- `approve-queued`: with two prompts in a row, each press answers one, if there is more than a second between them.
- `answer-pause`: for a second after an answer APPROVE and DENY are dim and ignored, so that a quick second press cannot answer a prompt that the user has not seen.
- `deny`: the action does not happen, and the agent still takes new instructions.
- `stop`: the turn ends and the key says IDLE within 5 seconds. For an idle agent nothing is sent.
- `control-unknown`: questions and the prompt about trusting a folder are left unanswered, and the pane is shown.
- `control-codex`: nothing is sent to a Codex agent.
- `control-none-selected`: with nothing selected the keys do nothing.
- `control-safe`: nothing is started outside Rex during the run.

## How to get to it (user POV)

- Press an agent's key, then APPROVE, DENY or STOP: the first, second and fourth key of the bottom row.

## Driving it with verify.ts

Preconditions: the baseline.

- **Claude Code.** Run `verify.ts control`. It has throwaway agents ask to write files, ask a question and ask for trust, and presses the keys. All checks above except `control-codex` pass.
- **Codex.** Run `verify.ts agents`. The check `control-codex` passes.
- **At the desk.** Steps 6, 7 and 8 of the [desk checklist](../desk-checklist.md).

## Gotchas

- Known prompts are recognised by their wording. An update of Claude Code can change it. APPROVE then shows the pane and sends nothing, which is safe, but the checks fail until the new wording has been captured.
- Never type text and Enter into an agent that is asking for permission. The Enter says yes. The harness refuses to.
- Leave more than a second between two answers. A press that comes sooner is ignored without a word.
- At the desk, look for the white border before pressing.
