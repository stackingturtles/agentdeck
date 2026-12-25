#!/usr/bin/env node
import { homedir } from 'node:os';
import { join } from 'node:path';
import { run } from './app/run.ts';
import { deckLibrary } from './deck/adapter.ts';
import { systemProcesses } from './rex/processes.ts';

// Answered by Claude Code itself, so this uses no tokens. Hooks and MCP servers would only slow it.
const USAGE_ARGS = [
  ...['-p', '/usage', '--no-session-persistence', '--strict-mcp-config'],
  ...['--settings', '{"disableAllHooks":true}'],
];

const exitCode = await run(process.argv.slice(2), {
  print(line) {
    console.log(line);
  },
  searchPath: process.env['PATH'],
  home: homedir(),
  deckLibrary,
  processes: systemProcesses,
  readUsage: () => systemProcesses.run(join(homedir(), '.local/bin/claude'), USAGE_ARGS, 60_000),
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
