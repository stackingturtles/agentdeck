import type { AgentState, BlockedOn } from '../agents/model.ts';
import { createSurface, SIZE, type Surface } from './surface.ts';

export type Control = 'APPROVE' | 'DENY' | 'STOP' | 'NEXT' | 'BRIGHT';

/** Everything a key can show. */
export type Face =
  | {
      type: 'agent';
      state: AgentState;
      blockedOn?: BlockedOn;
      project: string;
      subagents: number;
      isCodex: boolean;
      isSelected: boolean;
    }
  /** `detail` is a second line, such as the brightness level. */
  | { type: 'control'; control: Control; isLit: boolean; detail?: string }
  | { type: 'dark' }
  /** Agents that did not fit. */
  | { type: 'overflow'; count: number }
  | { type: 'notice'; lines: string[] }
  /** Shown briefly after a press. The label is that of the key, and shown for "ok". */
  | { type: 'feedback'; outcome: 'ok' | 'failed' | 'not-available'; label: string };

const WHITE = '#FFFFFF';
const BLACK = '#000000';
const RED = '#C8281E';
const LIT = '#4A4A4A';
const DIM = '#141414';
const DIM_TEXT = '#5A5A5A';

const STATE_COLORS: Record<AgentState, string> = {
  blocked: '#E8A200',
  error: RED,
  done: '#1E9646',
  working: '#1E50D2',
  idle: '#3A3A3A',
};

// Condensed, so that names are cut short less often. It comes with macOS.
const FAMILY = '"Avenir Next Condensed", "Helvetica Neue", sans-serif';
const NAME_FONT = `600 15px ${FAMILY}`;
const WORD_FONT = `700 16px ${FAMILY}`;
const COUNT_FONT = `700 18px ${FAMILY}`;
const LARGE_FONT = `700 26px ${FAMILY}`;

const MIDDLE = SIZE / 2;
const BORDER = 6;
/** Keeps text off the border where there is room for that. */
const MARGIN = 9;
const NAME_WIDTH = SIZE - 2 * BORDER;
const NAME_WIDTH_BESIDE_COUNT = 60;

type AgentFace = Extract<Face, { type: 'agent' }>;

/** The image for a key, 96 x 96 pixels in RGBA. */
export function renderFace(face: Face, surface = createSurface()): Uint8Array {
  switch (face.type) {
    case 'agent':
      drawAgent(surface, face);
      break;
    case 'control':
      drawControl(surface, face);
      break;
    case 'dark':
      fill(surface, BLACK);
      break;
    case 'overflow':
      fill(surface, BLACK);
      center(surface, `+${face.count}`, 38, LARGE_FONT, WHITE);
      center(surface, 'more', 64, WORD_FONT, WHITE);
      break;
    case 'notice':
      drawNotice(surface, face.lines);
      break;
    case 'feedback':
      drawFeedback(surface, face);
      break;
  }
  return surface.pixels();
}

function drawAgent(surface: Surface, face: AgentFace): void {
  const color = face.state === 'blocked' ? BLACK : WHITE;
  if (face.isSelected) {
    fill(surface, WHITE);
    const inside = SIZE - 2 * BORDER;
    surface.fill(STATE_COLORS[face.state], BORDER, BORDER, inside, inside);
  } else {
    fill(surface, STATE_COLORS[face.state]);
  }
  drawProject(surface, face.project, face.subagents > 0, color);
  if (face.subagents > 0) {
    const style = { font: COUNT_FONT, color, align: 'right' } as const;
    surface.text(String(face.subagents), SIZE - MARGIN, 19, style);
  }
  center(surface, stateWord(face), 52, WORD_FONT, color);
  if (face.isCodex) {
    center(surface, 'codex', 76, NAME_FONT, color);
  }
}

function drawProject(surface: Surface, project: string, isBesideCount: boolean, color: string) {
  const name = shorten(surface, project, isBesideCount ? NAME_WIDTH_BESIDE_COUNT : NAME_WIDTH);
  const x = Math.min(MARGIN, SIZE - BORDER - surface.measure(name, NAME_FONT));
  surface.text(name, x, 19, { font: NAME_FONT, color, align: 'left' });
}

function shorten(surface: Surface, text: string, width: number): string {
  const fits = (candidate: string) => surface.measure(candidate, NAME_FONT) <= width;
  if (fits(text)) {
    return text;
  }
  // Whole characters, so that none is cut in half.
  const kept = Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
  while (kept.length > 0 && !fits(`${kept.join('')}…`)) {
    kept.pop();
  }
  return `${kept.join('')}…`;
}

function stateWord({ state, blockedOn }: AgentFace): string {
  return (blockedOn ?? state).toUpperCase();
}

function drawControl(surface: Surface, face: Extract<Face, { type: 'control' }>): void {
  const color = face.isLit ? WHITE : DIM_TEXT;
  fill(surface, face.isLit ? LIT : DIM);
  if (face.detail === undefined) {
    center(surface, face.control, MIDDLE, WORD_FONT, color);
  } else {
    center(surface, face.control, 36, WORD_FONT, color);
    center(surface, face.detail, 62, COUNT_FONT, color);
  }
}

function drawNotice(surface: Surface, lines: string[]): void {
  fill(surface, RED);
  const lineHeight = 22;
  const top = MIDDLE - ((lines.length - 1) * lineHeight) / 2;
  for (const [index, line] of lines.entries()) {
    center(surface, line, top + index * lineHeight, WORD_FONT, WHITE);
  }
}

function drawFeedback(surface: Surface, face: Extract<Face, { type: 'feedback' }>): void {
  switch (face.outcome) {
    case 'ok':
      fill(surface, WHITE);
      center(surface, face.label, MIDDLE, WORD_FONT, BLACK);
      break;
    case 'failed':
      fill(surface, RED);
      center(surface, 'FAILED', MIDDLE, WORD_FONT, WHITE);
      break;
    case 'not-available':
      fill(surface, DIM);
      center(surface, 'N/A', MIDDLE, WORD_FONT, WHITE);
      break;
  }
}

function fill(surface: Surface, color: string): void {
  surface.fill(color, 0, 0, SIZE, SIZE);
}

function center(surface: Surface, text: string, y: number, font: string, color: string): void {
  surface.text(text, MIDDLE, y, { font, color, align: 'center' });
}
