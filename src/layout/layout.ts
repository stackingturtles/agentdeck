import { fitToKeys, type Agent } from '../agents/model.ts';
import type { Control, Face } from '../render/faces.ts';

/** Everything that decides what the keys show. */
export interface View {
  /** Undefined while Rex cannot be reached. In needs-you order, including those without a key. */
  agents: Agent[] | undefined;
  /** In percent. */
  brightness: number;
  /** What to show for a moment in place of a key's normal face. */
  feedback: ReadonlyMap<Control, Outcome>;
}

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
  for (const [key, agent] of visible.entries()) {
    faces[key] = agentFace(agent);
  }
  for (const [key, control] of CONTROL_KEYS) {
    faces[key] = controlFace(control, view);
  }
  if (overflow > 0) {
    faces[OVERFLOW_KEY] = { type: 'overflow', count: overflow };
  }
  return faces;
}

/** Whether pressing the key would do something. */
export function isLit(control: Control, { agents = [] }: View): boolean {
  switch (control) {
    case 'NEXT':
      return agents.some(({ state }) => state === 'blocked');
    case 'BRIGHT':
      return true;
    default:
      return false;
  }
}

function agentFace(agent: Agent): Face {
  const { state, blockedOn, project, subagents, program } = agent;
  return {
    type: 'agent',
    state,
    ...(blockedOn !== undefined && { blockedOn }),
    project,
    subagents,
    isCodex: program === 'codex',
    isSelected: false,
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
