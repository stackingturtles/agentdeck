import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Agent } from '../../src/agents/model.ts';
import { control } from './fake-keys.ts';
import { demo, READ_STATUS, report } from './prompts.ts';
import { feedback, setUp } from './setup.ts';

const STOP = 27;
const SEND = 'send-key -s session:1 -b block:demo Escape --autostart=false';

let { keys, fake, lines, controller } = setUp();

beforeEach(async () => {
  vi.useFakeTimers();
  ({ keys, fake, lines, controller } = setUp());
  await select(working());
  readsAs({ state: 'working' });
});

afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const isShown = (outcome: 'ok' | 'failed' | 'not-available') =>
  keys.shows(STOP, feedback(outcome, 'STOP'));

function working(more: Partial<Agent> = {}): Agent {
  return demo({ state: 'working', ...more });
}

/** Sets what the fake Rex answers about the agent. */
function readsAs(record: Record<string, unknown>): void {
  const said = { updated_at: '2026-12-25T10:00:00Z', effective_app: 'claude-code', ...record };
  fake.replies.set(READ_STATUS, () => Promise.resolve(JSON.stringify({ records: [said] })));
}

async function select(agent: Agent) {
  controller.update([agent]);
  controller.press(0);
  await wait();
  fake.commands.length = 0;
  fake.programs.length = 0;
}

async function press(key = STOP) {
  controller.press(key);
  await wait();
}

test('is lit only when a working Claude Code agent is selected', async () => {
  expect(keys.shows(STOP, control('STOP', true))).toBe(true);
  for (const state of ['blocked', 'done', 'error', 'idle'] as const) {
    controller.update([demo({ state })]);
    expect(keys.shows(STOP, control('STOP', false))).toBe(true);
  }
  await select(working({ program: 'codex' }));
  expect(keys.shows(STOP, control('STOP', false))).toBe(true);
  controller.update([]);
  controller.update([working()]);

  expect(keys.shows(STOP, control('STOP', false))).toBe(true);
});

test('reads the status, and then sends Escape to the pane once and nothing else', async () => {
  await press();

  expect(fake.commands).toEqual([READ_STATUS, SEND]);
});

test.each([
  [{ state: 'blocked', kind: 'permission' }],
  [{ state: 'done' }],
  [{ state: 'idle' }],
  [{ state: 'error' }],
  [{ state: 'pondering' }],
  [{ state: 'working', effective_app: 'codex' }],
  [{ state: 'working', id: 'a-task' }],
])('is not available when the pane turns out to be %o', async (record) => {
  readsAs(record);
  await press();
  expect(isShown('not-available')).toBe(true);
  await wait(1000);

  expect(isShown('not-available')).toBe(false);
  expect(fake.commands).toEqual([READ_STATUS]);
  expect(lines).toEqual(['STOP demo block:demo: not available']);
});

describe('failing', () => {
  test('when the status cannot be read, without sending anything', async () => {
    fake.replies.set(READ_STATUS, () => Promise.reject(new Error('oops')));
    await press();
    expect(isShown('failed')).toBe(true);
    await wait(1000);

    expect(isShown('failed')).toBe(false);
    expect(fake.actions).toEqual([]);
    expect(lines).toEqual(['STOP demo block:demo: failed (oops)']);
  });

  test('when the pane has just closed', async () => {
    fake.fail(READ_STATUS, 3);
    await press();

    expect(isShown('failed')).toBe(true);
    expect(fake.actions).toEqual([]);
  });

  test('when the agent is still working after 5 seconds, without sending again', async () => {
    await press();
    controller.update([working(report('B', '10:01'))]);
    await wait(4999);
    expect(isShown('failed')).toBe(false);
    await wait(1);
    expect(isShown('failed')).toBe(true);
    await wait(1000);

    expect(isShown('failed')).toBe(false);
    expect(fake.actions).toEqual([SEND]);
    expect(lines).toEqual([
      'STOP demo block:demo: failed (sent, but the agent did not react within 5 seconds)',
    ]);
  });
});

test('is ok for 300 ms as soon as the agent is no longer working', async () => {
  await press();
  await wait(1000);
  expect(isShown('ok')).toBe(false);
  controller.update([demo({ state: 'idle', ...report('A', '10:01') })]);
  await wait();
  expect(isShown('ok')).toBe(true);
  await wait(299);
  expect(isShown('ok')).toBe(true);
  await wait(1);

  expect(isShown('ok')).toBe(false);
  expect(fake.actions).toEqual([SEND]);
  expect(lines).toEqual(['STOP demo block:demo: sent']);
});

test('sends nothing while an action is in progress, and neither do the other keys', async () => {
  await press();
  await press();
  controller.update([demo(report('A', '09:00'))]);
  await press(24);
  await press(25);

  expect(fake.actions).toEqual([SEND]);
});

test('prints and sends nothing when no agent is selected', async () => {
  controller.update([]);
  controller.update([working()]);
  await press(24);
  await press(25);
  await press();

  expect(isShown('not-available')).toBe(true);
  expect(fake.commands).toEqual([]);
  expect(lines).toEqual([]);
});
