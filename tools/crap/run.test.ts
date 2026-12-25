/** Runs the real collector and the real Vitest/Istanbul provider on small throwaway projects. */
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { SHAPES } from './fixture.ts';
import { collect, report } from './run.ts';

const PROJECT = path.resolve(import.meta.dirname, '../..');
const PASSING_TEST = `import { expect, test } from 'vitest';
import { arrow } from '../src/shapes.ts';
test('arrow', () => { expect(arrow(2)).toBe(2); });
`;
let root: string;

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};

beforeEach(() => {
  // Inside the project, so that the fixture finds node_modules.
  mkdirSync(path.join(PROJECT, 'reports'), { recursive: true });
  root = mkdtempSync(path.join(PROJECT, 'reports/crap-selftest-'));
  copyFileSync(path.join(PROJECT, 'vitest.config.ts'), path.join(root, 'vitest.config.ts'));
  write('src/shapes.ts', SHAPES);
  write('test/shapes.test.ts', PASSING_TEST);
});

afterEach(() => {
  rmSync(root, { recursive: true });
});

test('measures every kind of function, including in files no test imports', () => {
  write('src/nested/unused.ts', SHAPES);

  const { functions, summary, run } = collect(root).report;
  const find = (id: string) => functions.find((info) => info.id === id);

  expect(summary).toMatchObject({ files: 2, functions: 40 });
  expect(run.tests).toEqual({ total: 1 });
  expect(find('src/shapes.ts#arrow')).toMatchObject({ covered: 1, total: 2, crap: 2.5 });
  expect(find('src/shapes.ts#curried')).toMatchObject({ basis: 'function-hit-fallback', crap: 2 });
  expect(find('src/nested/unused.ts#busy')).toMatchObject({ covered: 0, total: 12, crap: 182 });
});

test('the command exits 2 when an untested function scores exactly 30, and 0 once tested', () => {
  const loops = `export function f(a: number) {\n${'while (a) a--;\n'.repeat(4)}}\n`;
  write('src/shapes.ts', `export const arrow = (x: number) => x;\n${loops}`);
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, [path.join(PROJECT, 'tools/crap/cli.ts'), ...args], {
      cwd: root,
      encoding: 'utf8',
    });

  const failed = cli('collect', 'reports/first');
  expect(failed.stdout).toMatch(/FAIL +30\.00 +5 +0\/1 \(hit\) +src\/shapes\.ts#f/);
  expect(failed.status).toBe(2);
  expect(readFileSync(path.join(root, 'reports/first/report.txt'), 'utf8')).toContain('FAIL');

  write(
    'test/f.test.ts',
    `import { expect, test } from 'vitest';
import { f } from '../src/shapes.ts';
test('f', () => { expect(f(1)).toBeUndefined(); });`,
  );
  expect(cli('collect').status).toBe(0);

  const stale = cli('report', 'reports/first');
  expect(stale.stderr).toContain('INVALID MEASUREMENT: Stale run');
  expect(stale.status).toBe(1);
});

test('a report can be rebuilt from an unchanged run, with the same result', () => {
  const { run } = collect(root);
  const file = path.join(run, 'report.json');
  const before = readFileSync(file, 'utf8');
  rmSync(file);

  report(root, run);

  expect(readFileSync(file, 'utf8')).toBe(before);
});

test.each([
  ['source', 'src/shapes.ts'],
  ['a test', 'test/shapes.test.ts'],
  ['configuration', 'vitest.config.ts'],
])('a run is stale once %s has changed', (_, file) => {
  const { run } = collect(root);
  appendFileSync(path.join(root, file), '\n');

  expect(() => report(root, run)).toThrow('Stale run');
});

test('rejects tampered evidence and unfinished runs', () => {
  const { run } = collect(root);
  const manifest = path.join(run, 'manifest.json');
  const text = readFileSync(manifest, 'utf8');

  writeFileSync(manifest, text.replace('"complete"', '"incomplete"'));
  expect(() => report(root, run)).toThrow('did not finish');

  writeFileSync(manifest, text);
  appendFileSync(path.join(run, 'coverage/coverage-final.json'), ' ');
  expect(() => report(root, run)).toThrow('was changed after the run');
});

test.each([
  ['failing tests', PASSING_TEST.replace('toBe(2)', 'toBe(3)'), /tests failed/],
  [
    'tests without assertions',
    "import { test } from 'vitest';\ntest('x', () => {});",
    /tests failed/,
  ],
  ['skipped tests', PASSING_TEST.replace('test(', 'test.skip('), /Skipped tests.*arrow/],
  ['focused tests', PASSING_TEST.replace('test(', 'test.only('), /tests failed/],
  [
    'source that changes while the tests run',
    `import { appendFileSync } from 'node:fs';\n${PASSING_TEST}
test('edit', () => {
  appendFileSync(new URL('../src/shapes.ts', import.meta.url), ' ');
  expect(1).toBe(1);
});`,
    /changed while the tests were running/,
  ],
])('rejects a run with %s', (_, text, message) => {
  write('test/shapes.test.ts', text);

  expect(() => collect(root, 'reports/run')).toThrow(message);
  expect(() => report(root, 'reports/run')).toThrow('did not finish');
});

test('rejects a run without tests', () => {
  rmSync(path.join(root, 'test/shapes.test.ts'));

  expect(() => collect(root)).toThrow('tests failed');
});

test.each([
  ['an ignored function', '/* istanbul ignore next */\nexport function g(): void {}'],
  ['an ignored branch', 'export function g(a: number) { /* istanbul ignore else */ if (a) a++; }'],
  ['a #private method', 'export class A { #g(): void {} g(): void { this.#g(); } }'],
])('rejects %s instead of leaving it out', (_, text) => {
  appendFileSync(path.join(root, 'src/shapes.ts'), `${text}\n`);

  expect(() => collect(root)).toThrow(/coverage entries instead of 1|branch outcomes measured/);
});

test('rejects source files it cannot measure', () => {
  write('src/extra.js', 'export const g = () => 1;');
  expect(() => collect(root)).toThrow('src/extra.js: only .ts files');

  rmSync(path.join(root, 'src/extra.js'));
  symlinkSync('shapes.ts', path.join(root, 'src/link.ts'));
  expect(() => collect(root)).toThrow('src/link.ts: not a regular file');
});

test('writes only to a new directory inside reports/ or coverage/', () => {
  write('reports/used/keep.txt', 'keep');
  const outside = mkdtempSync(path.join(tmpdir(), 'crap-outside-'));
  symlinkSync(outside, path.join(root, 'coverage'));

  expect(() => collect(root, 'reports/used')).toThrow('already exists');
  expect(() => collect(root, 'src/run')).toThrow('not inside');
  expect(() => collect(root, 'reports')).toThrow('not inside');
  expect(() => collect(root, 'reports/../../run')).toThrow('not inside');
  expect(() => collect(root, 'coverage/run')).toThrow('not inside');
  expect(existsSync(path.join(outside, 'run'))).toBe(false);
  rmSync(outside, { recursive: true });
});
