import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';
import { analyzeSource } from './analyze.ts';
import { SHAPES } from './fixture.ts';

test('lists every function with a body, with complexity and expected branch outcomes', () => {
  const { functions, problems } = analyzeSource('src/shapes.ts', SHAPES);

  expect(problems).toEqual([]);
  expect(
    functions.map(({ name, kind, complexity, outcomes }) => [name, kind, complexity, outcomes]),
  ).toEqual([
    ['overloaded', 'FunctionDeclaration', 2, 2],
    ['arrow', 'ArrowFunction', 2, 2],
    ['curried', 'ArrowFunction', 1, 0],
    ['curried.<anonymous>', 'ArrowFunction', 1, 0],
    ['<anonymous>', 'ArrowFunction', 1, 0],
    ['<anonymous>.<anonymous>', 'ArrowFunction', 1, 0],
    ['<anonymous>.<anonymous>.<anonymous>', 'ArrowFunction', 2, 2],
    ['<anonymous>', 'ArrowFunction', 1, 0],
    ['<anonymous>.<anonymous>', 'ArrowFunction', 1, 0],
    ['Base.constructor', 'Constructor', 4, 4],
    ['Base.get value', 'GetAccessor', 1, 0],
    ['Base.set value', 'SetAccessor', 2, 2],
    ['Base.stream', 'MethodDeclaration', 1, 0],
    ['Base.handler', 'ArrowFunction', 2, 2],
    ['method', 'MethodDeclaration', 5, 5],
    ['inner', 'FunctionExpression', 1, 0],
    ['busy', 'FunctionDeclaration', 13, 12],
    ['busy.<anonymous>', 'ArrowFunction', 1, 0],
    ['busy.<anonymous>', 'ArrowFunction', 2, 2],
    ['<anonymous>', 'ArrowFunction', 1, 0],
  ]);
});

test('counts complexity exactly as ESLint does', () => {
  const messages = new Linter().verify(
    SHAPES,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        rules: { complexity: ['error', 0] },
      },
    ],
    'shapes.ts',
  );
  // ESLint also reports class field initialisers, which hold no decisions of their own here.
  const eslint = messages
    .filter(({ message }) => !message.startsWith('Class field initializer'))
    .map(({ message }) => Number(/complexity of (\d+)/.exec(message)?.[1]));
  const ours = analyzeSource('src/shapes.ts', SHAPES).functions.map((info) => info.complexity);

  expect(eslint.sort()).toEqual(ours.sort());
});

test('gives repeated names their own identity, unaffected by line changes', () => {
  const ids = (text: string) => analyzeSource('src/a.ts', text).functions.map(({ id }) => id);
  const text = 'export const f = () => [() => 1, () => 2];';

  expect(ids(text)).toEqual(['src/a.ts#f', 'src/a.ts#f.<anonymous>', 'src/a.ts#f.<anonymous>~2']);
  expect(ids(`\n\n${text}`)).toEqual(ids(text));
});

test.each([
  'export const x = process.pid ? 1 : 2;',
  'export class A { x = process.pid || 1; }',
  'for (const x of [1]) console.log(x);',
])('reports decision logic outside any function: %s', (text) => {
  expect(analyzeSource('src/a.ts', text).problems).toHaveLength(1);
});
