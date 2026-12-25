import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));

/** Runs the real entry point, with a fake deck and a `rex` program that only ever fails. */
function start(env: Record<string, string> = {}) {
  const child = spawn(
    process.execPath,
    [
      '--import',
      path('fake-deck-library.ts'),
      path('../../src/main.ts'),
      '--rex',
      '/usr/bin/false',
    ],
    { env: { HOME: '/nonexistent', ...env }, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let output = '';
  const opened = new Promise<void>((resolve) => {
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      output += text;
      if (output.includes('Opened')) {
        resolve();
      }
    });
  });
  const ended = new Promise<{ code: number | null; output: string }>((resolve) => {
    child.once('close', (code) => {
      resolve({ code, output });
    });
  });
  return { child, opened, ended };
}

const HANDED_BACK = 'Asked of the deck: clear, logo, close\n';

test.each(['SIGINT', 'SIGTERM', 'SIGHUP'] as const)(
  'on %s the program hands the deck back and exits with code 0',
  async (signal) => {
    const { child, opened, ended } = start();
    await opened;
    child.kill(signal);
    const { code, output } = await ended;

    expect(code).toBe(0);
    expect(output).toContain(HANDED_BACK);
  },
);

test('on an unexpected error the program prints it, hands the deck back and exits with code 1', async () => {
  const { code, output } = await start({ AGENTDECK_TEST_ERROR: 'yes' }).ended;

  expect(code).toBe(1);
  expect(output).toContain('Unexpected error: Error: a mistake in the program');
  expect(output).toContain(HANDED_BACK);
});
