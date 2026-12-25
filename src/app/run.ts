import { parseArgs } from 'node:util';
import type { DeckLibrary } from '../deck/adapter.ts';
import { Controller } from '../layout/controller.ts';
import { Rex } from '../rex/adapter.ts';
import { locateRex } from '../rex/locate.ts';
import type { ProcessRunner } from '../rex/processes.ts';
import { DeckLink } from './deck-link.ts';
import { RexLink } from './rex-link.ts';
import { UsageLink } from './usage-link.ts';

/** What the command needs from the computer. Tests replace it. */
export interface System {
  print: (line: string) => void;
  /** The value of the PATH environment variable. */
  searchPath: string | undefined;
  home: string;
  deckLibrary: DeckLibrary;
  processes: ProcessRunner;
  /** Gives what Claude Code answers to `/usage`. */
  readUsage: () => Promise<string>;
  /** Calls the handler every time the user or the system asks the command to stop. */
  onStopRequest(handler: () => void): void;
  /** Calls the handler with every error that nothing else handled. */
  onInternalError(handler: (error: unknown) => void): void;
}

const USAGE = 'Usage: agentdeck [--rex <path to the rex program>]';

/** Runs the command until it is asked to stop. Gives its exit code. */
export async function run(args: string[], system: System): Promise<number> {
  const options = readOptions(args);
  if (options === undefined) {
    system.print(USAGE);
    return 2;
  }
  const { searchPath, home } = system;
  const rex = locateRex({ override: options.rex, searchPath, home });
  if (!rex.found) {
    system.print(`Could not find the rex program. Looked for: ${rex.tried.join(', ')}`);
    return 1;
  }
  return show(new Rex(rex.path, system.processes), system);
}

async function show(rex: Rex, system: System): Promise<number> {
  const { promise: stopped, resolve: stop } = Promise.withResolvers<number>();
  system.onStopRequest(() => {
    stop(0);
  });
  system.onInternalError((error) => {
    system.print(`Unexpected error: ${error instanceof Error ? error.stack : String(error)}`);
    stop(1);
  });
  const controller = new Controller(rex, system.print);
  const rexLink = new RexLink(rex, controller, system.print);
  const deckLink = new DeckLink(system.deckLibrary, controller, system.print);
  const usageLink = new UsageLink(system.readUsage, controller, system.print);
  const exitCode = await stopped;
  usageLink.stop();
  rexLink.stop();
  await deckLink.stop();
  return exitCode;
}

function readOptions(args: string[]): { rex?: string | undefined } | undefined {
  try {
    return parseArgs({ args, options: { rex: { type: 'string' } } }).values;
  } catch {
    return undefined;
  }
}
