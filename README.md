# AgentDeck

See and control the coding agents running in [Rex](https://www.superlogical.com/rex) from an Elgato Stream Deck XL.

![The deck with a row of agents, the control keys and the Claude usage](assets/deck.png)

_Drawn by AgentDeck's own renderer, with made-up projects._

## What it does

- **One key per agent.** Every Claude Code and Codex pane on the local Rex server gets a key with its state, project and number of subagents. Agents that need you come first.
- **Tap to jump.** Tapping a key selects the agent, shows its pane and brings Rex to the front.
- **Control row.** These act on the selected agent:

  | Key     | What it does                                                  |
  | ------- | ------------------------------------------------------------- |
  | APPROVE | Says yes, once, to the permission prompt the agent is showing |
  | DENY    | Refuses that prompt                                           |
  | STOP    | Interrupts the agent while it is working                      |
  | NEXT    | Goes to the next agent that is waiting for you                |
  | BRIGHT  | Changes the brightness of the deck                            |

- **Claude usage.** The last column shows how much of your session, weekly and weekly Fable limits is used. It is refreshed every 5 minutes and uses no tokens.

APPROVE and DENY only answer permission prompts that AgentDeck recognises. For anything else, such as a question, they take you to the pane instead. Codex agents are shown and can be jumped to, but not approved, denied or stopped.

## What you need

- A Mac with Apple silicon
- A Stream Deck XL (32 keys), with the Elgato Stream Deck app closed, as only one program can use the deck
- Rex, with Remote Control on in the Rex app
- Node 24.17 or later in the 24 line
- Claude Code at `~/.local/bin/claude`, signed in to a subscription, for the usage keys. Without it they stay dark

It was built and tried with Rex 1.0.1 and Claude Code 2.1.358. It reads the prompts and reports of those programs, so a later version may need changes here.

## Install and run

```sh
git clone https://github.com/stackingturtles/agentdeck.git
cd agentdeck
npm ci
make build
npm run --silent agentdeck
```

Press Ctrl-C to stop. If `rex` is not found, add `-- --rex <path to the rex program>`.

To start it at login and restart it after a crash:

```sh
scripts/login-item.sh install    # "uninstall" undoes this
```

Its log is `~/Library/Logs/agentdeck.log`. Run `install` again after a new build or a Node upgrade.

## Development

`make help` lists the commands. The tests need no deck and no Rex. [AGENTS.md](AGENTS.md) describes the source layout and the rules for changes.

## Licence

[MIT](LICENSE). Copyright (c) 2026 [Stacking Turtles Ltd](https://stackingturtles.io).

AgentDeck is not affiliated with or endorsed by Elgato, Anthropic, OpenAI or the makers of Rex.
