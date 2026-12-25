import type { Keys } from '../../src/layout/controller.ts';
import { renderFace, type Control, type Face } from '../../src/render/faces.ts';

/** Stands in for an open deck. */
export class FakeKeys implements Keys {
  /** The keys drawn, in order. */
  drawn: number[] = [];
  readonly brightness: number[] = [];
  private readonly images = new Map<number, Uint8Array>();

  draw(key: number, image: Uint8Array): void {
    this.drawn.push(key);
    this.images.set(key, image);
  }

  setBrightness(percentage: number): void {
    this.brightness.push(percentage);
  }

  shows(key: number, face: Face): boolean {
    return Buffer.compare(this.images.get(key) ?? new Uint8Array(), renderFace(face)) === 0;
  }

  /** The keys, of all 32, that show this face. */
  showing(face: Face): number[] {
    return Array.from({ length: 32 }, (_, key) => key).filter((key) => this.shows(key, face));
  }

  /** The keys drawn since the last time this was asked. */
  takeDrawn(): number[] {
    const { drawn } = this;
    this.drawn = [];
    return drawn;
  }
}

export const DARK: Face = { type: 'dark' };

export function control(name: Control, isLit: boolean, detail?: string): Face {
  return { type: 'control', control: name, isLit, ...(detail !== undefined && { detail }) };
}
