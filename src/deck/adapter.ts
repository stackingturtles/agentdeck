import { listStreamDecks, openStreamDeck, type StreamDeck } from '@elgato-stream-deck/node';
import { messageOf } from '../errors.ts';

/** What a deck reports. After `onLost`, or after `close()`, nothing more is called. */
export interface DeckHandlers {
  onKeyDown(key: number): void;
  onLost(reason: string): void;
}

/** How the keys are arranged. Key 0 is top left; numbers run along each row. */
interface KeyGrid {
  keys: number;
  columns: number;
  rows: number;
  /** Width and height of a key's image, in pixels. */
  imageSize: number;
}

type OpenResult =
  | { result: 'opened'; deck: Deck; warning?: 'slow-encoder' }
  | { result: 'not-found' }
  | { result: 'in-use' }
  | { result: 'failed'; message: string };

/** The parts of the deck library that are used. Tests replace it with a fake. */
export interface DeckLibrary {
  list: () => Promise<{ path: string; model: string }[]>;
  open: (path: string) => Promise<DeckDevice>;
  /** Rejects if it is missing. The library then quietly uses one that is far slower. */
  loadFastEncoder: () => Promise<unknown>;
}

export type DeckDevice = Pick<
  StreamDeck,
  'modelInfo' | 'on' | 'fillKeyBuffer' | 'setBrightness' | 'clearPanel' | 'resetToLogo' | 'close'
>;

export const deckLibrary: DeckLibrary = {
  async list() {
    const devices = await listStreamDecks();
    return devices.map(({ path, modelInfo }) => ({ path, model: modelInfo.id }));
  },
  open: (path) => openStreamDeck(path),
  loadFastEncoder: () => import('@julusian/jpeg-turbo'),
};

/** Takes over the first Stream Deck XL. No other program can use it until it is closed. */
export async function openDeck(handlers: DeckHandlers, library = deckLibrary): Promise<OpenResult> {
  try {
    const xl = (await library.list()).find(({ model }) => model === 'xl');
    if (xl === undefined) {
      return { result: 'not-found' };
    }
    // Before opening, so that the deck is handed over before it can report anything.
    const isFast = await library.loadFastEncoder().then(
      () => true,
      () => false,
    );
    const deck = new Deck(await library.open(xl.path), handlers);
    return { result: 'opened', deck, ...(!isFast && { warning: 'slow-encoder' }) };
  } catch (error) {
    const message = messageOf(error);
    return /exclusive access|already open/i.test(message)
      ? { result: 'in-use' }
      : { result: 'failed', message };
  }
}

/** An open Stream Deck. The only code that talks to one. */
export class Deck {
  readonly model: string;
  readonly grid: KeyGrid;
  private readonly device: DeckDevice;
  private readonly handlers: DeckHandlers;
  private isOpen = true;
  /** The keys being written to, each with the image to write after that, if there is one. */
  private readonly next = new Map<number, Uint8Array | undefined>();
  private readonly writes = new Set<Promise<void>>();

  constructor(device: DeckDevice, handlers: DeckHandlers) {
    this.device = device;
    this.handlers = handlers;
    this.model = device.modelInfo.name;
    this.grid = readGrid(device);
    device.on('down', ({ index }) => {
      if (this.isOpen) {
        handlers.onKeyDown(index);
      }
    });
    // Without a listener the library drops errors, and an unplugged deck would go unnoticed.
    device.on('error', (error) => {
      this.lose(error);
    });
  }

  /** Shows an RGBA image on a key. If the deck cannot keep up, it gets only the newest one. */
  draw(key: number, image: Uint8Array): void {
    const { keys, imageSize } = this.grid;
    if (!Number.isInteger(key) || key < 0 || key >= keys) {
      throw new RangeError(`there is no key ${key}`);
    }
    if (image.length !== imageSize * imageSize * 4) {
      throw new RangeError(`a key image must be ${imageSize} x ${imageSize} pixels in RGBA`);
    }
    if (!this.isOpen) {
      return;
    }
    if (this.next.has(key)) {
      this.next.set(key, image);
    } else {
      this.write(this.writeKey(key, image));
    }
  }

  setBrightness(percentage: number): void {
    if (!Number.isInteger(percentage) || percentage < 0 || percentage > 100) {
      throw new RangeError(`brightness must be a whole number from 0 to 100, not ${percentage}`);
    }
    if (this.isOpen) {
      this.write(this.device.setBrightness(percentage));
    }
  }

  /** Hands the deck back, showing its logo. Never rejects: a lost deck cannot be cleared. */
  async close(): Promise<void> {
    this.isOpen = false;
    // A write that is still being prepared would otherwise land after the logo.
    await Promise.all(this.writes);
    try {
      await this.device.clearPanel();
      await this.device.resetToLogo();
    } catch {
      // Closing matters more, so that this or another program can open the deck again.
    }
    await this.device.close().catch(() => undefined);
  }

  private async writeKey(key: number, image: Uint8Array): Promise<void> {
    let current: Uint8Array | undefined = image;
    while (current !== undefined && this.isOpen) {
      this.next.set(key, undefined);
      await this.device.fillKeyBuffer(key, current, { format: 'rgba' });
      current = this.next.get(key);
    }
    this.next.delete(key);
  }

  private write(writing: Promise<void>): void {
    const settled = writing
      .catch((error: unknown) => {
        this.lose(error);
      })
      .finally(() => this.writes.delete(settled));
    this.writes.add(settled);
  }

  private lose(error: unknown): void {
    if (this.isOpen) {
      this.isOpen = false;
      this.handlers.onLost(messageOf(error));
    }
  }
}

function readGrid({ modelInfo }: DeckDevice): KeyGrid {
  const keys = modelInfo.controls.filter((control) => control.type === 'button');
  return {
    keys: keys.length,
    columns: Math.max(...keys.map(({ column }) => column)) + 1,
    rows: Math.max(...keys.map(({ row }) => row)) + 1,
    imageSize: Math.max(
      ...keys.map((key) => (key.feedbackType === 'lcd' ? key.pixelSize.width : 0)),
    ),
  };
}
