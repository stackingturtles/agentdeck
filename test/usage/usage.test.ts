import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UsageLink } from '../../src/app/usage-link.ts';
import { parseUsage, type Usage } from '../../src/usage/usage.ts';

/** As Claude Code 2.1.358 answered, shortened. */
const REPORT = `You are currently using your subscription to power your Claude Code usage

Current week (all models): 32% used · day 2 of 7 · resets Dec 31 at 1pm (Europe/London)
Current week (Fable): 42% used · resets Dec 31 at 1pm (Europe/London)

What's contributing to your usage?
  87%  Review sessions active over many hours`;

const USAGE = {
  week: { percent: 32, resets: 'Dec 31' },
  fable: { percent: 42, resets: 'Dec 31' },
};

test('reads the limits that are in the report', () => {
  expect(parseUsage(REPORT)).toEqual(USAGE);
  expect(parseUsage('Current session: 7% used · resets 3:20pm (Europe/London)')).toEqual({
    session: { percent: 7, resets: '3:20pm' },
  });
  expect(parseUsage('Current session: 0% used')).toEqual({ session: { percent: 0 } });
});

test.each(['', 'Please log in', 'Current session: unknown'])('finds nothing in "%s"', (report) => {
  expect(parseUsage(report)).toBeUndefined();
});

let updates: (Usage | undefined)[];
let lines: string[];
let read: () => Promise<string>;
let link: UsageLink;

beforeEach(() => {
  vi.useFakeTimers();
  updates = [];
  lines = [];
  read = vi.fn(() => Promise.resolve(REPORT));
  const controller = { updateUsage: (usage: Usage | undefined) => updates.push(usage) };
  link = new UsageLink(
    () => read(),
    controller,
    (line) => lines.push(line),
  );
});

afterEach(() => {
  link.stop();
  vi.useRealTimers();
});

const minutes = (count: number) => vi.advanceTimersByTimeAsync(count * 60_000);

test('asks at the start and every 5 minutes, until it is stopped', async () => {
  await minutes(0);
  expect(updates).toEqual([USAGE]);
  await minutes(10);
  expect(read).toHaveBeenCalledTimes(3);
  link.stop();
  await minutes(60);

  expect(read).toHaveBeenCalledTimes(3);
});

test('keeps the last figures for two failures, and drops them at the third', async () => {
  await minutes(0);
  read = () => Promise.reject(new Error('offline'));
  await minutes(10);
  expect(updates).toEqual([USAGE]);
  await minutes(30);
  expect(updates).toEqual([USAGE, undefined]);
  expect(lines).toHaveLength(1);
  read = () => Promise.resolve(REPORT);
  await minutes(5);

  expect(updates).toEqual([USAGE, undefined, USAGE]);
});

test('an answer that comes after the stop is ignored', async () => {
  const { promise, resolve } = Promise.withResolvers<string>();
  await minutes(0);
  read = () => promise;
  await minutes(5);
  link.stop();
  resolve(REPORT);
  await minutes(0);

  expect(updates).toEqual([USAGE]);
});
