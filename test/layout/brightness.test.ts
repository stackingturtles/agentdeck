import { beforeEach, expect, test } from 'vitest';
import { agent } from './agents.ts';
import { control, FakeKeys } from './fake-keys.ts';
import { setUp } from './setup.ts';

const BRIGHT = 31;

let { keys, fake, controller } = setUp();

beforeEach(() => {
  ({ keys, fake, controller } = setUp());
});

const showsLevel = (level: number) => keys.shows(BRIGHT, control('BRIGHT', true, `${level}%`));

test('starts at 70 percent', () => {
  controller.update([]);

  expect(keys.brightness).toEqual([70]);
  expect(showsLevel(70)).toBe(true);
});

test.each([
  ['with no agents', [], undefined],
  ['with an agent selected', [agent('a')], 0],
  ['while Rex cannot be reached', undefined, undefined],
])('each press goes one step round the levels %s', async (_case, agents, tapped) => {
  controller.update(agents);
  if (tapped !== undefined) {
    controller.press(tapped);
    await new Promise((resolve) => setImmediate(resolve));
  }
  keys.takeDrawn();
  const calls = [...fake.commands];
  for (const level of [40, 15, 100, 70, 40]) {
    controller.press(BRIGHT);
    expect(keys.brightness.at(-1)).toBe(level);
    expect(showsLevel(level)).toBe(true);
    expect(keys.takeDrawn()).toEqual([BRIGHT]);
  }

  expect(keys.brightness).toHaveLength(6);
  expect(fake.commands).toEqual(calls);
});

test('a deck that is opened later gets the level in use', () => {
  controller.update([]);
  controller.press(BRIGHT);
  const reopened = new FakeKeys();
  controller.attachDeck(reopened);

  expect(reopened.brightness).toEqual([40]);
  expect(reopened.takeDrawn()).toHaveLength(32);
});
