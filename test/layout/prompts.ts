import { readFileSync } from 'node:fs';
import type { Agent } from '../../src/agents/model.ts';
import type { FakeRex } from '../rex/fake-rex.ts';
import { agent } from './agents.ts';

interface Capture {
  status: { records: Record<string, unknown>[] };
  visibleText: string[];
}

export const READ_STATUS = 'block call -s session:1 -b block:demo program_status --autostart=false';
export const READ_SCREEN = 'capture -s session:1 -b block:demo --trim --autostart=false';

/** The one agent these tests act on. */
export function demo(more: Partial<Agent> = {}): Agent {
  return agent('demo', {
    state: 'blocked',
    blockedOn: 'permission',
    ...report('A', '10:00'),
    ...more,
  });
}

/** What the agent last said, and when. */
export function report(message: string, minute: string): Pick<Agent, 'message' | 'reportedAt'> {
  return { message, reportedAt: `2026-12-25T${minute}:00Z` };
}

/** What Rex answers about an agent that shows this captured prompt. */
export function readCapture(name: string, record: Record<string, unknown> = {}) {
  const file = new URL(`../control/fixtures/${name}.json`, import.meta.url);
  const { status, visibleText } = JSON.parse(readFileSync(file, 'utf8')) as Capture;
  const said = { msg: 'A', updated_at: '2026-12-25T10:00:00Z' };
  const records = status.records.map((original) => ({ ...original, ...said, ...record }));
  return { status: JSON.stringify({ records }), screen: `${visibleText.join('\n')}\n` };
}

/** Makes the fake Rex answer that the agent shows this captured prompt, with message A. */
export function showPrompt(fake: FakeRex, name: string, record: Record<string, unknown> = {}) {
  const { status, screen } = readCapture(name, record);
  fake.replies.set(READ_STATUS, () => Promise.resolve(status));
  fake.replies.set(READ_SCREEN, () => Promise.resolve(screen));
}
