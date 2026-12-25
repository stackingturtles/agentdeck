# AgentDeck

AgentDeck (`agentdeck`) shows the coding agents running in the local Rex server on a Stream Deck XL and lets the user jump to, approve, deny or stop them from the deck. TypeScript on Node 24, macOS arm64 only.

This project follows the development process in `/Users/ijonas/proj/devproc/process.md` (devproc 1.4.0, with its default verification profile `shared-verification-v1`). This file records what is specific to this project.

## Planning documents

- `PLANNING_DIR` is `<project-root>/docs/<increment>/`, one folder per increment, unless the parent's brief names another absolute path. The current increment is `docs/rex-agent-deck/`.
- It holds exactly `specification.md` (source of truth), `user-stories.md` and `build-plan.md`. Resolve the paths, including symlinks, and stop if they lead outside `PLANNING_DIR`.
- Only PLANNER edits them, during Planning. Everyone else reads them. If they conflict, or the work needs something they do not say, stop and return through the parent; a change starts in the specification, and the other two are realigned to it.
- `/Users/ijonas/stackingturtles/agentdeck` is a symlinked path to this same directory, not a second copy.

## Commands

Set up with `npm ci` (Node 24.17 or later in the 24 line). It installs only into `node_modules/`. Versions are pinned exactly in `package.json` and `package-lock.json`.

| Command                                    | What runs                                                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `make help`                                | Lists the targets                                                                                                |
| `make build`                               | `tsc -p tsconfig.build.json`, `src/` to `dist/`                                                                  |
| `make test`                                | Vitest on `test/**/*.test.ts`. Needs no deck and no Rex                                                          |
| `make lint`                                | ESLint with type-aware typescript-eslint rules, warnings fail                                                    |
| `make static-analysis`                     | `tsc --noEmit` on all code, then Knip for unused files, exports and dependencies                                 |
| `make format`                              | Prettier, rewrites files                                                                                         |
| `make format-check`                        | Prettier, check only                                                                                             |
| `make dependency-audit`                    | `npm audit`, all dependencies, any severity fails. Sends the dependency list to the npm registry. Reviewing only |
| `make quality-crap-test`                   | Tests the CRAP tooling in `tools/crap/`                                                                          |
| `make quality-crap [OUTPUT=reports/<new>]` | Runs the unit tests with coverage and scores every function                                                      |
| `make quality-crap-report RUN=<run>`       | Rebuilds the reports of an earlier run, if nothing has changed since                                             |

After `make build`, start the program from this folder with `npm run --silent agentdeck -- <options>` or `node dist/main.js <options>`. `scripts/login-item.sh install` starts it at login through a LaunchAgent and restarts it after a crash (`uninstall` undoes that; log in `~/Library/Logs/agentdeck.log`). The user asked for this on 2026-12-25, ahead of the planning documents, which still list it as deferred. While it is loaded it holds the deck, so uninstall it before running the verification skill, and reinstall after `make build` or a Node upgrade. Do not install a machine-wide command (`npm link`, `npm -g`) without the user's explicit go-ahead.

While editing and fixing, the coder runs only the affected tests with `node_modules/.bin/vitest run test/<file>.test.ts` and reports the remaining gates as pending. One verification owner then runs `make lint`, `make static-analysis`, `make format-check` and `make quality-crap` once per frozen candidate. That coverage run executes every unit test and fails if one fails, so it is also the test gate. A check that could not run has not passed.

Generated output stays in its normal place and is not committed: `dist/`, `coverage/`, `reports/`, `node_modules/`.

## Source layout

| Folder                    | Specification module                            | Only place that may import                      |
| ------------------------- | ----------------------------------------------- | ----------------------------------------------- |
| `src/deck/`               | M1 Deck adapter                                 | `@elgato-stream-deck/*`, `@julusian/jpeg-turbo` |
| `src/render/`             | M2 Key-face renderer                            | `@napi-rs/canvas`                               |
| `src/rex/`                | M3 Rex adapter                                  | `node:child_process`                            |
| `src/agents/`             | M4 Agent state model and ordering               |                                                 |
| `src/layout/`             | M5 Layout and selection controller              |                                                 |
| `src/control/`            | M6 Control actions and prompt recognition       |                                                 |
| `src/usage/`              | Claude usage figures (not in the specification) |                                                 |
| `src/app/`, `src/main.ts` | M7 App shell and the command's entry point      |                                                 |

ESLint enforces the import column. Create a folder when its first file is written. Tests mirror `src/` under `test/`; fakes and fixtures live there too, never in `src/`.

- Import local files with their `.ts` extension. The build rewrites it.
- Only type syntax that can be erased is allowed: no enums, namespaces or constructor parameter properties.
- In `src/`, use the `private` keyword, not `#private` methods, and put decision logic (`?:`, `??`, loops and so on) inside functions, not at module level or in class field initialisers. The CRAP tooling cannot measure those and fails if it finds them.
- `test.only`, skipped tests in a CRAP run, and tests without assertions fail.
- Vitest may print an `ExperimentalWarning` about `stripTypeScriptTypes`. It is expected: `vitest.config.ts` uses that Node function to keep coverage positions exact.

## CRAP policy

**Every function in `src/` must have an unrounded CRAP score strictly below 30. Exactly 30 fails.** There are no exclusions, no baseline and no "no worse than before" rule. If a function cannot meet this or cannot be measured, return to Planning.

Profile `agentdeck-typescript-v1`, implemented in `tools/crap/`:

- **Score:** `complexity² × (1 − coverage)³ + complexity`.
- **Functions:** every function with a body in every file under `src/`, imported by a test or not: declarations, function expressions, arrow functions, methods, constructors, getters and setters. Nested functions are scored separately. Overload signatures, abstract methods and types have no body and are not functions.
- **Complexity:** 1, plus 1 for each `if`, `?:`, loop, `catch`, non-default `case`, `&&`, `||`, `??`, `&&=`, `||=`, `??=`, default value and `?.`. These are the rules of ESLint's `complexity` rule, and the self-tests compare the two.
- **Coverage basis:** the share of Istanbul branch outcomes taken (both sides of `if` and `?:`, each `case`, each operand of `&&`, `||` and `??`, each default value) during `make quality-crap`'s unit-test run. Loops, `catch`, `?.` and logical assignment add complexity but have no branch outcome. A function without branch outcomes counts as covered if it was called; reports mark these `(hit)`. Real-hardware runs do not count.
- **Invalid runs:** failed, skipped or missing tests, files changed during or after the run, altered evidence, and any function or branch that does not match the source exactly. Coverage ignore comments therefore fail the run.
- **Output:** a new directory in `reports/crap/` with `report.txt`, `report.json`, `manifest.json`, the test log and raw coverage. `OUTPUT` must be a new directory inside `reports/` or `coverage/`.
- **Exit codes** of `node tools/crap/cli.ts`: 0 pass, 1 no valid measurement, 2 gate failed. Make reports any failure as its own exit code, so read the printed message.

## Roles and stages

- The five role agents (`devproc:planner`, `coder`, `researcher`, `reviewer`, `infra`) and the `devproc` plugin must stay enabled. They do not delegate. Their limits are instructions, not a sandbox.
- **Setup** (coder) configures the tooling described here. **Coding** (coder, on the Opus model) follows the build plan, tests every acceptance criterion, simplifies with `code-simplifier`, runs the affected tests and maintains the verification skill. **Reviewing**: the verification owner runs the candidate checks above, the verification skill's journeys and `make dependency-audit` once; three fresh read-only reviewers then decide code review, acceptance-criterion tests and verification-skill relevance in parallel from that evidence. Findings follow the process's review loop: one batch per round to the same coder, one evidence refresh by the owner, closure by the reviewer who raised each finding, and a user decision after two fix rounds. The coder makes every fix. A bug fix or minor enhancement may take the process's small-change lane once the user accepts its change brief.
- One writer at a time in this checkout.

**Verification skill.** `skills/verify-agentdeck/SKILL.md`, with its feature map in `skills/verify-agentdeck/features/`. `node skills/verify-agentdeck/scripts/verify.ts all` runs the journeys that need no person, on the real deck and a separate Rex server; `desk-checklist.md` is for the user at the desk. Evidence goes to `reports/verify/`. The coder keeps it current with `maintain-verification-skill` when behaviour changes. Its scripts are covered by lint, static analysis and formatting, but are not in the CRAP scope, which is `src/`.

## Limits on what agents may do

- **Git:** local commits only, as stories complete. No remotes, pushes or publishing unless the user asks.
- **Real Rex:** follow "Throwaway rules for real-Rex work" in `docs/rex-agent-deck/build-plan.md`. Never send keys to a pane outside the throwaway session.
- **Real deck:** do not open it unless the brief says so. Checks marked "user at desk" wait for the user.
- Do not change `~/.claude`, Rex configuration or macOS settings, and install nothing outside this folder, without the user's explicit authorisation for that exact action.

## Reports and records

> Report progress and review findings in conversation by default. Do not create extra agent-authored Markdown progress logs, status reports, review reports, or ledgers in `docs/`, `docs/reviews/`, or elsewhere in the checkout. Such process records need explicit permission or the agreement approved during Setup and belong under the approved external `ARTIFACT_DIR`. Normal build outputs, coverage, caches, logs, tool-generated reports, and owned temporary files may use standard project/tool locations without a separate artifact agreement. Permission to implement or review is not blanket permission to create additional process documents.

The approved external root is `/Users/ijonas/.local/state/agent-workflows/agentdeck/`, for code-review ledgers only. Each run gets its own `ARTIFACT_DIR`, `<root>/<run-id>/`, named in the brief, with the ledger in its `reviews/` folder. Do not touch other runs. No retention period has been agreed, so do not delete ledgers. Make targets do not write there.
