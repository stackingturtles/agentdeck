import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openDeck, type Deck } from '../../src/deck/adapter.ts';
import { FakeDevice, fakeLibrary } from './fake-device.ts';

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** An image that can be told from others by its first byte. */
function image(mark = 0): Uint8Array {
  const pixels = new Uint8Array(96 * 96 * 4);
  pixels[0] = mark;
  return pixels;
}

let device: FakeDevice;
let library: ReturnType<typeof fakeLibrary>;
let pressed: number[];
let lost: string[];

beforeEach(() => {
  device = new FakeDevice();
  library = fakeLibrary(() => device);
  pressed = [];
  lost = [];
});

const handlers = {
  onKeyDown: (key: number) => pressed.push(key),
  onLost: (reason: string) => lost.push(reason),
};

async function open(): Promise<Deck> {
  const opened = await openDeck(handlers, library);
  if (opened.result !== 'opened') {
    throw new Error(`the deck did not open: ${opened.result}`);
  }
  return opened.deck;
}

describe('opening', () => {
  test('takes the Stream Deck XL among other models and tells how its keys are arranged', async () => {
    const opened = await openDeck(handlers, library);

    expect(library.opened).toEqual(['usb-2']);
    expect(opened).toMatchObject({
      result: 'opened',
      deck: {
        model: 'Stream Deck XL',
        grid: { keys: 32, columns: 8, rows: 4, imageSize: 96 },
      },
    });
    expect(opened).not.toHaveProperty('warning');
  });

  test('says so when there is no Stream Deck XL', async () => {
    library.list = () => Promise.resolve([{ path: 'usb-1', model: 'mini' }]);

    expect(await openDeck(handlers, library)).toEqual({ result: 'not-found' });
    expect(library.opened).toEqual([]);
  });

  test.each([
    'cannot open device with path DevSrvsID:1: exclusive access and device already open',
    'Exclusive access is required',
    'The device is already open',
  ])('says so when another program has the deck: %s', async (message) => {
    library.open = () => Promise.reject(new Error(message));

    expect(await openDeck(handlers, library)).toEqual({ result: 'in-use' });
  });

  test('passes on the message of any other failure', async () => {
    library.open = () => Promise.reject(new Error('unexpected type'));
    expect(await openDeck(handlers, library)).toEqual({
      result: 'failed',
      message: 'unexpected type',
    });
    // The library's native part may reject with something that is not an Error.
    library.list = vi.fn().mockRejectedValue('no HID');

    expect(await openDeck(handlers, library)).toEqual({ result: 'failed', message: 'no HID' });
  });

  test('succeeds with a warning when the fast image encoder is missing', async () => {
    library.loadFastEncoder = () => Promise.reject(new Error('Cannot find package'));

    expect(await openDeck(handlers, library)).toMatchObject({
      result: 'opened',
      warning: 'slow-encoder',
    });
  });
});

describe('drawing', () => {
  test.each([0, 13, 31])('writes the image to key %i once', async (key) => {
    const deck = await open();
    const face = image(7);
    deck.draw(key, face);
    await settle();

    expect(device.calls).toEqual([`draw ${key} rgba`]);
    expect(device.writes).toMatchObject([{ key, image: face }]);
  });

  test.each([
    ['key -1', -1, image()],
    ['key 32', 32, image()],
    ['key 1.5', 1.5, image()],
    ['a small image', 0, new Uint8Array(72 * 72 * 4)],
    ['an image without transparency', 0, new Uint8Array(96 * 96 * 3)],
  ])('refuses %s and writes nothing', async (_case, key, pixels) => {
    const deck = await open();

    expect(() => {
      deck.draw(key, pixels);
    }).toThrow(RangeError);
    expect(device.calls).toEqual([]);
  });

  test('leaves out images that were replaced while the key was being written to', async () => {
    const deck = await open();
    device.isSlow = true;
    for (const mark of [1, 2, 3, 4]) {
      deck.draw(5, image(mark));
    }
    deck.draw(6, image(9));
    await settle();
    expect(device.writes.map(({ key }) => key)).toEqual([5, 6]);
    device.writes[0]?.finish();
    await settle();
    expect(device.writes.map(({ key, image: [mark] }) => [key, mark])).toEqual([
      [5, 1],
      [6, 9],
      [5, 4],
    ]);
    device.writes[2]?.finish();
    await settle();
    deck.draw(5, image(8));

    expect(device.writes.map(({ image: [mark] }) => mark)).toEqual([1, 9, 4, 8]);
  });
});

describe('brightness', () => {
  test.each([0, 15, 100])('passes on %i', async (percentage) => {
    (await open()).setBrightness(percentage);

    expect(device.calls).toEqual([`brightness ${percentage}`]);
  });

  test.each([-1, 101, 50.5, Number.NaN])('refuses %d and sends nothing', async (percentage) => {
    const deck = await open();

    expect(() => {
      deck.setBrightness(percentage);
    }).toThrow(RangeError);
    expect(device.calls).toEqual([]);
  });
});

describe('key presses', () => {
  test('reports a key once when it goes down, and not when it comes up', async () => {
    await open();
    for (const index of [0, 31]) {
      device.emit('down', { type: 'button', index });
      device.emit('up', { type: 'button', index });
    }

    expect(pressed).toEqual([0, 31]);
  });
});

describe('losing the deck', () => {
  test('is reported once after errors, and then nothing is written or reported', async () => {
    const deck = await open();
    device.emit('error', new Error('could not read from HID device'));
    device.emit('error', 'again');
    device.emit('down', { type: 'button', index: 3 });
    deck.draw(0, image());
    deck.setBrightness(50);
    await settle();

    expect(lost).toEqual(['could not read from HID device']);
    expect(pressed).toEqual([]);
    expect(device.calls).toEqual([]);
  });

  test('is reported once after failed writes, and waiting images are not written', async () => {
    const deck = await open();
    device.isSlow = true;
    deck.draw(0, image(1));
    deck.draw(0, image(2));
    deck.draw(1, image(3));
    device.writes[0]?.fail(new Error('Cannot write to hid device'));
    device.writes[1]?.fail(new Error('Cannot write to hid device'));
    await settle();

    expect(lost).toEqual(['Cannot write to hid device']);
    expect(device.writes).toHaveLength(2);
  });

  test('is reported after a failed change of brightness', async () => {
    device.failing.add('brightness');
    (await open()).setBrightness(50);
    await settle();

    expect(lost).toEqual(['brightness failed']);
  });
});

describe('closing', () => {
  test('clears the keys, restores the logo and closes, in that order', async () => {
    await (await open()).close();

    expect(device.calls).toEqual(['clear', 'logo', 'close']);
  });

  test('first lets a write that is under way finish, and drops the one waiting', async () => {
    const deck = await open();
    device.isSlow = true;
    deck.draw(0, image(1));
    deck.draw(0, image(2));
    const closed = deck.close();
    await settle();
    expect(device.calls).toEqual(['draw 0 rgba']);
    device.writes[0]?.finish();
    await closed;
    deck.draw(0, image(3));
    deck.setBrightness(50);
    device.emit('error', new Error('closed'));

    expect(device.calls).toEqual(['draw 0 rgba', 'clear', 'logo', 'close']);
    expect(lost).toEqual([]);
  });

  test.each([
    ['clear', ['clear', 'close']],
    ['logo', ['clear', 'logo', 'close']],
    ['close', ['clear', 'logo', 'close']],
  ])('still closes when this fails: %s', async (step, calls) => {
    device.failing.add(step);
    await (await open()).close();

    expect(device.calls).toEqual(calls);
  });
});
