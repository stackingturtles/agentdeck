/**
 * Prepares what the person at the desk needs for ../desk-checklist.md, so that they only press
 * keys and look. It works in a throwaway session on the user's own Rex server, because only that
 * one has the Rex app that must come to the front.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Face } from '../../../src/render/faces.ts';
import { Agent } from './agent.ts';
import { cleanUp, OwnServer, ROOT, SERVER } from './own-server.ts';
import { showOnDeck } from './program.ts';
import { ThrowawayRex, type Pane } from './rex.ts';

const FOLDER = join(realpathSync(tmpdir()), 'agentdeck-desk');
const STATE = join(FOLDER, 'panes.json');
/** The pane of the agent in the separate server. */
const SEPARATE_PANE = join(ROOT, 'pane.json');

const USAGE = `Usage: node skills/verify-agentdeck/scripts/desk.ts COMMAND
  faces             draw sample faces and print key presses, until Ctrl-C
  setup             open a throwaway session with alpha and beta (Claude Code) and gamma (Codex)
  add               open a pane with a third Claude Code agent, delta
  remove NAME       close the pane of an agent
  hello NAME        give an agent a short turn
  story NAME        give an agent a long turn
  write NAME        have an agent ask for permission to write a file
  two NAME          have an agent ask for permission to write two files, one after the other
  question NAME     have an agent ask a question
  stranger          open a pane where Claude Code asks whether to trust the folder
  status            say what Rex reports about the agents, and which files they wrote
  server start      start a separate Rex server with one agent, or start it again
  server stop       stop that server
  clean             close and remove everything that this command made`;

type Panes = Record<string, Pane>;

function readPanes(): Panes {
  if (!existsSync(STATE)) {
    throw new Error('there is no throwaway session yet; run setup first');
  }
  return JSON.parse(readFileSync(STATE, 'utf8')) as Panes;
}

function savePanes(panes: Panes): void {
  writeFileSync(STATE, JSON.stringify(panes, null, 2));
}

/** The user's own server, in which only the recorded session may be touched. */
function userRex(panes: Panes): ThrowawayRex {
  return new ThrowawayRex(
    undefined,
    Object.values(panes).map(({ session }) => session),
  );
}

function agentNamed(name: string): Agent {
  const panes = readPanes();
  const pane = panes[name];
  if (pane === undefined) {
    throw new Error(`there is no ${name}; there are ${Object.keys(panes).join(', ')}`);
  }
  return new Agent(userRex(panes), pane, join(FOLDER, name));
}

async function setup(): Promise<void> {
  if (existsSync(STATE)) {
    throw new Error('there is a throwaway session already; run clean first');
  }
  mkdirSync(FOLDER, { recursive: true });
  const rex = userRex({});
  const alpha = await Agent.claude(rex, join(FOLDER, 'alpha'));
  const { session } = alpha.pane;
  // Straight away, so that clean can close the session whatever happens next.
  savePanes({ alpha: alpha.pane });
  await alpha.getReady();
  const beta = await Agent.claude(rex, join(FOLDER, 'beta'), session);
  savePanes({ alpha: alpha.pane, beta: beta.pane });
  await beta.getReady();
  const gamma = await Agent.codex(rex, join(FOLDER, 'gamma'), session);
  savePanes({ alpha: alpha.pane, beta: beta.pane, gamma: gamma.pane });
  await gamma.reaches(['idle']);
}

async function openPane(name: string): Promise<Agent> {
  const panes = readPanes();
  if (panes[name] !== undefined) {
    await closePane(name);
  }
  const session = panes['alpha']?.session;
  const agent = await Agent.claude(userRex(panes), join(FOLDER, name), session);
  savePanes({ ...readPanes(), [name]: agent.pane });
  return agent;
}

async function closePane(name: string): Promise<void> {
  const { rex, pane } = agentNamed(name);
  await rex.closePane(pane);
  savePanes(Object.fromEntries(Object.entries(readPanes()).filter(([other]) => other !== name)));
}

async function status(): Promise<void> {
  for (const name of Object.keys(readPanes())) {
    const agent = agentNamed(name);
    const { state = 'gone', msg = '' } = (await agent.report()) ?? {};
    const files = readdirSync(agent.folder).join(', ');
    console.log([name, state, msg, await agent.mode(), `files: ${files || 'none'}`].join(' | '));
  }
}

async function writeFiles(name: string, count: number): Promise<void> {
  const agent = agentNamed(name);
  const existing = readdirSync(agent.folder).length;
  const numbers = Array.from({ length: count }, (_, index) => existing + index + 1);
  await agent.askToWrite(...numbers.map((number) => `file-${number}.txt`));
}

async function separateServer(action: string | undefined): Promise<void> {
  if (action === 'stop') {
    await new OwnServer().stop();
    return;
  }
  if (action !== 'start') {
    throw new Error('say server start or server stop');
  }
  if (existsSync(ROOT)) {
    await new OwnServer().start();
    const pane = JSON.parse(readFileSync(SEPARATE_PANE, 'utf8')) as Pane;
    const rex = new ThrowawayRex(SERVER, [pane.session]);
    await new Agent(rex, pane, join(ROOT, 'alpha')).reaches(['idle', 'done']);
    return;
  }
  await OwnServer.start();
  const agent = await Agent.claude(new ThrowawayRex(SERVER), join(ROOT, 'alpha'));
  writeFileSync(SEPARATE_PANE, JSON.stringify(agent.pane));
  await agent.getReady();
  // Rex resumes Claude Code after a restart only when there is a conversation to resume.
  await agent.say('Say hello. Use no tools.');
  await agent.reaches(['done']);
  console.log(`Start AgentDeck with:\n  REX_SERVER=${SERVER} node dist/main.js`);
}

async function clean(): Promise<void> {
  if (existsSync(STATE)) {
    await userRex(readPanes()).closeSessions();
  }
  rmSync(FOLDER, { recursive: true, force: true });
  await cleanUp();
}

/** Every state, a selected agent and a Codex agent, with something in each corner. */
async function faces(): Promise<void> {
  const agent = { type: 'agent', subagents: 0, isCodex: false, isSelected: false } as const;
  const samples: [number, Face][] = [
    [0, { ...agent, project: 'top-left', state: 'blocked', blockedOn: 'permission' }],
    [1, { ...agent, project: 'webshop', state: 'error' }],
    [2, { ...agent, project: 'billing-api', state: 'done' }],
    [3, { ...agent, project: 'agentdeck', state: 'working', subagents: 3 }],
    [4, { ...agent, project: 'notes', state: 'idle' }],
    [5, { ...agent, project: 'website', state: 'done', isSelected: true }],
    [6, { ...agent, project: 'scripts', state: 'working', isCodex: true }],
    [7, { ...agent, project: 'top-right', state: 'blocked', blockedOn: 'question' }],
    [24, { type: 'control', control: 'APPROVE', isLit: true }],
    [31, { type: 'control', control: 'BRIGHT', isLit: true, detail: '70%' }],
  ];
  console.log('Press the four corner keys. Ctrl-C ends this.');
  await showOnDeck(samples, (key) => {
    console.log(`key ${key} was pressed`);
  });
}

const COMMANDS: Record<string, (args: string[]) => Promise<void>> = {
  faces,
  setup,
  add: async () => (await openPane('delta')).getReady(),
  remove: ([name = '']) => closePane(name),
  hello: ([name = '']) => agentNamed(name).say('Say hello. Use no tools.'),
  story: ([name = '']) =>
    agentNamed(name).say('Write a story of 3000 words about a lighthouse. Use no tools.'),
  write: ([name = '']) => writeFiles(name, 1),
  two: ([name = '']) => writeFiles(name, 2),
  question: ([name = '']) =>
    agentNamed(name).askUntilBlocked(
      'Use the AskUserQuestion tool to ask me which colour I prefer, red or blue.',
    ),
  stranger: async () => (await openPane('stranger')).reaches(['blocked']),
  status,
  server: ([action]) => separateServer(action),
  clean,
};

const [name = '', ...args] = process.argv.slice(2);
const command = COMMANDS[name];
if (command === undefined) {
  console.error(USAGE);
  process.exit(2);
}
try {
  await command(args);
  console.log(`${name}: ready`);
} catch (error) {
  console.error(String(error));
  process.exit(1);
}
