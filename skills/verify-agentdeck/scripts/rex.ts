import { execFile, type ExecFileException } from 'node:child_process';
import { homedir } from 'node:os';
import { locateRex } from '../../../src/rex/locate.ts';

export interface Pane {
  session: string;
  id: string;
}

/** What a program in a pane reported, as Rex gives it. */
export interface StatusReport {
  id?: string;
  state: string;
  kind?: string;
  msg?: string;
  owner?: { pid: number; name: string } | null;
}

/** The real `rex` program, found in the same way as AgentDeck finds it. */
export function rexProgram(): string {
  const found = locateRex({ searchPath: process.env['PATH'], home: homedir() });
  if (!found.found) {
    throw new Error(`the rex program was not found in ${found.tried.join(', ')}`);
  }
  return found.path;
}

/** The environment without what this terminal's Rex and Claude Code put there. */
export function plainEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(REX_|CLAUDE)/.test(name)),
  );
}

export function runProgram(program: string, args: string[], env = plainEnvironment()) {
  return new Promise<string>((resolve, reject) => {
    execFile(program, args, { timeout: 15_000, env }, (error, stdout, stderr) => {
      if (error === null) {
        resolve(stdout);
      } else {
        reject(new Error(describe(error, stderr)));
      }
    });
  });
}

function describe({ message, code }: ExecFileException, stderr: string): string {
  return `${stderr.trim() || message} (exit ${code ?? 'by signal'})`;
}

/**
 * Creates throwaway sessions and works in them. It sends keys to those sessions only: every
 * call that changes something first checks the session against the ones created here.
 */
export class ThrowawayRex {
  readonly program = rexProgram();
  /** The server's address, or undefined for the user's own server. */
  private readonly server: string | undefined;
  private readonly sessions: Set<string>;

  /** `sessions` are those created by an earlier run of the same tool. */
  constructor(server: string | undefined, sessions: string[] = []) {
    this.server = server;
    this.sessions = new Set(sessions);
  }

  async createSession(label: string, folder: string, command: string[]): Promise<Pane> {
    const created = await this.call('new', label, '--cwd', folder, '--json', '--', ...command);
    const session = field(JSON.parse(created), 'session_id');
    this.sessions.add(session);
    const [first] = await this.panesOf(session);
    if (first === undefined) {
      throw new Error('the new session has no pane');
    }
    return first;
  }

  /** Opens a pane in a new tab. */
  async addPane(session: string, folder: string, command: string[]): Promise<Pane> {
    this.checkOwn(session);
    const before = new Set((await this.panesOf(session)).map(({ id }) => id));
    await this.call('run', '-s', session, '-c', folder, '--json', '--', ...command);
    const added = (await this.panesOf(session)).find(({ id }) => !before.has(id));
    if (added === undefined) {
      throw new Error('the new pane is not listed');
    }
    return added;
  }

  async closePane({ session, id }: Pane): Promise<void> {
    this.checkOwn(session);
    await this.call('block', 'close', '-s', session, id);
  }

  /** Types a line and presses Enter. */
  async say(pane: Pane, text: string): Promise<void> {
    this.checkOwn(pane.session);
    await this.call('send', '-s', pane.session, '-b', pane.id, text);
    // Claude Code takes an Enter that comes with the text for a line break in it.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await this.press(pane, 'Enter');
  }

  async press({ session, id }: Pane, ...keys: string[]): Promise<void> {
    this.checkOwn(session);
    await this.call('send-key', '-s', session, '-b', id, ...keys);
  }

  screen({ session, id }: Pane): Promise<string> {
    return this.call('capture', '-s', session, '-b', id, '--trim');
  }

  async status({ session, id }: Pane): Promise<StatusReport[]> {
    const reply = await this.call('block', 'call', '-s', session, '-b', id, 'program_status');
    return (JSON.parse(reply) as { records: StatusReport[] | null }).records ?? [];
  }

  /** The report of the agent itself, as opposed to those of its tasks. */
  async mainReport(pane: Pane): Promise<StatusReport | undefined> {
    return (await this.status(pane)).find(({ id = '' }) => id === '');
  }

  /** The ID of the process that runs in the foreground of a pane. */
  async foregroundProcess({ session, id }: Pane): Promise<number | undefined> {
    const reply = await this.call('block', 'call', '-s', session, '-b', id, 'process');
    return (JSON.parse(reply) as { foreground: { pid: number } | null }).foreground?.pid;
  }

  async closeSessions(): Promise<void> {
    for (const session of this.sessions) {
      await this.call('kill', session).catch((error: unknown) => {
        // It is gone already if every program in it has ended.
        if (!String(error).endsWith('(exit 3)')) {
          throw error;
        }
      });
      this.sessions.delete(session);
    }
  }

  private async panesOf(session: string): Promise<Pane[]> {
    const reply = await this.call('block', 'ls', '-s', session, '--json');
    const { blocks } = JSON.parse(reply) as { blocks: unknown[] | null };
    return (blocks ?? []).map((block) => ({ session, id: field(block, 'block_id') }));
  }

  private checkOwn(session: string): void {
    if (!this.sessions.has(session)) {
      throw new Error(`refused: ${session} was not created by this tool`);
    }
  }

  private call(...args: string[]): Promise<string> {
    const server = this.server === undefined ? [] : ['--server', this.server];
    return runProgram(this.program, [...server, '--autostart=false', ...args]);
  }
}

function field(from: unknown, name: string): string {
  const value = (from as Record<string, unknown>)[name];
  if (typeof value !== 'string') {
    throw new Error(`rex gave no ${name}`);
  }
  return value;
}
