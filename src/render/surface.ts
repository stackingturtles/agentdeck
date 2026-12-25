import { createCanvas } from '@napi-rs/canvas';

/** Width and height of a key image, in pixels. */
export const SIZE = 96;

interface TextStyle {
  font: string;
  color: string;
  align: 'left' | 'center' | 'right';
}

/** What faces are drawn on. Tests wrap it to record the text. */
export interface Surface {
  fill(color: string, x: number, y: number, width: number, height: number): void;
  /** `x` is the left edge, middle or right edge, going by the alignment; `y` is the middle. */
  text(text: string, x: number, y: number, style: TextStyle): void;
  measure(text: string, font: string): number;
  /** The finished image, in RGBA. */
  pixels(): Uint8Array;
}

export function createSurface(): Surface {
  const context = createCanvas(SIZE, SIZE).getContext('2d');
  context.textBaseline = 'middle';
  return {
    fill(color, x, y, width, height) {
      context.fillStyle = color;
      context.fillRect(x, y, width, height);
    },
    text(text, x, y, { font, color, align }) {
      context.font = font;
      context.fillStyle = color;
      context.textAlign = align;
      context.fillText(text, x, y);
    },
    measure(text, font) {
      context.font = font;
      return context.measureText(text).width;
    },
    pixels: () => new Uint8Array(context.getImageData(0, 0, SIZE, SIZE).data.buffer),
  };
}
