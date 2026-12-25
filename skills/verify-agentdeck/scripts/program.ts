import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import type { DeckDevice, DeckLibrary } from '../../../src/deck/adapter.ts';
import type { Control, Face } from '../../../src/render/faces.ts';
import type { ProcessRunner } from '../../../src/rex/processes.ts';
import { SERVER } from './own-server.ts';
import { plainEnvironment, rexProgram } from './rex.ts';
import { PROJECT, waitUntil } from './report.ts';

// The build is what is verified, so the code comes from there, and only the types from src/.
const built = (file: string): Promise<unknown> => import(join(PROJECT, 'dist', file));
const { run } = (await built('app/run.js')) as typeof import('../../../src/app/run.ts');
const { deckLibrary, openDeck } = (await built(
  'deck/adapter.js',
)) as typeof import('../../../src/deck/adapter.ts');
const { renderFace } = (await built(
  'render/faces.js',
)) as typeof import('../../../src/render/faces.ts');
const { systemProcesses } = (await built(
  'rex/processes.js',
)) as typeof import('../../../src/rex/processes.ts');

type AgentFace = Extract<Face, { type: 'agent' }>;

export const CONTROL_KEYS = { APPROVE: 24, DENY: 25, STOP: 27, NEXT: 29, BRIGHT: 31 } as const;

/** Whatever holds the deck, or may be about to. */
const running = new Set<{ stop(): Promise<unknown> }>();

/** Ends everything that was started here and still runs, so that the deck shows its logo. */
export async function stopAll(): Promise<void> {
  await Promise.all([...running].map((program) => program.stop()));
}

const KEYS = Array.from({ length: 32 }, (_, key) => key);

/**
 * The built program on the real deck and the separate Rex server, inside this process, so that
 * key presses can be simulated where the deck library would report them.
 */
export class Program {
  readonly lines: string[] = [];
  /** The commands with which it changed something in Rex, or tried to. */
  readonly actions: string[] = [];
  /** Every brightness the deck was set to. */
  readonly brightness: number[] = [];
  private readonly images = new Map<number, Buffer>();
  private device: DeckDevice | undefined;
  private requestStop: () => void = () => undefined;
  private readonly exit: Promise<number>;

  private constructor() {
    // What the program starts gets its environment from this process.
    process.env = { ...plainEnvironment(), REX_SERVER: SERVER };
    running.add(this);
    this.exit = run([], {
      print: (line) => {
        this.lines.push(line);
      },
      searchPath: process.env['PATH'],
      home: homedir(),
      deckLibrary: this.watchedDeck(),
      processes: this.watchedProcesses(),
      // The figures of the real account have no place in the evidence.
      readUsage: () => Promise.reject(new Error('not used here')),
      onStopRequest: (handler) => {
        this.requestStop = handler;
      },
      onInternalError: (handler) => {
        process.on('uncaughtException', handler);
      },
    });
  }

  /** Starts it, and waits until it has drawn every key. */
  static async start(): Promise<Program> {
    const program = new Program();
    if (!(await waitUntil(() => program.images.size === KEYS.length, 10_000))) {
      throw new Error(`the program did not start: ${program.lines.join(' | ')}`);
    }
    return program;
  }

  async stop(): Promise<number> {
    running.delete(this);
    this.requestStop();
    return this.exit;
  }

  press(key: number): void {
    this.emit('down', { type: 'button', index: key });
  }

  /** Reports what the deck library reports when the deck is unplugged. */
  loseDeck(): void {
    this.emit('error', new Error('simulated loss'));
  }

  shows(key: number, face: Face): boolean {
    return this.images.get(key)?.equals(Buffer.from(renderFace(face))) ?? false;
  }

  showsControl(control: Control, isLit: boolean): boolean {
    return this.shows(CONTROL_KEYS[control], { type: 'control', control, isLit });
  }

  /** The key that shows this agent, or -1. */
  keyOf(project: string, state: AgentFace['state'], more: Partial<AgentFace> = {}): number {
    const face: Face = {
      type: 'agent',
      project,
      state,
      subagents: 0,
      isCodex: false,
      isSelected: false,
      ...more,
    };
    return KEYS.findIndex((key) => this.shows(key, face));
  }

  /** How many of the 24 agent keys are not dark. */
  agentKeys(): number {
    return KEYS.slice(0, 24).filter((key) => !this.shows(key, { type: 'dark' })).length;
  }

  /** Forgets the faces drawn so far, so that it can be seen that all keys are drawn again. */
  forgetFaces(): void {
    this.images.clear();
  }

  hasDrawnAllKeys(): boolean {
    return this.images.size === KEYS.length;
  }

  /** Saves a picture of all keys as they were last drawn. */
  savePicture(file: string): void {
    const canvas = createCanvas(8 * 104, 4 * 104);
    const context = canvas.getContext('2d');
    context.fillStyle = '#777777';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const [key, image] of this.images) {
      const picture = new ImageData(new Uint8ClampedArray(image), 96, 96);
      context.putImageData(picture, (key % 8) * 104 + 4, Math.floor(key / 8) * 104 + 4);
    }
    writeFileSync(file, canvas.toBuffer('image/png'));
  }

  private emit(event: string, detail: unknown): void {
    if (this.device === undefined) {
      throw new Error('the deck is not open');
    }
    (this.device as unknown as { emit(event: string, detail: unknown): void }).emit(event, detail);
  }

  private watchedDeck(): DeckLibrary {
    return {
      ...deckLibrary,
      open: async (path) => {
        const device = await deckLibrary.open(path);
        this.device = device;
        return {
          modelInfo: device.modelInfo,
          on: device.on.bind(device),
          fillKeyBuffer: (key, image, options) => {
            this.images.set(key, Buffer.from(image));
            return device.fillKeyBuffer(key, image, options);
          },
          setBrightness: (percentage) => {
            this.brightness.push(percentage);
            return device.setBrightness(percentage);
          },
          clearPanel: () => device.clearPanel(),
          resetToLogo: () => device.resetToLogo(),
          close: () => device.close(),
        };
      },
    };
  }

  private watchedProcesses(): ProcessRunner {
    return {
      ...systemProcesses,
      run: (program, args, timeoutMs) => {
        // Nothing may happen on the user's screen. No Rex app is connected to the separate
        // server, so a jump ends before this.
        if (program !== rexProgram()) {
          this.actions.push(`refused: ${program} ${args.join(' ')}`);
          return Promise.reject(new Error('refused by the verification harness'));
        }
        if (['send', 'send-key', 'focus'].includes(args[0] ?? '') || args.includes('do')) {
          this.actions.push(args.join(' '));
        }
        return systemProcesses.run(program, args, timeoutMs);
      },
    };
  }
}

/** The command as a user starts it from the project folder, as a process of its own. */
export class Command {
  readonly lines: string[] = [];
  readonly exit: Promise<number | null>;
  private readonly interrupt: () => void;

  constructor(...options: string[]) {
    const child = spawn(process.execPath, ['dist/main.js', ...options], {
      cwd: PROJECT,
      // Without rex on the search path, as in a terminal outside Rex.
      env: { ...plainEnvironment(), PATH: '/usr/bin:/bin', REX_SERVER: SERVER },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const output of [child.stdout, child.stderr]) {
      output.setEncoding('utf8').on('data', (text: string) => {
        this.lines.push(...text.split('\n').filter((line) => line !== ''));
      });
    }
    this.exit = new Promise((resolve) => {
      child.once('close', resolve);
    });
    running.add(this);
    void this.exit.then(() => running.delete(this));
    this.interrupt = () => {
      child.kill('SIGINT');
    };
  }

  has(text: string): boolean {
    return this.lines.some((line) => line.includes(text));
  }

  /** Presses Ctrl-C, twice as an impatient user would. Gives the exit code. */
  async stop(): Promise<number | null> {
    this.interrupt();
    this.interrupt();
    return this.exit;
  }
}

/** Opens and closes the deck as another program would. It shows its logo afterwards. */
export async function canOpenDeck(): Promise<string> {
  const opened = await openDeck({ onKeyDown: () => undefined, onLost: () => undefined });
  if (opened.result === 'opened') {
    await opened.deck.close();
  }
  return opened.result === 'failed' ? opened.message : opened.result;
}

/** Shows faces on the deck until Ctrl-C, or until the deck is unplugged. */
export async function showOnDeck(
  faces: [number, Face][],
  onKeyDown: (key: number) => void,
): Promise<void> {
  let end: () => void = () => undefined;
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  const opened = await openDeck({ onKeyDown, onLost: end });
  if (opened.result !== 'opened') {
    throw new Error(`the deck cannot be opened: ${opened.result}`);
  }
  opened.deck.setBrightness(70);
  for (const [key, face] of faces) {
    opened.deck.draw(key, renderFace(face));
  }
  process.once('SIGINT', end);
  await ended;
  await opened.deck.close();
}
