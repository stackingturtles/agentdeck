import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { locateRex } from '../../src/rex/locate.ts';

const INSTALLED =
  'Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex';

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'agentdeck-locate-'));
});

afterEach(() => {
  rmSync(home, { recursive: true });
});

function program(path: string, mode = 0o755): string {
  const full = join(home, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, '', { mode });
  return full;
}

const searchPath = (...folders: string[]) => folders.map((folder) => join(home, folder)).join(':');

test('prefers the given path, then the search path, then the installed one', () => {
  const installed = program(INSTALLED);
  const onPath = program('bin/rex');
  const given = program('elsewhere/my-rex');

  expect(locateRex({ override: given, searchPath: searchPath('bin'), home })).toEqual({
    found: true,
    path: given,
  });
  expect(locateRex({ searchPath: searchPath('empty', 'bin'), home })).toEqual({
    found: true,
    path: onPath,
  });
  expect(locateRex({ searchPath: searchPath('empty'), home })).toEqual({
    found: true,
    path: installed,
  });
  expect(locateRex({ home })).toEqual({ found: true, path: installed });
});

test('passes over files that cannot be run, and folders', () => {
  program('notes/rex', 0o644);
  mkdirSync(join(home, 'folders/rex'), { recursive: true });
  const real = program('bin/rex');

  expect(locateRex({ searchPath: searchPath('notes', 'folders', 'bin'), home })).toEqual({
    found: true,
    path: real,
  });
});

test('says where it looked when there is no rex', () => {
  expect(locateRex({ searchPath: `:${searchPath('empty')}`, home })).toEqual({
    found: false,
    reason: 'rex-not-found',
    tried: ['rex on the search path', join(home, INSTALLED)],
  });
});

test('does not replace a given path that is wrong with another rex', () => {
  program('bin/rex');
  const override = join(home, 'missing/rex');

  expect(locateRex({ override, searchPath: searchPath('bin'), home })).toEqual({
    found: false,
    reason: 'rex-not-found',
    tried: [override],
  });
});
