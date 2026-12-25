import { createCanvas } from '@napi-rs/canvas';

/** Width and height of a key image, in pixels. */
export const SIZE = 96;

interface TextStyle {
  font: string;
  color: string;
  align: 'left' | 'center' | 'right';
  /** How far the text shines onto what is around it, in pixels. */
  glow?: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

/** The colours at the top and bottom of a box. */
export type Shade = readonly [top: string, bottom: string];

/** What faces are drawn on. Tests wrap it to record the text. */
export interface Surface {
  fill(color: string, x: number, y: number, width: number, height: number): void;
  /** Draws a box with round corners. `glow` is as for text. */
  box(box: Box, shade: Shade, glow?: number): void;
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
    box({ x, y, width, height, radius }, [top, bottom], glow = 0) {
      const gradient = context.createLinearGradient(0, y, 0, y + height);
      gradient.addColorStop(0, top);
      gradient.addColorStop(1, bottom);
      context.fillStyle = gradient;
      context.shadowColor = bottom;
      context.shadowBlur = glow;
      context.beginPath();
      context.roundRect(x, y, width, height, radius);
      context.fill();
      context.shadowBlur = 0;
    },
    text(text, x, y, { font, color, align, glow = 0 }) {
      context.font = font;
      context.fillStyle = color;
      context.textAlign = align;
      context.shadowColor = color;
      context.shadowBlur = glow;
      context.fillText(text, x, y);
      context.shadowBlur = 0;
    },
    measure(text, font) {
      context.font = font;
      return context.measureText(text).width;
    },
    pixels: () => new Uint8Array(context.getImageData(0, 0, SIZE, SIZE).data.buffer),
  };
}
