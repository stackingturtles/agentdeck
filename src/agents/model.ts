import type { StatusRecord } from '../rex/messages.ts';

type Program = 'claude-code' | 'codex';

/** In needs-you order: the agents that most need the user come first. */
const STATES = ['blocked', 'error', 'done', 'working', 'idle'] as const;

export type AgentState = (typeof STATES)[number];

export type BlockedOn = 'permission' | 'question' | 'sign-in';

/** A pane with a coding agent in it. */
export interface Agent {
  sessionId: string;
  tabId: string;
  paneId: string;
  program: Program;
  project: string;
  state: AgentState;
  /** Absent when the agent is not blocked, or did not say on what. */
  blockedOn?: BlockedOn;
  subagents: number;
  /** From the agent's last report about itself, if it has made one. */
  message?: string;
  reportedAt?: string;
}

/** What is known about a pane, whether or not there is an agent in it. */
export interface PaneFacts {
  sessionId: string;
  paneId: string;
  sessionLabel: string | undefined;
  tabId: string | undefined;
  workingFolder: string | undefined;
  records: StatusRecord[];
}

/** The top three rows, less the last column, which shows the usage. */
const AGENT_KEYS = 21;

const PROGRAMS: readonly Program[] = ['claude-code', 'codex'];

const BLOCKED_ON = new Map<string | undefined, BlockedOn>([
  ['permission', 'permission'],
  ['question', 'question'],
  ['auth', 'sign-in'],
]);

/**
 * Claude Code also reports background shell commands as tasks, and only the ID tells which is
 * which. This form was observed and is not documented.
 */
const SUBAGENT_ID = /^a[0-9a-f]{16}$/;

/** The agent program in a pane, going by its main record, or by its tasks if it has none. */
export function agentProgram(records: StatusRecord[]): Program | undefined {
  const main = mainRecord(records);
  const programs = main === undefined ? records : [main];
  return PROGRAMS.find((program) =>
    programs.some(({ effectiveProgram }) => effectiveProgram === program),
  );
}

export function mainRecord(records: StatusRecord[]): StatusRecord | undefined {
  return records.find(({ id }) => id === '');
}

/** The agent in a pane, or nothing if there is none or the pane is not in a tab. */
export function toAgent({ tabId, records, ...pane }: PaneFacts): Agent | undefined {
  const program = agentProgram(records);
  if (program === undefined || tabId === undefined) {
    return undefined;
  }
  const main = mainRecord(records);
  const state = STATES.find((known) => known === main?.state) ?? 'idle';
  const blockedOn = state === 'blocked' ? BLOCKED_ON.get(main?.kind) : undefined;
  return {
    sessionId: pane.sessionId,
    tabId,
    paneId: pane.paneId,
    program,
    project: projectName(pane.workingFolder, pane.sessionLabel),
    state,
    ...(blockedOn !== undefined && { blockedOn }),
    subagents: records.filter(isActiveSubagent).length,
    ...(main?.message !== undefined && { message: main.message }),
    ...(main !== undefined && { reportedAt: main.updatedAt }),
  };
}

function isActiveSubagent({ id, state }: StatusRecord): boolean {
  return SUBAGENT_ID.test(id) && (state === 'working' || state === 'blocked');
}

function projectName(workingFolder = '', sessionLabel = ''): string {
  const folder = workingFolder.split('/').findLast((segment) => segment !== '');
  return folder ?? (sessionLabel === '' ? 'unknown' : sessionLabel);
}

/** Report times play no part, so that keys do not move without reason. */
export function compareByNeed(a: Agent, b: Agent): number {
  return (
    STATES.indexOf(a.state) - STATES.indexOf(b.state) ||
    a.project.toLowerCase().localeCompare(b.project.toLowerCase(), 'en') ||
    (a.paneId < b.paneId ? -1 : 1)
  );
}

/** The agents that have a key, and how many do not fit. */
export function fitToKeys(agents: Agent[]): { visible: Agent[]; overflow: number } {
  return {
    visible: agents.slice(0, AGENT_KEYS),
    overflow: Math.max(0, agents.length - AGENT_KEYS),
  };
}
