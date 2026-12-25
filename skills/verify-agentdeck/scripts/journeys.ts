import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Agent } from './agent.ts';
import { ROOT, type OwnServer } from './own-server.ts';
import { canOpenDeck, Command, CONTROL_KEYS, Program } from './program.ts';
import { waitUntil, type Report } from './report.ts';
import type { ThrowawayRex } from './rex.ts';

export interface Setting {
  report: Report;
  server: OwnServer;
  rex: ThrowawayRex;
}

const PERMISSION = { blockedOn: 'permission' } as const;
const { APPROVE, DENY, STOP, NEXT, BRIGHT } = CONTROL_KEYS;

const folder = (name: string) => join(ROOT, name);

/** Start, exit, and waiting for a deck that another program holds. */
export async function startAndExit({ report, rex }: Setting): Promise<void> {
  const refused = new Command('--bogus');
  report.check(
    'start-usage',
    'an unknown option prints a usage line and exits with code 2',
    (await refused.exit) === 2 && refused.has('Usage: agentdeck'),
    refused.lines.join(' | '),
  );

  const agent = await Agent.claude(rex, folder('alpha'));
  await agent.getReady();
  const first = new Command();
  await report.checkWithin(
    'start-lines',
    'names the deck, and says that Rex is connected with 1 agent',
    3000,
    () => first.has('Stream Deck XL') && first.has('with 1 agent.'),
    () => first.lines.join(' | '),
  );
  report.check(
    'start-encoder',
    'gives no warning about slow drawing',
    !first.has('Warning'),
    first.lines.join(' | '),
  );

  const second = new Command();
  await report.checkWithin(
    'deck-in-use',
    'a second program says that the deck is in use, names the Elgato app, and keeps running',
    5000,
    () => second.has('in use') && second.has('Elgato'),
    () => second.lines.join(' | '),
  );
  report.check('exit-code', 'Ctrl-C twice ends the first with code 0', (await first.stop()) === 0);
  await report.checkWithin(
    'deck-in-use',
    'the second takes over the deck once it is free',
    5000,
    () => second.has('Opened'),
    () => second.lines.join(' | '),
  );
  report.check(
    'exit-code',
    'Ctrl-C twice ends the second with code 0',
    (await second.stop()) === 0,
  );
  const result = await canOpenDeck();
  report.check(
    'exit-deck-free',
    'another program can open the deck straight away',
    result === 'opened',
    result,
  );
}

/** Agent keys: what they show, their order, and how they come and go. */
export async function agentKeys({ report, rex, server }: Setting): Promise<void> {
  const program = await Program.start();
  report.check(
    'agents-none',
    'with no agents all 24 agent keys are dark',
    program.agentKeys() === 0,
  );
  const alpha = await Agent.claude(rex, folder('alpha'));
  await alpha.reaches(['idle', 'blocked']);
  await report.checkWithin(
    'agents-appear',
    'a new agent gets a key by itself',
    1000,
    () => program.agentKeys() === 1,
  );
  await alpha.getReady();
  report.check('agents-face', 'its key says alpha and IDLE', program.keyOf('alpha', 'idle') === 0);

  await alpha.say('Say hello. Use no tools.');
  await alpha.reaches(['working', 'done']);
  await report.checkWithin(
    'agents-state',
    'its key says DONE after its turn',
    30_000,
    () => program.keyOf('alpha', 'done') === 0,
  );
  await subagents(report, program, alpha);

  const beta = await Agent.claude(rex, folder('beta'), alpha.pane.session);
  await beta.getReady();
  await beta.askToWrite('one.txt');
  await report.checkWithin(
    'agents-order',
    'an agent that asks for permission says PERMISSION, ahead of the others',
    1000,
    () =>
      program.keyOf('beta', 'blocked', PERMISSION) === 0 && program.keyOf('alpha', 'done') === 1,
  );
  program.savePicture(join(report.folder, 'agent-keys.png'));

  await rex.closePane(beta.pane);
  await report.checkWithin(
    'agents-disappear',
    'closing a pane removes its key',
    1000,
    () => program.agentKeys() === 1 && program.keyOf('alpha', 'done') === 0,
  );
  await codexAgent(report, program, rex, alpha.pane.session);
  await crash({ report, rex, server }, program, alpha.pane.session);
}

async function subagents(report: Report, program: Program, agent: Agent): Promise<void> {
  await agent.say(
    'In one message: launch 3 subagents (Agent tool, general-purpose) that each run the shell command "sleep 15" and answer ok, and run "sleep 60" with the Bash tool with run_in_background true. When all subagents are finished, say FINISHED.',
  );
  const tasks = async () => (await agent.rex.status(agent.pane)).filter(({ id = '' }) => id !== '');
  const describeTasks = async () => JSON.stringify((await tasks()).map(({ id }) => id));
  await report.checkWithin(
    'agents-subagents',
    'with 3 subagents and a background command, its key shows 3',
    60_000,
    async () =>
      program.keyOf('alpha', 'working', { subagents: 3 }) === 0 && (await tasks()).length === 4,
    describeTasks,
  );
  report.print(`     tasks reported by Rex: ${await describeTasks()}`);
  program.savePicture(join(report.folder, 'subagents.png'));
  const isSubagent = ({ id = '' }) => id.startsWith('a');
  await waitUntil(async () => !(await tasks()).some(isSubagent), 60_000);
  await report.checkWithin(
    'agents-subagents',
    'the number goes when they finish, while the command still runs',
    5000,
    async () => program.keyOf('alpha', 'working') === 0 && (await tasks()).length === 1,
    describeTasks,
  );
  await agent.reaches(['done'], 90_000);
}

async function codexAgent(
  report: Report,
  program: Program,
  rex: ThrowawayRex,
  session: string,
): Promise<void> {
  const codex = await Agent.codex(rex, folder('gamma'), session);
  await codex.reaches(['idle']);
  const face = { isCodex: true };
  await report.checkWithin(
    'agents-codex',
    'a Codex agent gets a key with "codex" on it',
    1000,
    () => program.keyOf('gamma', 'idle', face) >= 0,
  );
  await sleep(2000);
  // It may start with an announcement, which would take the Enter.
  await rex.press(codex.pane, 'Escape');
  await sleep(500);
  await codex.say('Write a story of 200 words about a lighthouse. Use no tools.');
  await codex.reaches(['working']);
  await report.checkWithin(
    'agents-codex',
    'its key says WORKING while Rex reports that it is working',
    1000,
    async () => program.keyOf('gamma', 'working', face) >= 0 && (await codex.state()) === 'working',
    () => codex.state(),
  );
  await report.checkWithin(
    'agents-codex',
    'its key says DONE after its turn, as Rex reports',
    60_000,
    async () => program.keyOf('gamma', 'done', face) >= 0 && (await codex.state()) === 'done',
  );
  await select(program, 'gamma', 'done', face);
  const sent = program.actions.length;
  for (const key of [APPROVE, DENY, STOP]) {
    program.press(key);
  }
  await sleep(1500);
  report.check(
    'control-codex',
    'APPROVE, DENY and STOP send nothing to a selected Codex agent',
    program.actions.length === sent && (await codex.state()) === 'done',
    program.actions.join(' | '),
  );
  await rex.closePane(codex.pane);
}

/** An agent that is killed cannot tell Rex, which then goes on reporting it. */
async function crash({ report, rex }: Setting, program: Program, session: string): Promise<void> {
  const agent = await Agent.claudeInShell(rex, folder('delta'), session);
  await agent.getReady();
  const owner = (await agent.report())?.owner;
  const foreground = await rex.foregroundProcess(agent.pane);
  if (owner?.name !== 'claude' || owner.pid !== foreground) {
    throw new Error(`it is not certain which process the agent is: ${JSON.stringify(owner)}`);
  }
  report.check('agents-crash', 'before the crash the agent has a key', program.agentKeys() === 2);
  process.kill(owner.pid, 'SIGKILL');
  await report.checkWithin(
    'agents-crash',
    `its key is gone after its process ${owner.pid} was killed`,
    5000,
    () => program.keyOf('delta', 'idle') === -1 && program.agentKeys() === 1,
  );
  const state = await agent.state();
  report.check('agents-crash', 'Rex itself still reported the agent then', state === 'idle', state);
}

/** The control keys, on real prompts of real agents. */
export async function controlKeys({ report, rex }: Setting): Promise<void> {
  const program = await Program.start();
  const alpha = await Agent.claude(rex, folder('alpha'));
  await alpha.getReady();
  await nothingSelected(report, program, alpha);
  await unknownPrompts({ report, rex }, program, alpha);
  await approveAndDeny(report, program, alpha);
  await queuedPrompts(report, program, alpha);
  await stopTurn(report, program, alpha);
  await nextWaiting({ report, rex }, program, alpha);
  await brightness(report, program);
  const refused = program.actions.filter((action) => action.startsWith('refused'));
  report.check('control-safe', 'nothing was tried outside Rex', refused.length === 0);
}

async function nothingSelected(report: Report, program: Program, agent: Agent): Promise<void> {
  const before = await agent.report();
  for (const key of [APPROVE, DENY, STOP]) {
    program.press(key);
  }
  await sleep(1500);
  const isSame = JSON.stringify(await agent.report()) === JSON.stringify(before);
  report.check(
    'control-none-selected',
    'with nothing selected, APPROVE, DENY and STOP do nothing',
    isSame && program.actions.length === 0,
    program.actions.join(' | '),
  );
}

async function unknownPrompts(
  { report, rex }: Pick<Setting, 'report' | 'rex'>,
  program: Program,
  alpha: Agent,
): Promise<void> {
  // Its folder is never trusted, so Claude Code asks every time.
  const name = 'stranger';
  const stranger = await Agent.claude(rex, folder(name), alpha.pane.session);
  await stranger.reaches(['blocked']);
  await leavesUnanswered(report, program, stranger, name, 'trust-folder');
  // The highlighted answer is "No, exit".
  await rex.press(stranger.pane, 'Enter');

  await alpha.askUntilBlocked(
    'Use the AskUserQuestion tool to ask me which colour I prefer, red or blue.',
  );
  await leavesUnanswered(report, program, alpha, 'alpha', 'question');
  await rex.press(alpha.pane, 'Escape');
  await alpha.reaches(['idle', 'done']);
}

/** Presses APPROVE and DENY at a prompt that they must not answer. */
async function leavesUnanswered(
  report: Report,
  program: Program,
  agent: Agent,
  project: string,
  prompt: string,
): Promise<void> {
  const before = await agent.report();
  const blockedOn = before?.kind === 'question' ? 'question' : 'permission';
  await select(program, project, 'blocked', { blockedOn });
  const sent = program.actions.length;
  const jumps = () => program.lines.filter((line) => line.includes('Remote Control must be on'));
  const jumpsBefore = jumps().length;
  for (const key of [APPROVE, DENY]) {
    program.press(key);
    await sleep(1500);
  }
  const after = await agent.report();
  report.check(
    'control-unknown',
    `APPROVE and DENY leave a ${prompt} prompt unanswered`,
    JSON.stringify(after) === JSON.stringify(before) && program.actions.length === sent,
    JSON.stringify(after),
  );
  report.check(
    'control-unknown',
    'they try to show the pane instead (no Rex app is connected here)',
    jumps().length === jumpsBefore + 2,
    program.lines.join(' | '),
  );
}

async function approveAndDeny(report: Report, program: Program, alpha: Agent): Promise<void> {
  const mode = await alpha.mode();
  await alpha.askToWrite('one.txt');
  await select(program, 'alpha', 'blocked', PERMISSION);
  let sent = program.actions.length;
  program.press(APPROVE);
  await report.checkWithin('approve-once', 'APPROVE lets the file be written', 5000, () =>
    existsSync(alpha.path('one.txt')),
  );
  await alpha.reaches(['done']);
  report.check(
    'approve-once',
    'one key was sent, and the press is reported as sent',
    program.actions.length === sent + 1 && (program.lines.at(-1) ?? '').endsWith(': sent'),
    [...program.actions, ...program.lines].join(' | '),
  );
  const modeAfter = await alpha.mode();
  report.check(
    'approve-mode',
    `the permission mode is the same as before: ${mode}`,
    mode !== '' && mode === modeAfter,
    modeAfter,
  );

  await alpha.askToWrite('two.txt');
  report.check(
    'approve-mode',
    'a second request like it asks again',
    (await alpha.state()) === 'blocked',
  );
  sent = program.actions.length;
  program.press(DENY);
  await alpha.reaches(['idle', 'done'], 10_000);
  await sleep(1000);
  report.check(
    'deny',
    'DENY sends one key, and the file is not written',
    program.actions.length === sent + 1 && !existsSync(alpha.path('two.txt')),
    program.actions.join(' | '),
  );
  await alpha.askToWrite('three.txt');
  program.press(APPROVE);
  await alpha.reaches(['done']);
  report.check(
    'deny',
    'the agent still carries out a new instruction',
    existsSync(alpha.path('three.txt')),
  );
}

async function queuedPrompts(report: Report, program: Program, alpha: Agent): Promise<void> {
  await alpha.askToWrite('four.txt', 'five.txt');
  const first = (await alpha.report())?.msg;
  const printed = program.lines.length;
  const sent = program.actions.length;
  program.press(APPROVE);
  await sleep(250);
  program.press(APPROVE);
  await report.checkWithin(
    'answer-pause',
    'after an answer APPROVE and DENY are dim',
    700,
    () => program.showsControl('APPROVE', false) && program.showsControl('DENY', false),
  );
  await report.checkWithin(
    'answer-pause',
    'a second later they are lit again, for the next prompt',
    2000,
    () => program.showsControl('APPROVE', true) && program.showsControl('DENY', true),
  );
  const { state, msg } = (await alpha.report()) ?? {};
  report.check(
    'answer-pause',
    'two quick presses of APPROVE answered one of two prompts, and the second one still waits',
    program.actions.length === sent + 1 &&
      state === 'blocked' &&
      msg !== first &&
      existsSync(alpha.path('four.txt')) &&
      !existsSync(alpha.path('five.txt')),
    [...program.actions.slice(sent), msg].join(' | '),
  );
  program.press(APPROVE);
  await alpha.reaches(['done']);
  const lines = program.lines.slice(printed);
  report.check(
    'approve-queued',
    'one more press answers the second, and two answers are reported as sent',
    existsSync(alpha.path('five.txt')) &&
      lines.length === 2 &&
      lines.every((line) => line.endsWith(': sent')),
    lines.join(' | '),
  );
}

async function stopTurn(report: Report, program: Program, alpha: Agent): Promise<void> {
  await alpha.say('Write a story of 800 words about a lighthouse. Use no tools.');
  await alpha.reaches(['working']);
  await sleep(2000);
  const sent = program.actions.length;
  program.press(STOP);
  await report.checkWithin(
    'stop',
    'STOP ends the turn, and the key says IDLE',
    5000,
    () => program.keyOf('alpha', 'idle', { isSelected: true }) >= 0,
  );
  await sleep(1500);
  program.press(STOP);
  await sleep(500);
  report.check(
    'stop',
    'one key was sent, and none by a press when the agent is idle',
    program.actions.length === sent + 1,
    program.actions.join(' | '),
  );
}

async function nextWaiting(
  { report, rex }: Pick<Setting, 'report' | 'rex'>,
  program: Program,
  alpha: Agent,
): Promise<void> {
  const selected = { isSelected: true, ...PERMISSION };
  const beta = await Agent.claude(rex, folder('beta'), alpha.pane.session);
  await beta.getReady();
  await beta.askToWrite('one.txt');
  await report.checkWithin(
    'select-follows',
    'the border stays with alpha when beta moves ahead of it',
    1000,
    () =>
      program.keyOf('beta', 'blocked', PERMISSION) === 0 &&
      program.keyOf('alpha', 'idle', { isSelected: true }) === 1,
  );
  await alpha.askToWrite('six.txt');
  for (const [project, other] of [
    ['beta', 'alpha'],
    ['alpha', 'beta'],
    ['beta', 'alpha'],
  ] as const) {
    program.press(NEXT);
    await report.checkWithin(
      'next',
      `NEXT moves the border to ${project}`,
      3000,
      () =>
        program.keyOf(project, 'blocked', selected) >= 0 &&
        program.keyOf(other, 'blocked', PERMISSION) >= 0,
    );
    await sleep(1200);
  }
  program.savePicture(join(report.folder, 'two-waiting.png'));
  program.press(DENY);
  await beta.reaches(['idle', 'done'], 10_000);
  await sleep(1000);
  program.press(NEXT);
  await sleep(1500);
  program.press(DENY);
  await alpha.reaches(['idle', 'done'], 10_000);
  await report.checkWithin('next', 'NEXT is dim when no agent is waiting', 2000, () =>
    program.showsControl('NEXT', false),
  );
}

async function brightness(report: Report, program: Program): Promise<void> {
  for (const level of [40, 15, 100, 70]) {
    program.press(BRIGHT);
    const face = { type: 'control', control: 'BRIGHT', isLit: true, detail: `${level}%` } as const;
    await report.checkWithin(
      'brightness',
      `BRIGHT sets the deck to ${level} percent and says so`,
      1000,
      () => program.brightness.at(-1) === level && program.shows(BRIGHT, face),
      () => program.brightness.join(', '),
    );
  }
  report.check('brightness', 'the deck started at 70 percent', program.brightness[0] === 70);
}

/** A Rex server and a deck that go away and come back. */
export async function recovery({ report, rex, server }: Setting): Promise<void> {
  const program = await Program.start();
  const alpha = await Agent.claude(rex, folder('alpha'));
  await alpha.getReady();
  // Rex resumes Claude Code after a restart only when there is a conversation to resume.
  await alpha.say('Say hello. Use no tools.');
  await alpha.reaches(['working', 'done']);
  await alpha.reaches(['done']);
  await select(program, 'alpha', 'done');
  program.press(BRIGHT);

  await server.stop();
  const isNotice = () =>
    program.shows(0, { type: 'notice', lines: ['REX', 'NOT', 'REACHABLE'] }) &&
    program.agentKeys() === 1;
  await report.checkWithin(
    'rex-away',
    'key 0 says REX NOT REACHABLE, 1 to 23 are dark',
    5000,
    isNotice,
  );
  program.savePicture(join(report.folder, 'rex-away.png'));
  const sent = program.actions.length;
  for (let key = 0; key <= 30; key += 1) {
    program.press(key);
  }
  await sleep(5000);
  const news = program.lines.filter((line) => line.startsWith('Rex cannot be reached'));
  report.check('rex-away', 'this is printed once', news.length === 1, news.join(' | '));
  report.check('rex-away', 'keys 0 to 30 do nothing', program.actions.length === sent);

  await server.start();
  await report.checkWithin(
    'rex-back',
    'it connects again by itself',
    5000,
    () => program.lines.filter((line) => line.startsWith('Connected to Rex')).length === 2,
    () => program.lines.join(' | '),
  );
  await alpha.reaches(['idle', 'done']);
  await report.checkWithin(
    'rex-back',
    'the agent has its key again once Rex reports it',
    5000,
    () => program.agentKeys() === 1 && !isNotice(),
  );

  program.forgetFaces();
  program.loseDeck();
  await report.checkWithin(
    'deck-back',
    'after a simulated loss the deck is opened again, with all keys drawn',
    5000,
    () => program.hasDrawnAllKeys(),
    () => program.lines.join(' | '),
  );
  report.check(
    'deck-back',
    'the brightness is as it was, 40 percent',
    program.brightness.at(-1) === 40,
    program.brightness.join(', '),
  );
}

/** Selects an agent, unless it is selected already. */
async function select(program: Program, ...[project, state, more]: Parameters<Program['keyOf']>) {
  const isSelected = () => program.keyOf(project, state, { ...more, isSelected: true }) >= 0;
  await waitUntil(() => isSelected() || program.keyOf(project, state, more) >= 0, 4000);
  if (isSelected()) {
    return;
  }
  const key = program.keyOf(project, state, more);
  if (key === -1) {
    throw new Error(`no key says ${project} and ${state}`);
  }
  const printed = program.lines.length;
  program.press(key);
  // As there is no Rex app to show the pane in, that is printed, and the key says FAILED for a second.
  await waitUntil(() => program.lines.length > printed, 4000);
  if (!(await waitUntil(isSelected, 4000))) {
    throw new Error(`the key of ${project} got no border`);
  }
}
