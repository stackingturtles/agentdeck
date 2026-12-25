# Start and exit

The user starts one command in the project folder, and the deck shows their agents. Ctrl-C hands the deck back, showing its logo. Story S12.

## Sub-features

- `start-usage`: an unknown option prints how to use the command, and exits with code 2.
- `start-lines`: within 3 seconds the command names the deck and says how many agents there are.
- `start-encoder`: there is no warning about slow drawing.
- `deck-in-use`: if another program holds the deck, the command says so, waits, and takes over when it is free.
- `exit-code`: Ctrl-C ends it with code 0, also when pressed twice.
- `exit-deck-free`: another program can open the deck straight away.
- `exit-logo`: the deck shows its logo. Desk only.

## How to get to it (user POV)

- Run `node dist/main.js` in the project folder, in any terminal, whether or not `rex` is on its search path.
- Press Ctrl-C in that terminal.

## Driving it with verify.ts

Preconditions: the baseline.

- **All but the logo.** Run `verify.ts start`. It starts the command without `rex` on its search path, a second one next to it, and stops both. All checks named above pass.
- **At the desk.** Steps 1, 2, 10 and 12 of the [desk checklist](../desk-checklist.md). The deck lights up within 3 seconds, and shows its logo after Ctrl-C.

## Gotchas

- The Elgato app holds the deck whenever it runs, also with its window closed.
- The journey interrupts the process directly. Ctrl-C in a real terminal is checked at the desk.
