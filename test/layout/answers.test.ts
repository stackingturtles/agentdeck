import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Agent } from '../../src/agents/model.ts';
import { RECOGNISED_PROMPTS } from '../../src/control/prompts.ts';
import { agent, agentFace } from './agents.ts';
import { control } from './fake-keys.ts';
import { demo, READ_SCREEN, READ_STATUS, readCapture, report, showPrompt } from './prompts.ts';
import { feedback, jumpTo, LOOK_UP_APP, setUp } from './setup.ts';

let { keys, fake, lines, controller } = setUp();

beforeEach(async () => {
  vi.useFakeTimers();
  ({ keys, fake, lines, controller } = setUp());
  showPrompt(fake, 'file-write');
  await select(demo());
});

afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

/** Makes this the only agent, selects it, and forgets the calls that this took. */
async function select(agent: Agent) {
  controller.update([agent]);
  controller.press(0);
  await wait();
  fake.commands.length = 0;
  fake.programs.length = 0;
}

describe.each([
  { name: 'APPROVE', key: 24, sent: '1' },
  { name: 'DENY', key: 25, sent: 'Escape' },
] as const)('the $name key', ({ name, key, sent }) => {
  const SEND = `send-key -s session:1 -b block:demo ${sent} --autostart=false`;
  const isShown = (outcome: 'ok' | 'failed' | 'not-available') =>
    keys.shows(key, feedback(outcome, name));

  async function press() {
    controller.press(key);
    await wait();
  }

  test('is lit only when a blocked Claude Code agent is selected', async () => {
    expect(keys.shows(key, control(name, true))).toBe(true);
    for (const state of ['working', 'done', 'error', 'idle'] as const) {
      controller.update([demo({ state })]);
      expect(keys.shows(key, control(name, false))).toBe(true);
    }
    await select(demo({ program: 'codex' }));
    expect(keys.shows(key, control(name, false))).toBe(true);
    controller.update([]);
    controller.update([demo()]);

    expect(keys.shows(0, agentFace('demo', { state: 'blocked', blockedOn: 'permission' }))).toBe(
      true,
    );
    expect(keys.shows(key, control(name, false))).toBe(true);
  });

  test('reads the pane, and then sends its keys to it once and nothing else', async () => {
    await press();

    expect(fake.commands).toEqual([READ_STATUS, READ_SCREEN, READ_STATUS, SEND]);
  });

  test.each([
    ['one that is not known', 'shell-command-with-warning', ['file-write']],
    ['another known one', 'shell-command', ['file-write', 'shell-command']],
  ])(
    'answers no prompt but the one it read, when it gives way to %s',
    async (_case, next, known) => {
      const answered = new Set<string>();
      const wronglyAnswered: string[] = [];
      for (const [statusTakes, screenTakes] of [
        [100, 20],
        [20, 100],
      ] as const) {
        for (let changesAt = 10; changesAt < 300; changesAt += 20) {
          ({ keys, fake, lines, controller } = setUp());
          await select(demo());
          const pressedAt = Date.now();
          const showing = () => (Date.now() - pressedAt < changesAt ? 'file-write' : next);
          const seen = new Set<string>();
          // Rex answers with what is there at the end of the call.
          const readAfter = (ms: number, part: 'status' | 'screen') => async () => {
            await new Promise((resolve) => setTimeout(resolve, ms));
            const name = showing();
            seen.add(name);
            return readCapture(name, { msg: name })[part];
          };
          fake.replies.set(READ_STATUS, readAfter(statusTakes, 'status'));
          fake.replies.set(READ_SCREEN, readAfter(screenTakes, 'screen'));
          fake.replies.set(SEND, () => {
            answered.add(showing());
            if ([...seen].join() !== showing() || !known.includes(showing())) {
              wronglyAnswered.push(
                `${showing()} after ${changesAt} ms, having read ${[...seen].join()}`,
              );
            }
            return Promise.resolve('');
          });
          controller.press(key);
          await wait(1000);
        }
      }

      expect(wronglyAnswered).toEqual([]);
      expect([...answered]).toEqual(expect.arrayContaining(known));
    },
  );

  test('does not show a pane that is no longer the selected one', async () => {
    const other = agent('other');
    controller.update([demo(), other]);
    showPrompt(fake, 'trust-folder');
    const { promise, resolve } = Promise.withResolvers<string>();
    fake.replies.set(READ_SCREEN, () => promise);
    await press();
    controller.press(1);
    await wait();
    resolve('');
    await wait();

    expect(fake.actions).toEqual(jumpTo('other').slice(1));
    expect(isShown('not-available')).toBe(true);
    expect(lines).toEqual([`${name} demo block:demo: not available`]);
  });

  test('shows the pane instead when the prompt is not a known one', async () => {
    showPrompt(fake, 'trust-folder');
    await press();

    expect(fake.commands).toEqual([READ_STATUS, READ_SCREEN, READ_STATUS, ...jumpTo('demo')]);
    expect(lines).toEqual([`${name} demo block:demo: jumped`]);
  });

  test('says so on itself when it cannot show the pane', async () => {
    showPrompt(fake, 'question');
    fake.replies.set(LOOK_UP_APP, () => Promise.reject(new Error('not allowed')));
    await press();
    expect(isShown('failed')).toBe(true);
    expect(lines).toEqual([
      'Could not show the pane in Rex: finding the Rex app failed (not allowed). ' +
        'Remote Control must be on in the Rex app.',
      `${name} demo block:demo: failed`,
    ]);
    await wait(1000);

    expect(isShown('failed')).toBe(false);
    expect(fake.actions).toEqual([]);
  });

  test('is not available when the agent is no longer blocked', async () => {
    showPrompt(fake, 'file-write', { state: 'working' });
    await press();
    expect(isShown('not-available')).toBe(true);
    await wait(999);
    expect(isShown('not-available')).toBe(true);
    await wait(1);

    expect(keys.shows(key, control(name, true))).toBe(true);
    expect(fake.actions).toEqual([]);
    expect(lines).toEqual([`${name} demo block:demo: not available`]);
  });

  test.each([
    ['the status cannot be read', READ_STATUS, 'no answer within 5000 ms'],
    ['the text cannot be read', READ_SCREEN, 'no answer within 5000 ms'],
  ])('fails and sends nothing when %s', async (_case, command, reason) => {
    fake.replies.set(command, () => Promise.reject(new Error(reason)));
    await press();
    expect(isShown('failed')).toBe(true);
    await wait(1000);

    expect(isShown('failed')).toBe(false);
    expect(fake.actions).toEqual([]);
    expect(lines).toEqual([`${name} demo block:demo: failed (${reason})`]);
  });

  test('fails when the pane has just closed', async () => {
    fake.fail(READ_SCREEN, 3);
    await press();

    expect(isShown('failed')).toBe(true);
    expect(fake.actions).toEqual([]);
    expect(lines).toEqual([`${name} demo block:demo: failed (the pane no longer exists)`]);
  });

  test('fails when the keys cannot be sent, and does not try again', async () => {
    fake.replies.set(SEND, () => Promise.reject(new Error('oops')));
    await press();
    expect(isShown('failed')).toBe(true);
    await wait(10_000);

    expect(fake.actions).toEqual([SEND]);
    expect(lines).toEqual([`${name} demo block:demo: failed (oops)`]);
  });

  test.each<[string, Agent[]]>([
    ['is no longer blocked', [demo({ state: 'working', ...report('A', '10:01') })]],
    ['is at the next prompt', [demo(report('B', '10:01'))]],
    ['is at a prompt with another text', [demo(report('B', '10:00'))]],
    ['is at the same prompt again', [demo(report('A', '10:01'))]],
    ['is gone', []],
  ])('is ok for 300 ms as soon as the agent %s', async (_case, now) => {
    await press();
    await wait(1500);
    expect(isShown('ok')).toBe(false);
    expect(lines).toEqual([]);
    controller.update(now);
    await wait();
    expect(isShown('ok')).toBe(true);
    await wait(299);
    expect(isShown('ok')).toBe(true);
    await wait(1);
    expect(isShown('ok')).toBe(false);
    await wait(10_000);

    expect(isShown('failed')).toBe(false);
    expect(fake.actions).toEqual([SEND]);
    expect(lines).toEqual([`${name} demo block:demo: sent`]);
  });

  test('is ok when the agent reacts before the keys are reported as sent', async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    fake.replies.set(SEND, () => promise);
    await press();
    controller.update([demo({ state: 'working', ...report('A', '10:01') })]);
    resolve('');
    await wait();

    expect(isShown('ok')).toBe(true);
  });

  test('does not take old news for a reaction', async () => {
    // The read finds a prompt that the events have not reported yet.
    controller.update([demo(report('earlier', '09:59'))]);
    showPrompt(fake, 'file-write', { updated_at: '2026-12-25T10:00:00.5Z' });
    await press();
    controller.update([demo({ state: 'working', ...report('A', '10:00') })]);
    await wait();
    expect(isShown('ok')).toBe(false);
    controller.update([demo({ message: 'A', reportedAt: '2026-12-25T10:00:00.5Z' })]);
    await wait();
    expect(isShown('ok')).toBe(false);
    controller.update([demo({ state: 'working', reportedAt: '2026-12-25T10:00:00.51Z' })]);
    await wait();

    expect(isShown('ok')).toBe(true);
  });

  test('fails when the same prompt is still there after 5 seconds, and sends no more', async () => {
    await press();
    await wait(3000);
    controller.update([demo({ subagents: 1 })]);
    await wait(1999);
    expect(isShown('failed')).toBe(false);
    await wait(1);
    expect(isShown('failed')).toBe(true);
    await wait(1000);
    expect(keys.shows(key, control(name, true))).toBe(true);
    controller.update([demo({ state: 'working', ...report('A', '10:01') })]);
    await wait(1000);

    expect(isShown('ok')).toBe(false);
    expect(fake.actions).toEqual([SEND]);
    expect(lines).toEqual([
      `${name} demo block:demo: failed (sent, but the agent did not react within 5 seconds)`,
    ]);
  });

  test('knows nothing about a reaction while Rex cannot be reached', async () => {
    await press();
    controller.update(undefined);
    await wait(4000);
    expect(lines).toEqual([]);
    controller.update([demo(report('B', '10:01'))]);
    await wait();

    expect(lines).toEqual([`${name} demo block:demo: sent`]);
  });

  test('sends nothing when pressed again before the result is known', async () => {
    controller.press(key);
    controller.press(key);
    await wait();
    await wait(1000);
    await press();
    expect(fake.actions).toEqual([SEND]);
    expect(lines).toEqual([
      `${name} demo block:demo: not available`,
      `${name} demo block:demo: not available`,
    ]);
    controller.update([demo(report('B', '10:01'))]);
    await wait();
    await press();

    expect(fake.actions).toEqual([SEND, SEND]);
  });

  test('prints nothing when no agent is selected, and says so when it is dim', async () => {
    controller.update([demo({ state: 'idle' })]);
    await press();
    expect(lines).toEqual([`${name} demo block:demo: not available`]);
    controller.update([]);
    await press();

    expect(isShown('not-available')).toBe(true);
    expect(lines).toHaveLength(1);
    expect(fake.commands).toEqual([]);
  });

  describe('in the second after it has sent an answer', () => {
    const otherKey = key === 24 ? 25 : 24;
    const otherName = key === 24 ? 'DENY' : 'APPROVE';
    const areDim = () =>
      keys.shows(24, control('APPROVE', false)) && keys.shows(25, control('DENY', false));
    const areLit = () =>
      keys.shows(24, control('APPROVE', true)) && keys.shows(25, control('DENY', true));

    /** Answers the first of two prompts. The second one is there 100 ms later. */
    async function answerFirst() {
      await press();
      await wait(100);
      showPrompt(fake, 'file-write', { msg: 'B', updated_at: '2026-12-25T10:01:00Z' });
      controller.update([demo(report('B', '10:01'))]);
      await wait();
      fake.commands.length = 0;
    }

    test.each([
      ['itself', key],
      [otherName, otherKey],
    ])('ignores a press of %s, although the next prompt is there', async (_name, second) => {
      await answerFirst();
      await wait(150);
      const { length } = lines;
      keys.takeDrawn();
      controller.press(second);
      await wait();

      expect(fake.commands).toEqual([]);
      expect(keys.takeDrawn()).toEqual([]);
      expect(lines).toHaveLength(length);
    });

    test('takes a press again when it is over, and reads the pane afresh', async () => {
      await answerFirst();
      await wait(899);
      await press();
      expect(fake.commands).toEqual([]);
      await wait(1);
      await press();

      expect(fake.commands).toEqual([READ_STATUS, READ_SCREEN, READ_STATUS, SEND]);
    });

    test('ignores a press for another agent, which can still be selected', async () => {
      await answerFirst();
      const other = agent('other', { state: 'blocked', blockedOn: 'permission' });
      controller.update([demo(report('B', '10:01')), other]);
      controller.press(1);
      await wait();
      expect(fake.commands).toEqual(jumpTo('other'));
      await press();

      expect(fake.commands).toEqual(jumpTo('other'));
    });

    test('is dim like the other one, but for how its own press went', async () => {
      await press();
      expect(areDim()).toBe(true);
      await wait(100);
      controller.update([demo(report('B', '10:01'))]);
      await wait();
      expect(isShown('ok')).toBe(true);
      expect(keys.shows(otherKey, control(otherName, false))).toBe(true);
      await wait(300);
      expect(areDim()).toBe(true);
      await wait(599);
      expect(areDim()).toBe(true);
      await wait(1);

      expect(areLit()).toBe(true);
    });

    test('is dim too when a press before the answer was not available', async () => {
      controller.press(key);
      controller.press(otherKey);
      expect(keys.shows(otherKey, feedback('not-available', otherName))).toBe(true);
      await wait();

      expect(areDim()).toBe(true);
    });

    test('leaves the other keys as they are', async () => {
      await answerFirst();
      controller.press(31);
      controller.press(29);
      await wait();
      expect(keys.brightness.at(-1)).toBe(40);
      expect(fake.commands).toEqual(jumpTo('demo'));
      controller.update([demo({ state: 'working', ...report('C', '10:02') })]);
      showPrompt(fake, 'file-write', { state: 'working' });
      fake.commands.length = 0;
      controller.press(27);
      await wait();

      const escape = 'send-key -s session:1 -b block:demo Escape --autostart=false';
      expect(fake.commands).toEqual([READ_STATUS, escape]);
    });
  });

  test.each([
    ['jumped', 'trust-folder', {}],
    ['not available', 'file-write', { state: 'working' }],
  ])('takes a press straight after one that sent nothing: %s', async (outcome, prompt, record) => {
    showPrompt(fake, prompt, record);
    await press();
    expect(lines).toEqual([`${name} demo block:demo: ${outcome}`]);
    showPrompt(fake, 'file-write');
    fake.commands.length = 0;
    await wait(250);
    await press();

    expect(fake.commands).toEqual([READ_STATUS, READ_SCREEN, READ_STATUS, SEND]);
  });
});

test('DENY shows the pane instead when Escape is not proven to refuse the prompt', async () => {
  const shape = RECOGNISED_PROMPTS.find(({ name }) => name === 'file-write');
  if (shape === undefined) {
    throw new Error('the shape is not on the list');
  }
  shape.escapeProven = false;
  controller.press(25);
  await wait();
  shape.escapeProven = true;

  expect(fake.commands.slice(3)).toEqual(jumpTo('demo'));
  expect(lines).toEqual(['DENY demo block:demo: jumped']);
});

test('nothing is sent by one of the keys while the other is waiting for its result', async () => {
  controller.press(24);
  await wait(1000);
  controller.press(25);
  await wait();

  expect(lines).toEqual(['DENY demo block:demo: not available']);
  expect(fake.actions).toEqual(['send-key -s session:1 -b block:demo 1 --autostart=false']);
});
