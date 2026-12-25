import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { run } from '../../src/app/run.ts';
import { agentFace } from '../layout/agents.ts';
import { control, DARK } from '../layout/fake-keys.ts';
import { FakeSystem } from './fake-system.ts';

// The owners of the records in the recorded snapshot, which the fake Rex keeps reporting.
const DONE_AGENT = 92_622;
const BLOCKED_AGENT = 791;

let system: FakeSystem;

beforeEach(() => {
  vi.useFakeTimers();
  system = new FakeSystem();
});

afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

async function start() {
  void run(['--rex', process.execPath], system);
  await wait();
}

const agentKeysInUse = () => 24 - system.showing(DARK).filter((key) => key < 24).length;

describe('an agent whose process has ended without telling Rex', () => {
  test('is gone within 5 seconds, and the others stay', async () => {
    await start();
    await wait(60_000);
    expect(agentKeysInUse()).toBe(2);
    system.processes.ended.add(BLOCKED_AGENT);
    await wait(5000);

    expect(agentKeysInUse()).toBe(1);
    expect(system.showing(agentFace('scratch', { state: 'done' }))).toEqual([0]);
  });

  test('is not shown or counted when it ended before the start', async () => {
    system.processes.ended.add(DONE_AGENT);
    await start();

    expect(system.lines).toContain('Connected to Rex with 1 agent.');
    expect(agentKeysInUse()).toBe(1);
  });

  test('is no longer selected', async () => {
    await start();
    system.device.emit('down', { type: 'button', index: 0 });
    await wait();
    expect(system.showing(control('APPROVE', true))).toEqual([24]);
    system.processes.ended.add(BLOCKED_AGENT);
    await wait(5000);

    expect(system.showing(control('APPROVE', false))).toEqual([24]);
    expect(system.showing(agentFace('scratch', { state: 'done' }))).toEqual([0]);
  });

  test('does not come back when another process gets its number', async () => {
    await start();
    system.processes.ended.add(BLOCKED_AGENT);
    await wait(5000);
    system.processes.ended.clear();
    await wait(5000);

    expect(agentKeysInUse()).toBe(1);
  });
});

test('checking costs no calls to Rex and no redraws, and ends with the command', async () => {
  await start();
  const calls = system.processes.commands.length;
  const draws = system.device.writes.length;
  await wait(10_000);
  expect(system.processes.askedAbout.length).toBeGreaterThan(0);
  expect(system.processes.commands).toHaveLength(calls);
  expect(system.device.writes).toHaveLength(draws);
  system.requestStop();
  await wait();
  const checks = system.processes.askedAbout.length;
  await wait(10_000);

  expect(system.processes.askedAbout).toHaveLength(checks);
});
