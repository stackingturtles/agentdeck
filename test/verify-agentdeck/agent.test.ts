import { describe, expect, test, vi } from 'vitest';
import { Agent } from '../../skills/verify-agentdeck/scripts/agent.ts';
import { ThrowawayRex, type Pane } from '../../skills/verify-agentdeck/scripts/rex.ts';

const PANE: Pane = { session: 'session:1', id: 'block:1' };

/** An agent that reports these states, one per look, and then stays in the last one. */
function agentThatIs(...states: string[]) {
  const rex = Object.create(ThrowawayRex.prototype) as ThrowawayRex;
  const [last] = states.slice(-1);
  vi.spyOn(rex, 'mainReport').mockImplementation(() =>
    Promise.resolve({ state: states.shift() ?? last ?? '' }),
  );
  const say = vi.spyOn(rex, 'say').mockResolvedValue();
  return { agent: new Agent(rex, PANE, '/scratch'), say };
}

describe('telling a throwaway agent something', () => {
  test.each([
    ['is waiting for an answer', ['blocked']],
    ['comes to wait for an answer meanwhile', ['working', 'working', 'blocked']],
  ])('types nothing when it %s, as the Enter would say yes', async (_case, states) => {
    const { agent, say } = agentThatIs(...states);

    await expect(agent.say('hello')).rejects.toThrow('refused');
    expect(say).not.toHaveBeenCalled();
  });

  test('waits until it has finished what it is doing', async () => {
    const { agent, say } = agentThatIs('working', 'working', 'done');
    await agent.say('hello');

    expect(say).toHaveBeenCalledExactlyOnceWith(PANE, 'hello');
  });
});
