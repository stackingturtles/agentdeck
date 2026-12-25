import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { run } from '../../src/app/run.ts';
import type { Face } from '../../src/render/faces.ts';
import { FakeDevice } from '../deck/fake-device.ts';
import { agentFace } from '../layout/agents.ts';
import { control, DARK } from '../layout/fake-keys.ts';
import { FakeSystem } from './fake-system.ts';

const LIST_SESSIONS = 'ls --json --autostart=false';
const ALL_KEYS = Array.from({ length: 32 }, (_, key) => key);
const NOTICE: Face = { type: 'notice', lines: ['REX', 'NOT', 'REACHABLE'] };
const NO_DECK = 'No Stream Deck XL was found. Waiting for one.';
const AWAY =
  'Rex cannot be reached: reading from Rex failed: no Rex server is running. Waiting for it.';

let system: FakeSystem;
let exit: ReturnType<typeof vi.fn<(code: number) => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  system = new FakeSystem();
  exit = vi.fn<(code: number) => void>();
});

afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

async function start() {
  void run(['--rex', process.execPath], system).then(exit);
  await wait();
}

async function press(key: number) {
  system.device.emit('down', { type: 'button', index: key });
  await wait();
}

const drawnKeys = () => system.device.writes.map(({ key }) => key);

/** The lines printed since the last time this was asked. */
const takeLines = () => system.lines.splice(0).toSorted();

function stopRexServer() {
  system.processes.replies.set(LIST_SESSIONS, () =>
    Promise.reject(new Error('no Rex server is running')),
  );
}

function startRexServer() {
  system.processes.replies.delete(LIST_SESSIONS);
}

const connectionAttempts = () => system.processes.eventProcesses.length;

describe('waiting for the deck', () => {
  test.each<[string, () => void, string]>([
    [
      'there is none',
      () => {
        system.deckLibrary.list = () => Promise.resolve([]);
      },
      NO_DECK,
    ],
    [
      'another program has it',
      () => {
        system.deckLibrary.open = () =>
          Promise.reject(new Error('exclusive access and device already open'));
      },
      'The Stream Deck is in use by another program, most likely the Elgato Stream Deck app. ' +
        'Quit it to let AgentDeck take over.',
    ],
    [
      'it cannot be opened',
      () => {
        system.deckLibrary.open = () => Promise.reject(new Error('unexpected type'));
      },
      'Could not open the Stream Deck: unexpected type. Trying again.',
    ],
  ])('says once that %s, and tries again every 2 seconds', async (_case, block, line) => {
    const { list, open } = system.deckLibrary;
    block();
    const attempts = vi.spyOn(system.deckLibrary, 'list');
    await start();
    expect(takeLines()).toEqual(['Connected to Rex with 2 agents.', line]);
    expect(attempts).toHaveBeenCalledTimes(1);
    await wait(1999);
    expect(attempts).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(attempts).toHaveBeenCalledTimes(2);
    await wait(6000);
    expect(attempts).toHaveBeenCalledTimes(5);
    expect(takeLines()).toEqual([]);
    Object.assign(system.deckLibrary, { list, open });
    await wait(2000);

    expect(takeLines()).toEqual(['Opened the Stream Deck XL.']);
    expect(drawnKeys()).toEqual(ALL_KEYS);
    await wait(10_000);
    expect(system.deckLibrary.opened).toHaveLength(1);
    expect(exit).not.toHaveBeenCalled();
  });

  test('stops at once when asked to', async () => {
    system.deckLibrary.list = () => Promise.resolve([]);
    const attempts = vi.spyOn(system.deckLibrary, 'list');
    await start();
    system.requestStop();
    await wait(10_000);

    expect(exit).toHaveBeenCalledWith(0);
    expect(attempts).toHaveBeenCalledTimes(1);
  });

  test('does not try again after a stop during an attempt', async () => {
    const { promise, resolve } = Promise.withResolvers<[]>();
    system.deckLibrary.list = () => promise;
    const attempts = vi.spyOn(system.deckLibrary, 'list');
    await start();
    system.requestStop();
    resolve([]);
    await wait(10_000);

    expect(exit).toHaveBeenCalledWith(0);
    expect(attempts).toHaveBeenCalledTimes(1);
  });
});

describe('losing the deck', () => {
  /** Unplugs the deck. What is plugged in next is a new device. */
  async function unplug() {
    const { list } = system.deckLibrary;
    const unplugged = system.device;
    system.deckLibrary.list = () => Promise.resolve([]);
    unplugged.emit('error', new Error('could not read'));
    await wait();
    return {
      unplugged,
      plugIn: () => {
        system.device = new FakeDevice();
        system.deckLibrary.list = list;
      },
    };
  }

  test('says so once, and then shows everything on it again as it is by then', async () => {
    await start();
    await press(31);
    await press(1);
    takeLines();
    const { unplugged, plugIn } = await unplug();
    expect(takeLines()).toEqual([
      'Lost the Stream Deck: could not read. Waiting for it to come back.',
    ]);
    expect(unplugged.calls.at(-1)).toBe('close');
    await wait(6000);
    expect(takeLines()).toEqual([]);
    expect(exit).not.toHaveBeenCalled();
    plugIn();
    await wait(2000);

    expect(takeLines()).toEqual(['Opened the Stream Deck XL.']);
    expect(system.device.calls[0]).toBe('brightness 40');
    expect(drawnKeys()).toEqual(ALL_KEYS);
    expect(system.showing(control('BRIGHT', true, '40%'))).toEqual([31]);
    expect(system.showing(agentFace('scratch', { state: 'done', isSelected: true }))).toEqual([1]);
  });

  test('is not noticed by Rex', async () => {
    await start();
    const { plugIn } = await unplug();
    await wait(4000);
    plugIn();
    await wait(2000);

    expect(connectionAttempts()).toBe(1);
    expect(system.processes.events.stopped).toBe(false);
  });

  test('does not repeat the warning about the image encoder when it is back', async () => {
    system.deckLibrary.loadFastEncoder = () => Promise.reject(new Error('missing'));
    await start();
    expect(takeLines()).toHaveLength(3);
    const { plugIn } = await unplug();
    takeLines();
    plugIn();
    await wait(2000);

    expect(takeLines()).toEqual(['Opened the Stream Deck XL.']);
  });
});

describe('losing Rex', () => {
  function expectNoticeOnly() {
    expect(system.showing(NOTICE)).toEqual([0]);
    expect(system.showing(DARK)).toEqual([...ALL_KEYS.slice(1, 24), 26, 28, 30]);
    for (const [key, name] of [
      [24, 'APPROVE'],
      [25, 'DENY'],
      [27, 'STOP'],
      [29, 'NEXT'],
    ] as const) {
      expect(system.showing(control(name, false))).toEqual([key]);
    }
    expect(system.showing(control('BRIGHT', true, '70%'))).toEqual([31]);
  }

  test('says so once at the start, and tries again every 2 seconds', async () => {
    stopRexServer();
    await start();
    expect(takeLines()).toEqual(['Opened the Stream Deck XL.', AWAY]);
    expectNoticeOnly();
    await wait(1999);
    expect(connectionAttempts()).toBe(1);
    await wait(1);
    expect(connectionAttempts()).toBe(2);
    await wait(6000);
    expect(connectionAttempts()).toBe(5);
    expect(takeLines()).toEqual([]);
    startRexServer();
    await wait(2000);

    expect(takeLines()).toEqual(['Connected to Rex with 2 agents.']);
    expect(system.showing(agentFace('scratch', { state: 'done' }))).toEqual([1]);
    expect(system.showing(NOTICE)).toEqual([]);
  });

  test('while running shows the notice, and then what a new snapshot says', async () => {
    await start();
    takeLines();
    stopRexServer();
    system.processes.events.onEnd('it ended with exit code 1');
    await wait();
    expect(takeLines()).toEqual([
      'Rex cannot be reached: the Rex event stream stopped: it ended with exit code 1. ' +
        'Waiting for it.',
    ]);
    expectNoticeOnly();
    await wait(4000);
    expect(takeLines()).toEqual([]);
    startRexServer();
    system.processes.replies.set('block ls -s session:one --json --autostart=false', () =>
      Promise.resolve('{"blocks": []}'),
    );
    await wait(2000);

    expect(takeLines()).toEqual(['Connected to Rex with 0 agents.']);
    expect(system.showing(DARK)).toEqual([...ALL_KEYS.slice(0, 24), 26, 28, 30]);
  });

  test('does not touch the deck, whose brightness can still be changed', async () => {
    stopRexServer();
    await start();
    await press(31);
    await wait(10_000);

    expect(system.showing(control('BRIGHT', true, '40%'))).toEqual([31]);
    expect(system.deckLibrary.opened).toHaveLength(1);
    expect(system.device.calls).not.toContain('close');
  });

  test('makes every other key do nothing', async () => {
    await start();
    await press(0);
    stopRexServer();
    system.processes.events.onEnd('it ended with exit code 1');
    await wait();
    const before = system.processes.actions;
    for (const key of ALL_KEYS.slice(0, 31)) {
      await press(key);
    }
    await wait(10_000);

    expect(before).not.toEqual([]);
    expect(system.processes.actions).toEqual(before);
  });

  test('ignores a look-up that was under way', async () => {
    await start();
    const folder = Promise.withResolvers<string>();
    system.processes.replies.set(
      'block call -s session:one -b block:new process --autostart=false',
      () => folder.promise,
    );
    const record = { state: 'working', effective_app: 'claude-code', updated_at: 'now' };
    const event = {
      type: 'block_event',
      payload: {
        block_id: 'block:new',
        name: 'program_status_changed',
        payload: { id: '', record },
      },
    };
    const payload = { session_id: 'session:one', event };
    system.processes.events.onOutput(`${JSON.stringify({ type: 'session_event', payload })}\n`);
    stopRexServer();
    system.processes.events.onEnd('it ended with exit code 1');
    folder.resolve('{"foreground": {"cwd": "/proj/new"}}');
    await wait();

    expectNoticeOnly();
  });

  test('stops at once when asked to', async () => {
    stopRexServer();
    await start();
    system.requestStop();
    await wait(10_000);

    expect(exit).toHaveBeenCalledWith(0);
    expect(connectionAttempts()).toBe(1);
  });
});
