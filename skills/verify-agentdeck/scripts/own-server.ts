import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { plainEnvironment, rexProgram, runProgram } from './rex.ts';

/**
 * Always the same folder, so that Claude Code has to be told only once to trust the folders in
 * it, and so that two runs cannot get in each other's way.
 */
export const ROOT = join(realpathSync(tmpdir()), 'agentdeck-verify');
const SOCKET = join(ROOT, 'rex.sock');
const PID_FILE = join(ROOT, 'server.pid');
export const SERVER = `unix://${SOCKET}`;

/** A separate Rex server, with its own socket and state. The user's server is not involved. */
export class OwnServer {
  static async start(): Promise<OwnServer> {
    mkdirSync(ROOT);
    const server = new OwnServer();
    await server.start();
    return server;
  }

  async start(): Promise<void> {
    const log = openSync(join(ROOT, 'server.log'), 'a');
    const args = ['server', 'run', '--listen', SERVER, '--state-dir', join(ROOT, 'state')];
    const child = spawn(rexProgram(), args, {
      cwd: ROOT,
      env: plainEnvironment(),
      stdio: ['ignore', log, log],
      // It must outlast this process when it is started for the person at the desk.
      detached: true,
    });
    child.unref();
    writeFileSync(PID_FILE, String(child.pid));
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await sleep(100);
      if (await isAnswering()) {
        return;
      }
    }
    throw new Error(`the separate Rex server did not start; see ${ROOT}/server.log`);
  }

  /** Lets it save its sessions, so that `start()` brings them back. */
  async stop(): Promise<void> {
    await stopServer();
  }
}

function isAnswering(): Promise<boolean> {
  return runProgram(rexProgram(), ['--server', SERVER, '--autostart=false', 'ls']).then(
    () => true,
    () => false,
  );
}

async function stopServer(): Promise<void> {
  const pid = existsSync(PID_FILE) ? Number(readFileSync(PID_FILE, 'utf8')) : 0;
  if (pid <= 0 || !(await isOwnServer(pid))) {
    return;
  }
  process.kill(pid, 'SIGTERM');
  for (let attempt = 0; attempt < 50 && (await isOwnServer(pid)); attempt += 1) {
    await sleep(100);
  }
  if (await isOwnServer(pid)) {
    throw new Error(`the separate Rex server, process ${pid}, does not stop`);
  }
}

/** Process IDs are used again, so the command line must name this tool's own socket. */
async function isOwnServer(pid: number): Promise<boolean> {
  const command = await runProgram('/bin/ps', ['-o', 'command=', '-p', String(pid)]).catch(
    () => '',
  );
  return command.includes(`server run --listen ${SERVER}`);
}

/** Removes everything that a run leaves, also one that was cut short. */
export async function cleanUp(): Promise<void> {
  await stopServer();
  rmSync(ROOT, { recursive: true, force: true });
}
