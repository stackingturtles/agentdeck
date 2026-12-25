import {
  ProgramFailure,
  type ProcessRunner,
  type RunningProcess,
  type StreamHandlers,
} from '../../src/rex/processes.ts';
import recorded from './fixtures/snapshot.json' with { type: 'json' };

/** The event process, as started by the adapter. The test decides what it prints and when. */
interface FakeEventProcess extends StreamHandlers {
  command: string;
  stopped: boolean;
}

/** Whether this changes something, in contrast to the calls that only read. */
function isAction(program: string, args: string[]): boolean {
  return (
    program === '/usr/bin/open' ||
    args.includes('do') ||
    ['focus', 'send', 'send-key'].includes(args[0] ?? '')
  );
}

/** Stands in for the `rex` program. Read calls replay `fixtures/snapshot.json`. */
export class FakeRex implements ProcessRunner {
  /** Every process started, in order, without the program name. */
  readonly commands: string[] = [];
  /** The program of each of those. */
  readonly programs: string[] = [];
  readonly timeouts: number[] = [];
  readonly eventProcesses: FakeEventProcess[] = [];
  /** Processes that have ended. All others are taken to be running. */
  readonly ended = new Set<number>();
  /** Every process that was asked about. */
  readonly askedAbout: number[] = [];
  /** Replies that differ from the recording. */
  readonly replies = new Map<string, () => Promise<string>>();

  run(program: string, args: string[], timeoutMs: number): Promise<string> {
    const command = args.join(' ');
    this.programs.push(program);
    this.commands.push(command);
    this.timeouts.push(timeoutMs);
    const reply = this.replies.get(command);
    if (reply !== undefined) {
      return reply();
    }
    if (isAction(program, args)) {
      return Promise.resolve('');
    }
    const call = command.replace(' --autostart=false', '');
    return call in recorded
      ? Promise.resolve(JSON.stringify(recorded[call as keyof typeof recorded]))
      : Promise.reject(new Error(`not recorded: ${command}`));
  }

  isRunning(pid: number): boolean {
    this.askedAbout.push(pid);
    return !this.ended.has(pid);
  }

  start(program: string, args: string[], handlers: StreamHandlers): RunningProcess {
    const command = args.join(' ');
    this.programs.push(program);
    this.commands.push(command);
    const started = { ...handlers, command, stopped: false };
    this.eventProcesses.push(started);
    return {
      stop() {
        started.stopped = true;
      },
    };
  }

  /** Makes a command fail in the way `rex` does, with this exit code. */
  fail(command: string, exitCode: number): void {
    this.replies.set(command, () => Promise.reject(new ProgramFailure('failed', exitCode)));
  }

  /** The commands that changed something. */
  get actions(): string[] {
    return this.commands.filter((command, index) =>
      isAction(this.programs[index] ?? '', command.split(' ')),
    );
  }

  get events(): FakeEventProcess {
    const [started] = this.eventProcesses;
    if (started === undefined) {
      throw new Error('no event process was started');
    }
    return started;
  }
}
