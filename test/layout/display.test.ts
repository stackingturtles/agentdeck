import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AgentTracker } from '../../src/agents/tracker.ts';
import type { Control } from '../../src/render/faces.ts';
import { Rex } from '../../src/rex/adapter.ts';
import { AGENT_KEYS, agent, agentFace, agents } from './agents.ts';
import { control, DARK } from './fake-keys.ts';
import { feedback, setUp } from './setup.ts';

const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index);

let { keys, controller, fake } = setUp();

beforeEach(() => {
  vi.useFakeTimers();
  ({ keys, controller, fake } = setUp());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('agent keys', () => {
  test.each([0, 1, 9, 21])('show %i agents in order and are dark after them', (count) => {
    const all = agents(count);
    controller.update(all);

    for (const [index, { project }] of all.entries()) {
      expect(keys.shows(AGENT_KEYS[index] ?? -1, agentFace(project))).toBe(true);
    }
    const unused = [7, 15, 23, ...AGENT_KEYS.slice(count)].toSorted((a, b) => a - b);
    expect(keys.showing(DARK)).toEqual([...unused, 26, 28, 30]);
  });

  test('carry the state, kind, project, subagents and program of the agent', () => {
    controller.update([
      agent('one', { state: 'blocked', blockedOn: 'question', subagents: 3 }),
      agent('two', { state: 'working', program: 'codex' }),
    ]);

    const blocked = { state: 'blocked', blockedOn: 'question', subagents: 3 } as const;
    expect(keys.shows(0, agentFace('one', blocked))).toBe(true);
    expect(keys.shows(1, agentFace('two', { state: 'working', isCodex: true }))).toBe(true);
  });
});

describe('usage keys', () => {
  const usage = {
    session: { percent: 12, resets: '3pm' },
    week: { percent: 32, resets: 'Dec 31' },
    fable: { percent: 42, resets: 'Dec 31' },
  };

  test('show the session, the week and Fable down the last column', () => {
    controller.update(agents(21));
    controller.updateUsage(usage);

    expect(keys.shows(7, { type: 'usage', label: 'SESSION', ...usage.session })).toBe(true);
    expect(keys.shows(15, { type: 'usage', label: 'WEEK', ...usage.week })).toBe(true);
    expect(keys.shows(23, { type: 'usage', label: 'FABLE', ...usage.fable })).toBe(true);
    expect(keys.showing(agentFace('a08'))).toEqual([8]);
  });

  test('say so when a limit is not given, and go dark when nothing is known', () => {
    controller.update([]);
    controller.updateUsage({ week: usage.week });
    expect(keys.shows(7, { type: 'usage', label: 'SESSION' })).toBe(true);
    controller.updateUsage(undefined);

    expect(keys.shows(7, DARK)).toBe(true);
    expect(keys.shows(15, DARK)).toBe(true);
  });

  test('only that key is drawn again when a figure changes, and pressing it does nothing', () => {
    controller.update(agents(3));
    controller.updateUsage(usage);
    keys.takeDrawn();
    controller.updateUsage({ ...usage, week: { percent: 33, resets: 'Dec 31' } });
    controller.press(15);

    expect(keys.takeDrawn()).toEqual([15]);
    expect(fake.commands).toEqual([]);
  });
});

describe('control row', () => {
  test('with nothing selected, only BRIGHT is lit', () => {
    controller.update(agents(3, { state: 'working' }));

    expect(keys.shows(24, control('APPROVE', false))).toBe(true);
    expect(keys.shows(25, control('DENY', false))).toBe(true);
    expect(keys.shows(27, control('STOP', false))).toBe(true);
    expect(keys.shows(29, control('NEXT', false))).toBe(true);
    expect(keys.shows(31, control('BRIGHT', true, '70%'))).toBe(true);
    for (const dark of [26, 28, 30]) {
      expect(keys.shows(dark, DARK)).toBe(true);
    }
  });

  test('NEXT is lit when an agent is blocked, even one without a key', () => {
    controller.update([agent('a', { state: 'blocked' }), agent('b')]);
    expect(keys.shows(29, control('NEXT', true))).toBe(true);
    controller.update([agent('a'), agent('b')]);
    expect(keys.shows(29, control('NEXT', false))).toBe(true);
    controller.update([...agents(21), agent('z', { state: 'blocked' })]);

    expect(keys.shows(29, control('NEXT', true))).toBe(true);
  });

  test('key 30 says how many agents have no key', () => {
    controller.update(agents(30));
    expect(keys.shows(30, { type: 'overflow', count: 9 })).toBe(true);
    controller.update(agents(21));

    expect(keys.shows(30, DARK)).toBe(true);
  });
});

describe('redrawing', () => {
  const five = ['a', 'b', 'c', 'd', 'e'].map((name) => agent(name));

  test('draws nothing before there is news from Rex, and then all keys once', () => {
    expect(keys.takeDrawn()).toEqual([]);
    controller.update(five);

    expect(keys.takeDrawn()).toEqual(range(0, 31));
  });

  test('draws nothing when nothing that is shown has changed', () => {
    controller.update(five);
    keys.takeDrawn();
    controller.update(five.map((same) => ({ ...same, tabId: 'window:moved' })));

    expect(keys.takeDrawn()).toEqual([]);
  });

  test('draws one key when one agent changes in place, once for each change', () => {
    const inState = (state: 'idle' | 'working') =>
      five.map((other, index) => (index === 4 ? { ...other, state } : other));
    controller.update(five);
    keys.takeDrawn();
    controller.update(inState('working'));
    expect(keys.takeDrawn()).toEqual([4]);
    controller.update(inState('working'));
    expect(keys.takeDrawn()).toEqual([]);
    controller.update(inState('idle'));

    expect(keys.takeDrawn()).toEqual([4]);
  });

  test('draws the keys that agents moved between, and no others', () => {
    // One is blocked already, so that NEXT is lit before and after.
    const names = ['b', 'c', 'd', 'e'];
    const others = names.map((name) => agent(name, { state: 'blocked' }));
    controller.update([...others, agent('a', { state: 'working' })]);
    keys.takeDrawn();
    controller.update([agent('a', { state: 'blocked' }), ...others]);

    expect(keys.takeDrawn()).toEqual([0, 1, 2, 3, 4]);
  });

  test('draws no key before the one where an agent appears or disappears', () => {
    const without = five.filter(({ project }) => project !== 'c');
    controller.update(without);
    keys.takeDrawn();
    controller.update(five);
    expect(keys.takeDrawn()).toEqual([2, 3, 4]);
    controller.update(without);

    expect(keys.takeDrawn()).toEqual([2, 3, 4]);
  });
});

test('a status event from Rex is on the deck within 100 ms', async () => {
  const connection = new Rex('/bin/rex', fake).connect({
    onSnapshot: (panes) => {
      tracker.applySnapshot(panes);
    },
    onEvent: (event) => {
      tracker.applyEvent(event);
    },
    onWarning: () => undefined,
    onDisconnected: () => undefined,
  });
  const tracker = new AgentTracker(connection, () => {
    controller.update(tracker.agents);
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(keys.takeDrawn()).toEqual(range(0, 31));
  expect(keys.shows(1, agentFace('scratch', { state: 'done' }))).toBe(true);
  const record = {
    state: 'working',
    app: 'claude-code',
    effective_app: 'claude-code',
    updated_at: '2026-12-25T13:00:00Z',
  };
  const event = {
    type: 'block_event',
    payload: {
      block_id: 'block:claude-done',
      name: 'program_status_changed',
      payload: { id: '', record },
    },
  };
  const payload = { session_id: 'session:one', event };
  fake.events.onOutput(`${JSON.stringify({ type: 'session_event', payload })}\n`);
  await vi.advanceTimersByTimeAsync(100);

  expect(keys.takeDrawn()).toEqual([1]);
  expect(keys.shows(1, agentFace('scratch', { state: 'working' }))).toBe(true);
});

describe('pressing a key that does nothing', () => {
  afterEach(() => {
    expect(fake.commands).toEqual([]);
  });

  test.each<[number, Control]>([
    [24, 'APPROVE'],
    [25, 'DENY'],
    [27, 'STOP'],
    [29, 'NEXT'],
  ])('says so for 1 second on dim key %i, %s', (key, name) => {
    controller.update(agents(2));
    keys.takeDrawn();
    controller.press(key);
    expect(keys.takeDrawn()).toEqual([key]);
    expect(keys.shows(key, feedback('not-available', name))).toBe(true);
    vi.advanceTimersByTime(999);
    expect(keys.takeDrawn()).toEqual([]);
    vi.advanceTimersByTime(1);

    expect(keys.takeDrawn()).toEqual([key]);
    expect(keys.shows(key, control(name, false))).toBe(true);
  });

  test('starts the second again when pressed again', () => {
    controller.update(agents(2));
    controller.press(29);
    vi.advanceTimersByTime(600);
    controller.press(29);
    vi.advanceTimersByTime(999);
    expect(keys.shows(29, feedback('not-available', 'NEXT'))).toBe(true);
    vi.advanceTimersByTime(1);

    expect(keys.shows(29, control('NEXT', false))).toBe(true);
  });

  test.each([5, 23, 26, 28, 30])('changes nothing on dark key %i', (key) => {
    controller.update(agents(2));
    keys.takeDrawn();
    controller.press(key);
    vi.advanceTimersByTime(2000);

    expect(keys.takeDrawn()).toEqual([]);
  });
});
