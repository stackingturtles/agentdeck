import type { Agent } from '../../src/agents/model.ts';
import type { Face } from '../../src/render/faces.ts';

export function agent(name: string, more: Partial<Agent> = {}): Agent {
  return {
    sessionId: 'session:1',
    tabId: `window:${name}`,
    paneId: `block:${name}`,
    program: 'claude-code',
    project: name,
    state: 'idle',
    subagents: 0,
    ...more,
  };
}

/** `count` agents, named so that they are in order. */
export function agents(count: number, more: Partial<Agent> = {}): Agent[] {
  return Array.from({ length: count }, (_, index) =>
    agent(`a${String(index + 1).padStart(2, '0')}`, more),
  );
}

/** The keys for agents, in order. The last column of these rows shows the usage. */
export const AGENT_KEYS = Array.from({ length: 24 }, (_, key) => key).filter(
  (key) => key % 8 !== 7,
);

export function agentFace(
  name: string,
  more: Partial<Extract<Face, { type: 'agent' }>> = {},
): Face {
  return {
    type: 'agent',
    state: 'idle',
    project: name,
    subagents: 0,
    isCodex: false,
    isSelected: false,
    ...more,
  };
}
