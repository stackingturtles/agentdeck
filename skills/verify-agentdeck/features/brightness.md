# Brightness

BRIGHT steps the deck through four levels and says the current one. Story S14.

## Sub-features

- `brightness`: the deck starts at 70 percent; presses give 40, 15, 100 and 70, and the key says so.
- `brightness-visible`: the levels look different. Desk only.

## How to get to it (user POV)

- Press BRIGHT, the last key of the bottom row.

## Driving it with verify.ts

Preconditions: the baseline.

- **Levels.** Run `verify.ts control`. All `brightness` checks pass: each press sets the deck to the level that the key says.
- **At the desk.** Step 9 of the [desk checklist](../desk-checklist.md).

## Gotchas

- The level is not kept when the command ends. It is kept when the deck is unplugged and plugged in again, see [Recovery](./recovery.md).
