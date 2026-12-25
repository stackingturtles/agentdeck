import { messageOf } from '../errors.ts';
import {
  readApps,
  readEvent,
  readForegroundFolder,
  readPanes,
  readSessions,
  readStatus,
  type ListedPane,
  type Pane,
  type PaneAddress,
  type RexEvent,
  type Session,
  type StatusRecord,
} from './messages.ts';
import {
  ProgramFailure,
  systemProcesses,
  type ProcessRunner,
  type RunningProcess,
  type StreamHandlers,
} from './processes.ts';

/** What a connection reports. After `onDisconnected`, or after `stop()`, nothing more is called. */
export interface RexHandlers {
  /** The full state, once, before the first event. */
  onSnapshot(panes: Pane[]): void;
  onEvent(event: RexEvent): void;
  onWarning(message: string): void;
  onDisconnected(reason: string): void;
}

/** Looks up what events leave out. Each gives nothing if the pane or session no longer exists. */
export interface PaneReader {
  listPanes(sessionId: string): Promise<SessionPanes | undefined>;
  readStatus(sessionId: string, paneId: string): Promise<StatusRecord[] | undefined>;
  readWorkingFolder(sessionId: string, paneId: string): Promise<string | undefined>;
  /** Whether a process that made a report is still there. */
  isRunning(pid: number): boolean;
}

export interface JumpReport {
  /** How many Rex apps there were to choose from. */
  apps: number;
  failure?: { step: string; reason: string };
}

interface SessionPanes {
  sessionLabel: string;
  panes: ListedPane[];
}

const CALL_TIMEOUT_MS = 5000;

/** The exit code with which `rex` says that a target does not exist. */
const NOT_FOUND = 3;

// If the user stopped the Rex server, looking at it must not start it again.
const NEVER_START_REX = '--autostart=false';

// Programs coming and going, which every read call of our own causes.
const CLIENT_EVENTS = ['client_connected', 'client_disconnected', 'client_joined', 'client_left'];

/** The only code that talks to Rex. It runs the `rex` program found by `locateRex`. */
export class Rex implements PaneReader {
  private readonly program: string;
  private readonly processes: ProcessRunner;

  constructor(program: string, processes = systemProcesses) {
    this.program = program;
    this.processes = processes;
  }

  /** Follows changes and reads the state they apply to. To reconnect, call it again. */
  connect(handlers: RexHandlers): RexConnection {
    return new RexConnection(this, handlers, (stream) =>
      this.processes.start(this.program, ['events', '--all', '--json', NEVER_START_REX], stream),
    );
  }

  /** Every pane of every session, with its status. */
  async readSnapshot(): Promise<Pane[]> {
    const sessions = readSessions(await this.call('ls', '--json'));
    const panes = await Promise.all(sessions.map((session) => this.readSession(session)));
    return panes.flat();
  }

  async listPanes(sessionId: string): Promise<SessionPanes | undefined> {
    const [sessions, panes] = await Promise.all([
      this.call('ls', '--json').then(readSessions),
      this.readPaneList(sessionId),
    ]);
    const session = sessions.find((candidate) => candidate.sessionId === sessionId);
    return session && panes && { sessionLabel: session.sessionLabel, panes };
  }

  async readStatus(sessionId: string, paneId: string): Promise<StatusRecord[] | undefined> {
    const reply = await this.readFromPane(sessionId, paneId, 'program_status');
    return reply === undefined ? undefined : readStatus(reply);
  }

  async readWorkingFolder(sessionId: string, paneId: string): Promise<string | undefined> {
    const reply = await this.readFromPane(sessionId, paneId, 'process');
    return reply === undefined ? undefined : readForegroundFolder(reply);
  }

  isRunning(pid: number): boolean {
    return this.processes.isRunning(pid);
  }

  /** The text that a pane shows. Gives nothing if the pane no longer exists. */
  readScreen(sessionId: string, paneId: string): Promise<string | undefined> {
    return this.readIfFound('capture', '-s', sessionId, '-b', paneId, '--trim');
  }

  /** Presses keys in a pane, given by their Rex names. Rejects if that fails. */
  async sendKeys(sessionId: string, paneId: string, keys: string[]): Promise<void> {
    await this.call('send-key', '-s', sessionId, '-b', paneId, ...keys);
  }

  /**
   * Shows a pane in the Rex app and brings the app to the front. Stops at the first step that
   * fails. The app gets a new ID every time it connects, so it is looked up each time.
   */
  async jumpTo({ sessionId, tabId, paneId }: PaneAddress): Promise<JumpReport> {
    let apps: string[] = [];
    let step = 'finding the Rex app';
    try {
      apps = readApps(await this.call('client', 'ls', '--json'));
      const [app] = apps;
      if (app === undefined) {
        throw new Error('no Rex app is connected');
      }
      step = 'showing the session and tab';
      const target = [`session_id=${sessionId}`, `window_id=${tabId}`];
      await this.call('-C', app, 'do', 'session.select', ...target);
      step = 'focusing the pane';
      await this.call('focus', '-s', sessionId, paneId);
      step = 'bringing Rex to the front';
      await this.processes.run('/usr/bin/open', ['-a', 'Rex'], CALL_TIMEOUT_MS);
      return { apps: apps.length };
    } catch (error) {
      const reason = messageOf(error);
      return { apps: apps.length, failure: { step, reason } };
    }
  }

  private async readSession(session: Session): Promise<Pane[]> {
    const listed = (await this.readPaneList(session.sessionId)) ?? [];
    const panes = await Promise.all(listed.map((pane) => this.readPane(session, pane)));
    return panes.filter((pane) => pane !== undefined);
  }

  /** Gives nothing for a pane that was closed since it was listed. */
  private async readPane(
    session: Session,
    { isTerminal, ...pane }: ListedPane,
  ): Promise<Pane | undefined> {
    const { sessionId } = session;
    // Other kinds of pane have no programs, and Rex refuses to answer for them.
    const records = isTerminal ? await this.readStatus(sessionId, pane.paneId) : [];
    if (records === undefined) {
      return undefined;
    }
    const workingFolder =
      records.length > 0 ? await this.readWorkingFolder(sessionId, pane.paneId) : undefined;
    return { ...session, ...pane, records, ...(workingFolder !== undefined && { workingFolder }) };
  }

  private async readPaneList(sessionId: string): Promise<ListedPane[] | undefined> {
    const reply = await this.readIfFound('block', 'ls', '-s', sessionId, '--json');
    return reply === undefined ? undefined : readPanes(reply);
  }

  private readFromPane(
    sessionId: string,
    paneId: string,
    method: string,
  ): Promise<string | undefined> {
    return this.readIfFound('block', 'call', '-s', sessionId, '-b', paneId, method);
  }

  /** Panes close at any time, so an answer that one does not exist is not a failed read. */
  private async readIfFound(...args: string[]): Promise<string | undefined> {
    try {
      return await this.call(...args);
    } catch (error) {
      if (error instanceof ProgramFailure && error.exitCode === NOT_FOUND) {
        return undefined;
      }
      throw error;
    }
  }

  private call(...args: string[]): Promise<string> {
    return this.processes.run(this.program, [...args, NEVER_START_REX], CALL_TIMEOUT_MS);
  }
}

/**
 * One run of the event process, from `connect()` until it stops or fails. Its reads belong to
 * the connection: one that fails ends it, and none gives an answer once it has ended.
 */
class RexConnection implements PaneReader {
  private readonly rex: Rex;
  private readonly handlers: RexHandlers;
  private readonly process: RunningProcess;
  private isOpen = true;
  /** Events that arrived before the snapshot; undefined once it has been delivered. */
  private held: RexEvent[] | undefined = [];
  private partialLine = '';

  constructor(
    rex: Rex,
    handlers: RexHandlers,
    startEvents: (stream: StreamHandlers) => RunningProcess,
  ) {
    this.rex = rex;
    this.handlers = handlers;
    this.process = startEvents({
      onOutput: (chunk) => {
        this.receive(chunk);
      },
      onEnd: (reason) => {
        this.disconnect(`the Rex event stream stopped: ${reason}`);
      },
    });
    void this.start();
  }

  listPanes(sessionId: string): Promise<SessionPanes | undefined> {
    return this.whileOpen(this.rex.listPanes(sessionId));
  }

  readStatus(sessionId: string, paneId: string): Promise<StatusRecord[] | undefined> {
    return this.whileOpen(this.rex.readStatus(sessionId, paneId));
  }

  readWorkingFolder(sessionId: string, paneId: string): Promise<string | undefined> {
    return this.whileOpen(this.rex.readWorkingFolder(sessionId, paneId));
  }

  isRunning(pid: number): boolean {
    return this.rex.isRunning(pid);
  }

  stop(): void {
    this.isOpen = false;
    this.process.stop();
  }

  private disconnect(reason: string): void {
    if (this.isOpen) {
      this.stop();
      this.handlers.onDisconnected(reason);
    }
  }

  private async whileOpen<T>(read: Promise<T>): Promise<T | undefined> {
    try {
      const answer = await read;
      return this.isOpen ? answer : undefined;
    } catch (error) {
      this.disconnect(`reading from Rex failed: ${messageOf(error)}`);
      return undefined;
    }
  }

  private async start(): Promise<void> {
    const panes = await this.whileOpen(this.rex.readSnapshot());
    if (panes === undefined) {
      return;
    }
    this.handlers.onSnapshot(panes);
    const held = this.held ?? [];
    this.held = undefined;
    for (const event of held) {
      this.deliver(event);
    }
  }

  private receive(chunk: string): void {
    const lines = (this.partialLine + chunk).split('\n');
    this.partialLine = lines.pop() ?? '';
    for (const line of lines) {
      this.receiveLine(line);
    }
  }

  private receiveLine(line: string): void {
    if (!this.isOpen) {
      return;
    }
    const event = readEvent(line);
    if (event === undefined) {
      this.handlers.onWarning('skipped a line from Rex that is not valid JSON');
    } else if (event.type !== 'other' || !CLIENT_EVENTS.includes(event.name)) {
      this.deliver(event);
    }
  }

  private deliver(event: RexEvent): void {
    if (this.held !== undefined) {
      this.held.push(event);
    } else if (this.isOpen) {
      this.handlers.onEvent(event);
    }
  }
}
