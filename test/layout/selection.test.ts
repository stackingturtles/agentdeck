import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { agent, agentFace } from './agents.ts';
import { feedback, jumpTo, LOOK_UP_APP, setUp } from './setup.ts';

let { keys, fake, lines, controller } = setUp();

const [a, b, c] = [agent('a'), agent('b'), agent('c')];

beforeEach(() => {
  vi.useFakeTimers();
  ({ keys, fake, lines, controller } = setUp());
  controller.update([a, b, c]);
});

afterEach(() => {
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(0);
const selected = (name: string) => agentFace(name, { isSelected: true });

/** The names of the agents whose key has the border. */
function bordered(...names: string[]): string[] {
  return names.filter((name) => keys.showing(selected(name)).length === 1);
}

async function tap(key: number) {
  controller.press(key);
  await settle();
}

describe('tapping an agent key', () => {
  test('moves the border there from the agent that was selected', async () => {
    keys.takeDrawn();
    await tap(0);
    expect(keys.takeDrawn()).toEqual([0]);
    expect(bordered('a', 'b', 'c')).toEqual(['a']);
    await tap(2);

    expect(keys.takeDrawn()).toEqual([0, 2]);
    expect(bordered('a', 'b', 'c')).toEqual(['c']);
  });

  test('shows the pane in Rex, each time looking up the app', async () => {
    await tap(1);
    expect(fake.commands).toEqual(jumpTo('b'));
    await tap(1);

    expect(fake.commands).toEqual([...jumpTo('b'), ...jumpTo('b')]);
    expect(bordered('a', 'b', 'c')).toEqual(['b']);
    expect(lines).toEqual([]);
  });

  test('finishes one jump before the next, so that the last tap wins', async () => {
    controller.press(0);
    controller.press(1);
    await settle();

    expect(fake.commands).toEqual([...jumpTo('a'), ...jumpTo('b')]);
  });

  test('prints one warning when there is more than one Rex app', async () => {
    const app = { info: { kind: 'app' }, principal: { transport: 'unix' } };
    const clients = [
      { ...app, client_id: 'client:app' },
      { ...app, client_id: 'client:second' },
    ];
    fake.replies.set(LOOK_UP_APP, () => Promise.resolve(JSON.stringify({ clients })));
    await tap(0);

    expect(fake.commands).toEqual(jumpTo('a'));
    expect(lines).toEqual(['Warning: 2 Rex apps are connected. Using the first one.']);
  });

  test('selects nothing on a dark key', async () => {
    await tap(3);
    await tap(23);

    expect(bordered('a', 'b', 'c')).toEqual([]);
    expect(fake.commands).toEqual([]);
  });
});

describe('the selection', () => {
  test('stays with the agent when the order changes', async () => {
    await tap(2);
    controller.update([c, a, b]);

    expect(keys.showing(selected('c'))).toEqual([0]);
    expect(bordered('a', 'b')).toEqual([]);
  });

  test('ends when the agent disappears, also if it comes back', async () => {
    await tap(2);
    controller.update([a, b]);
    controller.update([a, b, c]);

    expect(bordered('a', 'b', 'c')).toEqual([]);
  });

  test('is kept while Rex is away if the agent is there afterwards', async () => {
    await tap(1);
    controller.update(undefined);
    controller.update([a, b]);

    expect(bordered('a', 'b')).toEqual(['b']);
  });

  test('ends while Rex is away if the agent is gone afterwards', async () => {
    await tap(1);
    controller.update(undefined);
    controller.update([a, c]);
    controller.update([a, b, c]);

    expect(bordered('a', 'b', 'c')).toEqual([]);
  });
});

describe('when Rex cannot show the pane', () => {
  const [, show, focus] = jumpTo('b');

  test.each([
    ['finding the Rex app', LOOK_UP_APP],
    ['showing the session and tab', show ?? ''],
    ['focusing the pane', focus ?? ''],
  ])('says so after %s fails, and selects the agent all the same', async (step, command) => {
    fake.replies.set(command, () => Promise.reject(new Error('not allowed')));
    await tap(1);
    expect(fake.commands).not.toContain('-a Rex');
    expect(keys.shows(1, feedback('failed', 'b'))).toBe(true);
    expect(lines).toEqual([
      `Could not show the pane in Rex: ${step} failed (not allowed). ` +
        'Remote Control must be on in the Rex app.',
    ]);
    await vi.advanceTimersByTimeAsync(999);
    expect(keys.shows(1, feedback('failed', 'b'))).toBe(true);
    await vi.advanceTimersByTimeAsync(1);

    expect(keys.shows(1, selected('b'))).toBe(true);
  });
});
