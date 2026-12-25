import { fitToKeys, type Agent, type AgentState } from '../agents/model.ts';
import type { Control, Face } from '../render/faces.ts';
import type { Usage } from '../usage/usage.ts';

/** Everything that decides what the keys show. */
export interface View {
  /** Undefined while Rex cannot be reached. In needs-you order, including those without a key. */
  agents: Agent[] | undefined;
  selectedPaneId: string | undefined;
  /** Undefined while it is not known. */
  usage: Usage | undefined;
  /** In percent. */
  brightness: number;
  /** Whether APPROVE and DENY do nothing for now, as one of them has just sent an answer. */
  isAnswerPaused: boolean;
  /** What to show for a moment in place of a key's normal face. */
  feedback: ReadonlyMap<FeedbackPlace, Outcome>;
}

/** A control's name, or an agent's pane ID, so that it moves along when agents change places. */
export type FeedbackPlace = string;

export type Outcome = Extract<Face, { type: 'feedback' }>['outcome'];

const KEYS = 32;

const CONTROL_KEYS = new Map<number, Control>([
  [24, 'APPROVE'],
  [25, 'DENY'],
  [27, 'STOP'],
  [29, 'NEXT'],
  [31, 'BRIGHT'],
]);
const OVERFLOW_KEY = 30;

/** The last column of the rows with agents. */
const USAGE_KEYS = new Map<number, keyof Usage>([
  [7, 'session'],
  [15, 'week'],
  [23, 'fable'],
]);
const AGENT_KEYS = Array.from({ length: 24 }, (_, key) => key).filter(
  (key) => !USAGE_KEYS.has(key),
);

const DARK: Face = { type: 'dark' };
const REX_UNREACHABLE: Face = { type: 'notice', lines: ['REX', 'NOT', 'REACHABLE'] };

export function controlAt(key: number): Control | undefined {
  return CONTROL_KEYS.get(key);
}

/** What each key shows, by key number. */
export function layOut(view: View): Face[] {
  const { visible, overflow } = fitToKeys(view.agents ?? []);
  const faces = Array.from({ length: KEYS }, () => DARK);
  if (view.agents === undefined) {
    faces[0] = REX_UNREACHABLE;
  }
  for (const [index, key] of AGENT_KEYS.entries()) {
    const agent = visible[index];
    faces[key] = agent === undefined ? (faces[key] ?? DARK) : agentFace(agent, view);
  }
  if (view.usage !== undefined) {
    for (const [key, name] of USAGE_KEYS) {
      faces[key] = { type: 'usage', label: name.toUpperCase(), ...view.usage[name] };
    }
  }
  for (const [key, control] of CONTROL_KEYS) {
    faces[key] = controlFace(control, view);
  }
  if (overflow > 0) {
    faces[OVERFLOW_KEY] = { type: 'overflow', count: overflow };
  }
  return faces;
}

/** The agent on a key, if it is an agent key that is in use. */
export function agentAt(key: number, { agents = [] }: View): Agent | undefined {
  return fitToKeys(agents).visible[AGENT_KEYS.indexOf(key)];
}

export function selectedAgent({ agents = [], selectedPaneId }: View): Agent | undefined {
  return agents.find(({ paneId }) => paneId === selectedPaneId);
}

/** Whether pressing the key would do something. */
export function isLit(control: Control, view: View): boolean {
  switch (control) {
    case 'APPROVE':
    case 'DENY':
      return !view.isAnswerPaused && isClaudeCodeIn('blocked', view);
    case 'STOP':
      return isClaudeCodeIn('working', view);
    case 'NEXT':
      return (view.agents ?? []).some(({ state }) => state === 'blocked');
    case 'BRIGHT':
      return true;
  }
}

/** Control keys never act on Codex agents. */
function isClaudeCodeIn(state: AgentState, view: View): boolean {
  const selected = selectedAgent(view);
  return selected?.program === 'claude-code' && selected.state === state;
}

function agentFace(agent: Agent, view: View): Face {
  const { paneId, state, blockedOn, project, subagents, program } = agent;
  const outcome = view.feedback.get(paneId);
  if (outcome !== undefined) {
    return { type: 'feedback', outcome, label: project };
  }
  return {
    type: 'agent',
    state,
    ...(blockedOn !== undefined && { blockedOn }),
    project,
    subagents,
    isCodex: program === 'codex',
    isSelected: paneId === view.selectedPaneId,
  };
}

function controlFace(control: Control, view: View): Face {
  const outcome = view.feedback.get(control);
  if (outcome !== undefined) {
    return { type: 'feedback', outcome, label: control };
  }
  return {
    type: 'control',
    control,
    isLit: isLit(control, view),
    ...(control === 'BRIGHT' && { detail: `${view.brightness}%` }),
  };
}
