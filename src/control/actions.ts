import { isDeepStrictEqual } from 'node:util';
import { mainRecord, type Agent } from '../agents/model.ts';
import { messageOf } from '../errors.ts';
import type { Rex } from '../rex/adapter.ts';
import type { StatusRecord } from '../rex/messages.ts';
import { readPrompt, type PromptShape } from './prompts.ts';

/** What controlling an agent asks of Rex. */
export type PaneActions = Pick<Rex, 'readStatus' | 'readScreen' | 'sendKeys'>;

type Answer =
  /** `hasWorked` tells, from what Rex reports next about the agent, whether it reacted. */
  | { result: 'sent'; hasWorked: (now: Agent | undefined) => boolean }
  | { result: 'unrecognised' }
  /** The agent is not in a state for this. */
  | { result: 'not-available' }
  | { result: 'failed'; reason: string };

const PANE_GONE: Answer = { result: 'failed', reason: 'the pane no longer exists' };

/**
 * Says yes, once, to the permission prompt an agent is showing now, if it is a known one.
 * `onSend` is called when keys are about to be sent, and not if none are.
 */
export function approve(rex: PaneActions, agent: Agent, onSend: () => void): Promise<Answer> {
  return answer(rex, agent, onSend, ({ approvalKeys }) => approvalKeys);
}

/** Refuses the permission prompt an agent is showing now, if Escape is known to do just that. */
export function deny(rex: PaneActions, agent: Agent, onSend: () => void): Promise<Answer> {
  return answer(rex, agent, onSend, ({ escapeProven }) => (escapeProven ? ['Escape'] : undefined));
}

/** Interrupts an agent that is working now. Escape would mean something else to an idle one. */
export async function stop(rex: PaneActions, { sessionId, paneId }: Agent): Promise<Answer> {
  try {
    const records = await rex.readStatus(sessionId, paneId);
    if (records === undefined) {
      return PANE_GONE;
    }
    const before = mainRecord(records);
    if (before?.state !== 'working' || before.effectiveProgram !== 'claude-code') {
      return { result: 'not-available' };
    }
    await rex.sendKeys(sessionId, paneId, ['Escape']);
    return { result: 'sent', hasWorked: (now) => isStopped(before, now) };
  } catch (error) {
    return { result: 'failed', reason: messageOf(error) };
  }
}

async function answer(
  rex: PaneActions,
  { sessionId, paneId }: Agent,
  onSend: () => void,
  keysFor: (shape: PromptShape) => string[] | undefined,
): Promise<Answer> {
  try {
    // The text belongs to the prompt in the status only if that is the same before and after it.
    const earlier = await rex.readStatus(sessionId, paneId);
    const screen = await rex.readScreen(sessionId, paneId);
    const records = await rex.readStatus(sessionId, paneId);
    if (earlier === undefined || screen === undefined || records === undefined) {
      return PANE_GONE;
    }
    const before = mainRecord(records);
    const prompt = readPrompt(records, screen);
    if (before === undefined || prompt.result === 'not-blocked') {
      return { result: 'not-available' };
    }
    const isSamePrompt = isDeepStrictEqual(mainRecord(earlier), before);
    const keys = isSamePrompt && prompt.result === 'recognised' ? keysFor(prompt.shape) : undefined;
    if (keys === undefined) {
      return { result: 'unrecognised' };
    }
    onSend();
    await rex.sendKeys(sessionId, paneId, keys);
    return { result: 'sent', hasWorked: (now) => isAnswered(before, now) };
  } catch (error) {
    return { result: 'failed', reason: messageOf(error) };
  }
}

/** Whether an agent has moved on from the prompt that was answered, perhaps to the next one. */
function isAnswered(before: StatusRecord, now: Agent | undefined): boolean {
  return (
    !isOlder(now, before) &&
    (now?.state !== 'blocked' ||
      now.message !== before.message ||
      now.reportedAt !== before.updatedAt)
  );
}

function isStopped(before: StatusRecord, now: Agent | undefined): boolean {
  return !isOlder(now, before) && now?.state !== 'working';
}

/**
 * Events can arrive after the answer to a later question, so what is known about an agent may be
 * from before the report that was acted on. Such old news says nothing about the reaction.
 */
function isOlder(now: Agent | undefined, before: StatusRecord): boolean {
  return now?.reportedAt !== undefined && timeOf(now.reportedAt) < timeOf(before.updatedAt);
}

/** Text that sorts by time. Rex leaves out zeros at the end, so the final Z would get in the way. */
function timeOf(reportedAt: string): string {
  return reportedAt.replace('Z', '');
}
