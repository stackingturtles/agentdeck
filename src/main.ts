#!/usr/bin/env node
import { homedir } from 'node:os';
import { run } from './app/run.ts';
import { deckLibrary } from './deck/adapter.ts';
import { systemProcesses } from './rex/processes.ts';

const exitCode = await run(process.argv.slice(2), {
  print(line) {
    console.log(line);
  },
  searchPath: process.env['PATH'],
  home: homedir(),
  deckLibrary,
  processes: systemProcesses,
  onStopRequest(handler) {
    // SIGHUP is sent when the terminal is closed.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      process.on(signal, handler);
    }
  },
  onInternalError(handler) {
    process.on('uncaughtException', handler);
  },
});
process.exit(exitCode);
