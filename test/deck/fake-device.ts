import { EventEmitter } from 'node:events';
import { DEVICE_MODEL_INFO } from '@elgato-stream-deck/node';
import type { DeckDevice, DeckLibrary } from '../../src/deck/adapter.ts';

interface Write {
  key: number;
  image: Uint8Array;
  finish(): void;
  fail(error: Error): void;
}

/** Stands in for an open Stream Deck XL. `calls` lists what it was asked to do, in order. */
export class FakeDevice extends EventEmitter {
  readonly modelInfo = DEVICE_MODEL_INFO.xl;
  readonly calls: string[] = [];
  readonly writes: Write[] = [];
  /** When set, image writes stay unfinished until the test finishes them. */
  isSlow = false;
  /** The calls that fail. */
  readonly failing = new Set<string>();

  fillKeyBuffer(key: number, image: Uint8Array, options: { format: string }): Promise<void> {
    this.calls.push(`draw ${key} ${options.format}`);
    const { promise, resolve, reject } = Promise.withResolvers<undefined>();
    this.writes.push({
      key,
      image,
      finish: () => {
        resolve(undefined);
      },
      fail: reject,
    });
    if (!this.isSlow) {
      resolve(undefined);
    }
    return promise;
  }

  setBrightness(percentage: number): Promise<void> {
    return this.call('brightness', `brightness ${percentage}`);
  }

  clearPanel(): Promise<void> {
    return this.call('clear');
  }

  resetToLogo(): Promise<void> {
    return this.call('logo');
  }

  close(): Promise<void> {
    return this.call('close');
  }

  asDevice(): DeckDevice {
    return this as unknown as DeckDevice;
  }

  private call(name: string, description = name): Promise<void> {
    this.calls.push(description);
    return this.failing.has(name) ? Promise.reject(new Error(`${name} failed`)) : Promise.resolve();
  }
}

/** A library that finds one Stream Deck XL, after a deck of another model. */
export function fakeLibrary(plugged: () => FakeDevice): DeckLibrary & { opened: string[] } {
  const opened: string[] = [];
  return {
    opened,
    list: () =>
      Promise.resolve([
        { path: 'usb-1', model: 'mini' },
        { path: 'usb-2', model: 'xl' },
      ]),
    open(path) {
      opened.push(path);
      return Promise.resolve(plugged().asDevice());
    },
    loadFastEncoder: () => Promise.resolve(),
  };
}
