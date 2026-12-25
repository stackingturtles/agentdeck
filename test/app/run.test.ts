import { expect, test } from 'vitest';
import { run } from '../../src/app/run.ts';

test('the placeholder command says it is not built and reports failure', () => {
  const lines: string[] = [];

  expect(run((line) => lines.push(line))).toBe(1);
  expect(lines).toEqual(['agentdeck is not built yet']);
});
