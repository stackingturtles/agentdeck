import { describe, expect, test } from 'vitest';
import { ProgramFailure, systemProcesses, type RunningProcess } from '../../src/rex/processes.ts';

// Real processes, but never Rex: Node running a line of script.
const script = (code: string) => ['-e', code];

describe('run', () => {
  test('gives the standard output of a program that succeeds', async () => {
    const output = await systemProcesses.run(process.execPath, script('console.log("hi")'), 5000);

    expect(output).toBe('hi\n');
  });

  test('fails with the exit code and what the program printed as its error', async () => {
    const args = script('console.error("no server"); process.exitCode = 4');

    await expect(systemProcesses.run(process.execPath, args, 5000)).rejects.toThrow(
      new ProgramFailure('no server', 4),
    );
  });

  test('fails when the program does not exist', async () => {
    await expect(systemProcesses.run('/nonexistent/rex', [], 5000)).rejects.toThrow('ENOENT');
  });

  test('kills a program that takes too long, even if it ignores requests to stop', async () => {
    const args = script('process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)');

    await expect(systemProcesses.run(process.execPath, args, 200)).rejects.toThrow(
      'no answer within 200 ms',
    );
  });
});

describe('isRunning', () => {
  test('tells a process that is there from one that has ended', async () => {
    const pids: string[] = [];
    await new Promise<void>((resolve) => {
      const args = script('console.log(process.pid)');
      systemProcesses.start(process.execPath, args, {
        onOutput: (chunk) => pids.push(chunk),
        onEnd: () => {
          resolve();
        },
      });
    });

    expect(systemProcesses.isRunning(process.pid)).toBe(true);
    expect(systemProcesses.isRunning(Number(pids[0]))).toBe(false);
  });

  test('knows that a process of another user is there', () => {
    // Process 1 belongs to the system, and may not be signalled.
    expect(systemProcesses.isRunning(1)).toBe(true);
  });
});

describe('start', () => {
  /** Collects the output and the reasons given for the end, until it has ended for good. */
  async function follow(
    program: string,
    args: string[],
    onOutput: (started: RunningProcess) => void = () => undefined,
  ) {
    let output = '';
    const ends: string[] = [];
    const started = systemProcesses.start(program, args, {
      onOutput(chunk) {
        output += chunk;
        onOutput(started);
      },
      onEnd: (reason) => ends.push(reason),
    });
    await expect.poll(() => ends, { timeout: 5000 }).not.toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { output, ends };
  }

  test('passes on the output, with characters split between chunks kept whole', async () => {
    const code = `const b = Buffer.from('é\\n');
      process.stdout.write(b.subarray(0, 1));
      setTimeout(() => process.stdout.write(b.subarray(1)), 50);`;

    expect(await follow(process.execPath, script(code))).toEqual({
      output: 'é\n',
      ends: ['it ended with exit code 0'],
    });
  });

  test('reports the exit code of a program that fails', async () => {
    const { ends } = await follow(process.execPath, script('process.exitCode = 3'));

    expect(ends).toEqual(['it ended with exit code 3']);
  });

  test('reports once that a program could not be started', async () => {
    const { ends } = await follow('/nonexistent/rex', []);

    expect(ends).toEqual(['spawn /nonexistent/rex ENOENT']);
  });

  test('ends the program when stopped', async () => {
    const code = 'console.log("ready"); setInterval(() => {}, 1000)';
    const { ends } = await follow(process.execPath, script(code), (started) => {
      started.stop();
    });

    expect(ends).toEqual(['it ended with SIGTERM']);
  });
});
