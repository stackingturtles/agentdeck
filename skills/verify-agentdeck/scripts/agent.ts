import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Pane, StatusReport, ThrowawayRex } from './rex.ts';
import { waitUntil } from './report.ts';

const CLAUDE = ['claude', '--model', 'haiku', '--permission-mode', 'default'];

/** A throwaway coding agent in its own folder. The folder's name is its project name. */
export class Agent {
  readonly rex: ThrowawayRex;
  readonly pane: Pane;
  readonly folder: string;

  constructor(rex: ThrowawayRex, pane: Pane, folder: string) {
    this.rex = rex;
    this.pane = pane;
    this.folder = folder;
  }

  /** Starts Claude Code, and leaves it at whatever it asks first. */
  static claude(rex: ThrowawayRex, folder: string, session?: string): Promise<Agent> {
    // Only what the subagent and background journeys run goes unasked.
    return Agent.start(
      rex,
      folder,
      [...CLAUDE, '--allowedTools', 'Bash(sleep:*)', 'Agent'],
      session,
    );
  }

  /** Its pane stays when the agent ends. */
  static async claudeInShell(rex: ThrowawayRex, folder: string, session: string): Promise<Agent> {
    const agent = await Agent.start(rex, folder, ['zsh', '-f'], session);
    await sleep(1000);
    await agent.say(CLAUDE.join(' '));
    return agent;
  }

  static codex(rex: ThrowawayRex, folder: string, session: string): Promise<Agent> {
    return Agent.start(rex, folder, ['codex', '-s', 'read-only', '-a', 'never'], session);
  }

  private static async start(
    rex: ThrowawayRex,
    folder: string,
    command: string[],
    session?: string,
  ): Promise<Agent> {
    mkdirSync(folder, { recursive: true });
    const pane =
      session === undefined
        ? await rex.createSession('agentdeck-throwaway', folder, command)
        : await rex.addPane(session, folder, command);
    return new Agent(rex, pane, folder);
  }

  report(): Promise<StatusReport | undefined> {
    return this.rex.mainReport(this.pane);
  }

  async state(): Promise<string> {
    return (await this.report())?.state ?? 'none';
  }

  /** Waits until the agent reports one of these states, and fails the run if it does not. */
  async reaches(states: string[], milliseconds = 60_000): Promise<void> {
    if (!(await waitUntil(async () => states.includes(await this.state()), milliseconds))) {
      const screen = await this.rex.screen(this.pane);
      throw new Error(
        `the agent did not become ${states.join(' or ')}; its pane shows:\n${screen}`,
      );
    }
  }

  /** Waits for the agent, and tells Claude Code to trust its folder if it asks. */
  async getReady(): Promise<void> {
    await this.reaches(['idle', 'blocked']);
    if ((await this.report())?.msg === 'trust this folder') {
      await sleep(500);
      await this.rex.press(this.pane, 'Down');
      await sleep(300);
      await this.rex.press(this.pane, 'Enter');
      await this.reaches(['idle']);
    }
    // It reports idle a moment before it takes input.
    await sleep(2000);
  }

  /** Types an instruction, once the agent has finished what it is doing. */
  async say(text: string): Promise<void> {
    await waitUntil(async () => (await this.state()) !== 'working', 30_000);
    const state = await this.state();
    // The Enter would say yes to a permission prompt, and one can come at any time during a turn.
    if (state === 'blocked' || state === 'working') {
      throw new Error(`refused: the agent is ${state}`);
    }
    await this.rex.say(this.pane, text);
  }

  /** Gives it something to do that ends in a prompt, and waits for that. */
  async askUntilBlocked(text: string): Promise<void> {
    await this.say(text);
    await this.reaches(['blocked']);
    // The status can be ahead of the screen.
    await sleep(700);
  }

  async askToWrite(...names: string[]): Promise<void> {
    const calls = names.map((name) => `create ${name} containing the word ${name}`).join(', and ');
    await this.askUntilBlocked(
      `Use the Write tool to ${calls}. Make all calls in one message. Do nothing else, and end your turn.`,
    );
  }

  /** The line of the pane that names the permission mode. */
  async mode(): Promise<string> {
    const lines = (await this.rex.screen(this.pane)).split('\n');
    const line = lines.findLast((text) => /[⏵⏸]/.test(text)) ?? '';
    return line.replace(/ · .*| \(.*/, '').trim();
  }

  path(name: string): string {
    return join(this.folder, name);
  }
}
