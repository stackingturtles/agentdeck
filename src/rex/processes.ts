import { execFile, spawn } from 'node:child_process';

/** Every way the Rex adapter starts a process. Tests replace it with a fake Rex. */
export interface ProcessRunner {
  /** Runs to completion and gives the standard output. Rejects on failure or after `timeoutMs`. */
  run(program: string, args: string[], timeoutMs: number): Promise<string>;
  /** Starts a process that keeps running. `onEnd` is called once, however it ends. */
  start(program: string, args: string[], handlers: StreamHandlers): RunningProcess;
}

export interface StreamHandlers {
  onOutput(chunk: string): void;
  onEnd(reason: string): void;
}

export interface RunningProcess {
  stop(): void;
}

const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

export const systemProcesses: ProcessRunner = {
  run(program, args, timeoutMs) {
    const options = {
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: MAX_OUTPUT_BYTES,
    } as const;
    return new Promise((resolve, reject) => {
      execFile(program, args, options, (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout);
        } else if (error.killed === true) {
          reject(new Error(`no answer within ${timeoutMs} ms`));
        } else {
          reject(new Error(stderr.trim() || error.message));
        }
      });
    });
  },

  start(program, args, handlers) {
    const child = spawn(program, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      handlers.onOutput(chunk);
    });
    let failure: string | undefined;
    child.once('error', (error) => {
      failure = error.message;
    });
    // Also emitted, after "error", for a process that could not be started.
    child.once('close', (code, signal) => {
      handlers.onEnd(failure ?? `it ended with ${signal ?? `exit code ${String(code)}`}`);
    });
    return {
      stop() {
        child.kill();
      },
    };
  },
};
