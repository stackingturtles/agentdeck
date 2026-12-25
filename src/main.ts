#!/usr/bin/env node
import { run } from './app/run.ts';

process.exitCode = run((line) => {
  console.error(line);
});
