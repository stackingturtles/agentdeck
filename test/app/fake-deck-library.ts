/**
 * Loaded into a process with `--import`, this stands in for the deck library there, so that the
 * real program can be run without touching a deck. It prints what was asked of the deck.
 */
import { registerHooks } from 'node:module';
import { FakeDevice } from '../deck/fake-device.ts';

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === '@elgato-stream-deck/node' && context.parentURL?.endsWith('/src/deck/adapter.ts')
      ? { url: import.meta.url, shortCircuit: true }
      : next(specifier, context),
});

const device = new FakeDevice();

export function listStreamDecks() {
  return Promise.resolve([{ path: 'fake', modelInfo: device.modelInfo }]);
}

export function openStreamDeck() {
  process.on('exit', () => {
    console.log(`Asked of the deck: ${device.calls.slice(-3).join(', ')}`);
  });
  if (process.env['AGENTDECK_TEST_ERROR'] !== undefined) {
    setTimeout(() => {
      throw new Error('a mistake in the program');
    }, 100);
  }
  return Promise.resolve(device);
}
