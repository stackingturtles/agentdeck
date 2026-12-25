import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import manifest from '../../package.json' with { type: 'json' };
import { run } from '../../src/app/run.ts';
import { agentFace } from '../layout/agents.ts';
import { FakeSystem } from './fake-system.ts';

// Any program will do: the fake never runs it.
const REX = ['--rex', process.execPath];

let system: FakeSystem;

beforeEach(() => {
  vi.useFakeTimers();
  system = new FakeSystem();
  const status = JSON.stringify({
    records: [
      { state: 'idle', app: 'codex', effective_app: 'codex', updated_at: '2026-12-25T12:00:00Z' },
    ],
  });
  system.processes.replies.set(
    'block call -s session:two -b block:cargo program_status --autostart=false',
    () => Promise.resolve(status),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

/** Starts the command and lets it get going. */
async function start() {
  const exit = vi.fn<(code: number) => void>();
  const running = run(REX, system).then(exit);
  await settle();
  return { running, exit };
}

describe('the command', () => {
  test('is declared by the package', () => {
    expect(manifest.bin).toEqual({ agentdeck: 'dist/main.js' });
  });

  test('given an unknown option as a program, prints its usage and exits with code 2', async () => {
    vi.useRealTimers();
    const main = new URL('../../src/main.ts', import.meta.url).pathname;
    const started = promisify(execFile)(process.execPath, [main, '--bogus']);

    await expect(started).rejects.toMatchObject({
      code: 2,
      stdout: 'Usage: agentdeck [--rex <path to the rex program>]\n',
    });
  });

  test.each([[['--bogus']], [['extra']], [['--rex']]])(
    'does not open the deck when it does not understand %j',
    async (args) => {
      expect(await run(args, system)).toBe(2);
      expect(system.lines).toEqual(['Usage: agentdeck [--rex <path to the rex program>]']);
      expect(system.deckLibrary.opened).toEqual([]);
      expect(system.processes.commands).toEqual([]);
    },
  );

  test('says what it connected to and draws every key', async () => {
    await start();

    expect(system.lines.toSorted()).toEqual([
      'Connected to Rex with 3 agents.',
      'Opened the Stream Deck XL.',
    ]);
    const drawn = system.device.writes.map(({ key }) => key);
    expect(drawn).toEqual(Array.from({ length: 32 }, (_, key) => key));
    expect(system.showing(agentFace('scratch', { isCodex: true }))).toEqual([2]);
  });

  test('uses the rex program it is given', async () => {
    await start();

    expect(new Set(system.processes.programs)).toEqual(new Set([process.execPath]));
  });

  test('exits with code 1 and says where it looked when there is no rex program', async () => {
    expect(await run(['--rex', '/nowhere/rex'], system)).toBe(1);
    expect(await run([], system)).toBe(1);

    expect(system.lines).toEqual([
      'Could not find the rex program. Looked for: /nowhere/rex',
      expect.stringMatching(
        /^Could not find the rex program\. Looked for: rex on the search path, \/nonexistent\/Library\/.*\/rex$/,
      ),
    ]);
    expect(system.deckLibrary.opened).toEqual([]);
  });

  test('prints one warning when the fast image encoder is missing', async () => {
    system.deckLibrary.loadFastEncoder = () => Promise.reject(new Error('missing'));
    await start();

    expect(system.lines.filter((line) => line.startsWith('Warning'))).toEqual([
      'Warning: the fast image encoder is missing, so drawing keys will be slow.',
    ]);
  });

  test('passes on warnings about what Rex sent', async () => {
    await start();
    system.processes.events.onOutput('oops\n');

    expect(system.lines).toContain('Warning: skipped a line from Rex that is not valid JSON.');
  });

  test('passes on key presses', async () => {
    await start();
    system.device.emit('down', { type: 'button', index: 27 });
    await settle();

    expect(system.showing({ type: 'feedback', outcome: 'not-available', label: 'STOP' })).toEqual([
      27,
    ]);
  });
});

describe('stopping', () => {
  const handedBack = ['clear', 'logo', 'close'];
  const afterDrawing = () => system.device.calls.filter((call) => !/^(draw|brightness)/.test(call));

  test('ends the event process, hands the deck back and exits with code 0', async () => {
    const { running, exit } = await start();
    system.device.clearPanel = () => {
      expect(system.processes.events.stopped).toBe(true);
      system.device.calls.push('clear');
      return Promise.resolve();
    };
    system.requestStop();
    system.requestStop();
    await running;
    system.requestStop();
    await settle();

    expect(exit).toHaveBeenCalledWith(0);
    expect(afterDrawing()).toEqual(handedBack);
  });

  test('waits for a deck that is still being opened', async () => {
    const { promise, resolve } = Promise.withResolvers<ReturnType<typeof system.device.asDevice>>();
    system.deckLibrary.open = () => promise;
    const { running, exit } = await start();
    system.requestStop();
    await settle();
    expect(exit).not.toHaveBeenCalled();
    resolve(system.device.asDevice());
    await running;

    expect(afterDrawing()).toEqual(handedBack);
  });

  test.each([
    [new Error('oh no'), 'Unexpected error: Error: oh no\n'],
    ['a text', 'Unexpected error: a text'],
  ])(
    'on an internal error, prints it, does the same and exits with code 1',
    async (error, line) => {
      const { running, exit } = await start();
      system.raiseInternalError(error);
      await running;

      expect(system.lines.at(-1)).toContain(line);
      expect(exit).toHaveBeenCalledWith(1);
      expect(system.processes.events.stopped).toBe(true);
      expect(afterDrawing()).toEqual(handedBack);
    },
  );
});
