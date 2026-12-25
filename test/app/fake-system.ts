import type { System } from '../../src/app/run.ts';
import { renderFace, type Face } from '../../src/render/faces.ts';
import { FakeDevice, fakeLibrary } from '../deck/fake-device.ts';
import { FakeRex } from '../rex/fake-rex.ts';

/** A computer with a deck and a Rex server, both fake. */
export class FakeSystem implements System {
  readonly lines: string[] = [];
  readonly searchPath = undefined;
  readonly home = '/nonexistent';
  /** The deck that is plugged in. */
  device = new FakeDevice();
  readonly deckLibrary = fakeLibrary(() => this.device);
  readonly processes = new FakeRex();
  readUsage = (): Promise<string> => Promise.reject(new Error('no claude here'));
  /** What the user or the system does to stop the command. */
  requestStop: () => void = () => undefined;
  raiseInternalError: (error: unknown) => void = () => undefined;

  readonly print = (line: string) => {
    this.lines.push(line);
  };

  onStopRequest(handler: () => void): void {
    this.requestStop = handler;
  }

  onInternalError(handler: (error: unknown) => void): void {
    this.raiseInternalError = handler;
  }

  /** The keys, of all 32, on which the deck shows this face. */
  showing(face: Face): number[] {
    const image = renderFace(face);
    const keys = Array.from({ length: 32 }, (_, key) => key);
    return keys.filter((key) => {
      const last = this.device.writes.findLast((write) => write.key === key);
      return last !== undefined && Buffer.compare(last.image, image) === 0;
    });
  }
}
