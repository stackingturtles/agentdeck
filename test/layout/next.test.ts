import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGENT_KEYS, agent, agentFace, agents } from './agents.ts';
import { control } from './fake-keys.ts';
import { feedback, jumpTo, LOOK_UP_APP, setUp } from './setup.ts';

const NEXT = 29;

let { keys, fake, lines, controller } = setUp();

beforeEach(() => {
  vi.useFakeTimers();
  ({ keys, fake, lines, controller } = setUp());
});

afterEach(() => {
  vi.useRealTimers();
});

const blocked = (name: string) => agent(name, { state: 'blocked' });

async function press(key = NEXT) {
  controller.press(key);
  await vi.advanceTimersByTimeAsync(0);
}

/** The agents whose panes were shown in Rex, in order. */
function visited(): string[] {
  return fake.commands
    .filter((command) => command.startsWith('focus'))
    .map((command) => /block:(\w+)/.exec(command)?.[1] ?? '');
}

describe('the NEXT key', () => {
  test('selects the first blocked agent and shows it, and then the others in turn', async () => {
    controller.update([blocked('a'), blocked('b'), blocked('c'), agent('d')]);
    await press();
    expect(fake.commands).toEqual(jumpTo('a'));
    const selected = agentFace('a', { state: 'blocked', isSelected: true });
    expect(keys.shows(0, selected)).toBe(true);
    await press();
    await press();
    await press();

    expect(visited()).toEqual(['a', 'b', 'c', 'a']);
  });

  test('starts at the first when the selected agent is not blocked', async () => {
    controller.update([blocked('a'), blocked('b'), agent('c', { state: 'working' })]);
    await press(2);
    await press();

    expect(visited()).toEqual(['c', 'a']);
  });

  test('shows the only blocked agent again', async () => {
    controller.update([blocked('a'), agent('b')]);
    await press();
    await press();

    expect(visited()).toEqual(['a', 'a']);
    const selected = agentFace('a', { state: 'blocked', isSelected: true });
    expect(keys.shows(0, selected)).toBe(true);
  });

  test('includes Codex agents', async () => {
    controller.update([blocked('a'), agent('b', { state: 'blocked', program: 'codex' })]);
    await press();
    await press();

    expect(visited()).toEqual(['a', 'b']);
  });

  test('reaches agents that have no key', async () => {
    controller.update(agents(26, { state: 'blocked' }));
    await press(22);
    await press();

    expect(visited()).toEqual(['a21', 'a22']);
    for (const [index, key] of AGENT_KEYS.entries()) {
      const name = `a${String(index + 1).padStart(2, '0')}`;
      expect(keys.shows(key, agentFace(name, { state: 'blocked' }))).toBe(true);
    }
  });

  test('does nothing when no agent is blocked', async () => {
    controller.update([agent('a'), agent('b')]);
    await press(1);
    await press();

    expect(visited()).toEqual(['b']);
    expect(keys.shows(1, agentFace('b', { isSelected: true }))).toBe(true);
    expect(fake.commands).toEqual(jumpTo('b'));
  });

  test('says on itself, and in a line, when Rex cannot show the pane', async () => {
    fake.replies.set(LOOK_UP_APP, () => Promise.resolve('{"clients": []}'));
    controller.update([blocked('a')]);
    await press();
    expect(keys.shows(NEXT, feedback('failed', 'NEXT'))).toBe(true);
    expect(lines).toEqual([
      'Could not show the pane in Rex: finding the Rex app failed (no Rex app is connected). ' +
        'Remote Control must be on in the Rex app.',
    ]);
    await vi.advanceTimersByTimeAsync(1000);

    expect(keys.shows(NEXT, control('NEXT', true))).toBe(true);
    const selected = agentFace('a', { state: 'blocked', isSelected: true });
    expect(keys.shows(0, selected)).toBe(true);
  });
});
