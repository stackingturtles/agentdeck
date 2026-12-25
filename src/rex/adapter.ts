import {
  readEvent,
  readPanes,
  readSessions,
  readStatus,
  readWorkingFolder,
  type ListedPane,
  type Pane,
  type RexEvent,
  type Session,
} from './messages.ts';
import {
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

const READ_TIMEOUT_MS = 5000;

// If the user stopped the Rex server, looking at it must not start it again.
const NEVER_START_REX = '--autostart=false';

// Programs coming and going, which every read call of our own causes.
const CLIENT_EVENTS = ['client_connected', 'client_disconnected', 'client_joined', 'client_left'];

/** The only code that talks to Rex. It runs the `rex` program found by `locateRex`. */
export class Rex {
  private readonly program: string;
  private readonly processes: ProcessRunner;

  constructor(program: string, processes = systemProcesses) {
    this.program = program;
    this.processes = processes;
  }

  /** Follows changes and reads the state they apply to. To reconnect, call it again. */
  connect(handlers: RexHandlers): RexConnection {
    return new RexConnection(
      handlers,
      (stream) =>
        this.processes.start(this.program, ['events', '--all', '--json', NEVER_START_REX], stream),
      () => this.readSnapshot(),
    );
  }

  /** Every pane of every session, with its status. */
  async readSnapshot(): Promise<Pane[]> {
    const sessions = readSessions(await this.read('ls', '--json'));
    const panes = await Promise.all(sessions.map((session) => this.readSession(session)));
    return panes.flat();
  }

  private async readSession(session: Session): Promise<Pane[]> {
    const panes = readPanes(await this.read('block', 'ls', '-s', session.sessionId, '--json'));
    return Promise.all(panes.map((pane) => this.readPane(session, pane)));
  }

  private async readPane(session: Session, { isTerminal, ...pane }: ListedPane): Promise<Pane> {
    // Other kinds of pane have no programs, and Rex refuses to answer for them.
    const records = isTerminal
      ? readStatus(await this.readFromPane(session.sessionId, pane.paneId, 'program_status'))
      : [];
    const folder =
      records.length > 0
        ? readWorkingFolder(await this.readFromPane(session.sessionId, pane.paneId, 'process'))
        : {};
    return { ...session, ...pane, records, ...folder };
  }

  private readFromPane(sessionId: string, paneId: string, method: string): Promise<string> {
    return this.read('block', 'call', '-s', sessionId, '-b', paneId, method);
  }

  private read(...args: string[]): Promise<string> {
    return this.processes.run(this.program, [...args, NEVER_START_REX], READ_TIMEOUT_MS);
  }
}

/** One run of the event process, from `connect()` until it stops or fails. */
class RexConnection {
  private readonly handlers: RexHandlers;
  private readonly process: RunningProcess;
  private isOpen = true;
  /** Events that arrived before the snapshot; undefined once it has been delivered. */
  private held: RexEvent[] | undefined = [];
  private partialLine = '';

  constructor(
    handlers: RexHandlers,
    startEvents: (stream: StreamHandlers) => RunningProcess,
    readSnapshot: () => Promise<Pane[]>,
  ) {
    this.handlers = handlers;
    this.process = startEvents({
      onOutput: (chunk) => {
        this.receive(chunk);
      },
      onEnd: (reason) => {
        this.disconnect(`the Rex event stream stopped: ${reason}`);
      },
    });
    readSnapshot().then(
      (panes) => {
        this.deliverSnapshot(panes);
      },
      (error: unknown) => {
        this.disconnect(`reading from Rex failed: ${String(error)}`);
      },
    );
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

  private deliverSnapshot(panes: Pane[]): void {
    if (!this.isOpen) {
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
