import { expect, test } from 'vitest';
import { analyzeSource } from './analyze.ts';
import { crapScore, failing, type FileCoverage, MeasurementError, scoreAll } from './score.ts';

test.each([
  { complexity: 1, covered: 1, total: 1, crap: 1 },
  { complexity: 5, covered: 0, total: 1, crap: 30 },
  { complexity: 6, covered: 0, total: 4, crap: 42 },
  { complexity: 10, covered: 0, total: 1, crap: 110 },
  { complexity: 10, covered: 1, total: 2, crap: 22.5 },
  { complexity: 30, covered: 1, total: 1, crap: 30 },
  // 1 - 0.8 is not exact in floating point; the score must still be exactly 30.
  { complexity: 25, covered: 8, total: 10, crap: 30 },
])('scores C=$complexity with $covered/$total covered as $crap', (example) => {
  expect(crapScore(example.complexity, example.covered, example.total)).toBe(example.crap);
});

test.each([
  [0, 1, 1],
  [1.5, 1, 1],
  [1, 2, 1],
  [1, -1, 1],
  [1, 0, 0],
  [Number.NaN, 0, 1],
])('rejects impossible counts C=%d, %d of %d', (complexity, covered, total) => {
  expect(() => crapScore(complexity, covered, total)).toThrow(MeasurementError);
});

const BRANCHY = 'export function f(a: number) {\n  return a ? 1 : 2;\n}\n';
const LOOPS = `export function f(a: number) {\n${'  while (a) a--;\n'.repeat(4)}}\n`;
const at = (line: number, column: number) => ({ loc: { start: { line, column } } });
const covered = (change: Partial<FileCoverage> = {}): Record<string, FileCoverage> => ({
  'src/a.ts': {
    fnMap: { 0: at(1, 29) },
    f: { 0: 1 },
    branchMap: { 0: at(2, 9) },
    b: { 0: [1, 0] },
    ...change,
  },
});
const score = (text: string, coverage: Record<string, FileCoverage>) =>
  scoreAll([analyzeSource('src/a.ts', text)], coverage);

test('uses branch outcomes when a function has them', () => {
  expect(score(BRANCHY, covered())).toMatchObject([
    { id: 'src/a.ts#f', basis: 'branch-outcomes', covered: 1, total: 2, crap: 2.5 },
  ]);
});

test('a function at exactly 30 fails the gate; one below it passes', () => {
  const coverage = covered({ f: { 0: 0 }, branchMap: {}, b: {} });
  const five = score(LOOPS, coverage);
  const four = score(LOOPS.replace('  while (a) a--;\n', ''), coverage);

  expect(five).toMatchObject([{ complexity: 5, basis: 'function-hit-fallback', crap: 30 }]);
  expect(failing(five)).toHaveLength(1);
  expect(four).toMatchObject([{ complexity: 4, crap: 20 }]);
  expect(failing(four)).toEqual([]);
});

test('the gate uses the unrounded score', () => {
  const [info] = score(BRANCHY, covered());
  if (!info) throw new Error('nothing scored');

  expect(failing([{ ...info, crap: 29.999999 }])).toEqual([]);
  expect(failing([{ ...info, crap: 30.000001 }])).toHaveLength(1);
  expect(failing([{ ...info, crap: Number.NaN }])).toHaveLength(1);
});

test.each<[string, Record<string, FileCoverage>, RegExp]>([
  ['no data for the file', {}, /no coverage data/],
  ['no entry for the function', covered({ fnMap: {} }), /0 coverage entries/],
  ['an entry in the wrong place', covered({ fnMap: { 0: at(1, 28) } }), /no known function/],
  [
    'two entries for the function',
    covered({ fnMap: { 0: at(1, 29), 1: at(1, 29) }, f: { 0: 1, 1: 1 } }),
    /2 coverage entries/,
  ],
  ['a missing branch', covered({ branchMap: {}, b: {} }), /0 branch outcomes measured, 2 in/],
  ['a dropped branch outcome', covered({ b: { 0: [1] } }), /1 branch outcomes measured, 2 in/],
  ['a branch outside any function', covered({ branchMap: { 0: at(4, 0) } }), /no known function/],
  ['a missing counter', covered({ f: {} }), /invalid coverage counter/],
  ['a negative counter', covered({ b: { 0: [1, -1] } }), /invalid coverage counter/],
  [
    'a covered file that is not in src/',
    { ...covered(), 'src/gone.ts': { fnMap: {}, f: {}, branchMap: {}, b: {} } },
    /not in the source inventory/,
  ],
])('rejects %s', (_, coverage, message) => {
  expect(() => score(BRANCHY, coverage)).toThrow(message);
});

test('rejects a project without functions', () => {
  expect(() => score('export const x = 1;', {})).toThrow('No production functions found');
});

test('orders by score, then by identity', () => {
  const text = 'export const b = () => 1;\nexport const a = () => 1;\nexport const c = () => 1;';
  const coverage = covered({
    fnMap: { 0: at(1, 23), 1: at(2, 23), 2: at(3, 23) },
    f: { 0: 1, 1: 1, 2: 0 },
    branchMap: {},
    b: {},
  });

  expect(score(text, coverage).map(({ name }) => name)).toEqual(['c', 'a', 'b']);
});
