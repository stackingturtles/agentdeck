import type { AgentState, BlockedOn } from '../agents/model.ts';
import { createSurface, SIZE, type Shade, type Surface } from './surface.ts';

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
  /** Without a percentage, the limit is not in force. */
  | { type: 'usage'; label: string; percent?: number; resets?: string }
  | { type: 'dark' }
  /** Agents that did not fit. */
  | { type: 'overflow'; count: number }
  | { type: 'notice'; lines: string[] }
  /** Shown briefly after a press. The label is that of the key, and shown for "ok". */
  | { type: 'feedback'; outcome: 'ok' | 'failed' | 'not-available'; label: string };

const WHITE = '#F5F6F8';
const BLACK = '#000000';
const GREY = '#9A9DA6';
const FAINT = '#50535C';
const CARD: Shade = ['#25272F', '#14161A'];
const EDGE: Shade = ['#3A3D47', '#22242B'];
const SELECTED: Shade = ['#FFFFFF', '#FFFFFF'];

/** The bar of a tone runs from its first colour to its second; its text has the first. */
const GREEN: Shade = ['#7EE2A8', '#3FA66B'];
const BLUE: Shade = ['#8DB8FF', '#3F6BD8'];
const AMBER: Shade = ['#FFD166', '#E0952F'];
const RED: Shade = ['#FF8A80', '#D23B30'];
const SLATE: Shade = ['#8A8E99', '#4A4D57'];
const OFF: Shade = ['#2C2F37', '#23252C'];

const STATES: Record<AgentState, { tone: Shade; status: string }> = {
  blocked: { tone: AMBER, status: '! INPUT' },
  error: { tone: RED, status: '✕ ERROR' },
  done: { tone: GREEN, status: '✓ DONE' },
  working: { tone: BLUE, status: '◆ WORKING' },
  idle: { tone: SLATE, status: '○ IDLE' },
};

const CONTROLS: Record<Exclude<Control, 'BRIGHT'>, { tone: Shade; icon: string }> = {
  APPROVE: { tone: GREEN, icon: '✓' },
  DENY: { tone: RED, icon: '✕' },
  STOP: { tone: AMBER, icon: '■' },
  NEXT: { tone: BLUE, icon: '▶' },
};

// All of these come with macOS.
const MONO = 'Menlo, monospace';
const SMALL_FONT = `400 11px ${MONO}`;
const LABEL_FONT = `700 11px ${MONO}`;
const ICON_FONT = `700 34px ${MONO}`;
const LARGE_FONT = '700 28px "Helvetica Neue", sans-serif';
const WORD_FONT = '700 17px "Helvetica Neue", sans-serif';
/** Largest first. Long names get a smaller or narrower one before they are cut short. */
const NAME_FONTS = [
  '700 21px "Helvetica Neue", sans-serif',
  '700 18px "Helvetica Neue", sans-serif',
  '700 18px "Avenir Next Condensed", sans-serif',
  '700 16px "Avenir Next Condensed", sans-serif',
  '700 14px "Avenir Next Condensed", sans-serif',
] as const;
const SMALLEST_NAME_FONT = NAME_FONTS[4];

const MIDDLE = SIZE / 2;
/** Where text starts, to the right of the bar. */
const LEFT = 21;
const TEXT_WIDTH = 70;
/** The middle of what is to the right of the bar. */
const CENTER = 55;
const BAR = { x: 9, y: 11, width: 7, height: 74, radius: 3.5 };

type AgentFace = Extract<Face, { type: 'agent' }>;

/** The image for a key, 96 x 96 pixels in RGBA. */
export function renderFace(face: Face, surface = createSurface()): Uint8Array {
  fill(surface, BLACK);
  switch (face.type) {
    case 'agent':
      drawAgent(surface, face);
      break;
    case 'control':
      drawControl(surface, face);
      break;
    case 'usage':
      drawUsage(surface, face);
      break;
    case 'dark':
      break;
    case 'overflow':
      drawCard(surface, EDGE, 1);
      center(surface, `+${face.count}`, 40, LARGE_FONT, WHITE);
      center(surface, 'more', 66, SMALL_FONT, GREY);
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
  const { tone, status } = STATES[face.state];
  if (face.isSelected) {
    drawCard(surface, SELECTED, 4);
  } else {
    drawCard(surface, face.state === 'blocked' ? AMBER : EDGE, face.state === 'blocked' ? 2 : 1);
  }
  surface.box(BAR, tone, 6);
  left(surface, status, 20, LABEL_FONT, tone[0]);
  const { name, font } = fitName(surface, face.project);
  left(surface, name, 40, font, WHITE);
  left(surface, face.isCodex ? 'codex' : 'claude', 59, SMALL_FONT, GREY);
  left(surface, detailOf(face), 76, SMALL_FONT, face.subagents > 0 ? tone[0] : GREY);
}

/** The last line: how many subagents there are, or else what the agent is waiting for. */
function detailOf({ state, blockedOn, subagents }: AgentFace): string {
  if (subagents > 0) {
    return subagents === 1 ? '1 agent' : `${subagents} agents`;
  }
  if (state === 'blocked') {
    return blockedOn ?? 'needs you';
  }
  return state === 'done' ? 'tap = open' : '';
}

function fitName(surface: Surface, project: string): { name: string; font: string } {
  const font = NAME_FONTS.find((candidate) => surface.measure(project, candidate) <= TEXT_WIDTH);
  return font === undefined
    ? { name: shorten(surface, project), font: SMALLEST_NAME_FONT }
    : { name: project, font };
}

function shorten(surface: Surface, text: string): string {
  // Whole characters, so that none is cut in half.
  const kept = Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
  while (kept.length > 0 && surface.measure(`${kept.join('')}…`, SMALLEST_NAME_FONT) > TEXT_WIDTH) {
    kept.pop();
  }
  return `${kept.join('')}…`;
}

function drawControl(surface: Surface, face: Extract<Face, { type: 'control' }>): void {
  drawCard(surface, EDGE, 1);
  surface.box(BAR, OFF);
  if (face.control === 'BRIGHT') {
    drawLevel(surface, face.detail ?? '');
    return;
  }
  const { tone, icon } = CONTROLS[face.control];
  if (face.isLit) {
    surface.box(BAR, tone, 6);
  }
  const iconStyle = {
    font: ICON_FONT,
    color: face.isLit ? tone[0] : FAINT,
    align: 'center',
  } as const;
  surface.text(icon, CENTER, 40, { ...iconStyle, glow: face.isLit ? 8 : 0 });
  const labelStyle = {
    font: LABEL_FONT,
    color: face.isLit ? WHITE : FAINT,
    align: 'center',
  } as const;
  surface.text(face.control, CENTER, 74, labelStyle);
}

/** The bar is as full as the level, which is a percentage. */
function drawLevel(surface: Surface, level: string): void {
  drawGauge(surface, Number.parseInt(level, 10), AMBER);
  left(surface, 'BRIGHT', 24, LABEL_FONT, GREY);
  left(surface, level, 52, LARGE_FONT, AMBER[0]);
}

function drawUsage(surface: Surface, face: Extract<Face, { type: 'usage' }>): void {
  const { label, percent, resets } = face;
  drawCard(surface, EDGE, 1);
  surface.box(BAR, OFF);
  left(surface, label, 19, LABEL_FONT, GREY);
  if (percent === undefined) {
    left(surface, '—', 44, LARGE_FONT, FAINT);
    left(surface, 'no data', 70, SMALL_FONT, GREY);
    return;
  }
  const tone = usageTone(percent);
  drawGauge(surface, percent, tone);
  // Three digits need the smaller size.
  left(surface, `${percent}%`, 42, percent < 100 ? LARGE_FONT : NAME_FONTS[0], tone[0]);
  if (resets !== undefined) {
    left(surface, 'resets', 63, SMALL_FONT, GREY);
    left(surface, resets, 78, SMALL_FONT, WHITE);
  }
}

/** Claude Code warns from the same percentages. */
function usageTone(percent: number): Shade {
  if (percent >= 90) {
    return RED;
  }
  return percent >= 75 ? AMBER : GREEN;
}

/** Fills the bar from the bottom. */
function drawGauge(surface: Surface, percent: number, tone: Shade): void {
  const height = Math.max(BAR.width, (BAR.height * Math.min(percent, 100)) / 100);
  surface.box({ ...BAR, y: BAR.y + BAR.height - height, height }, tone, 6);
}

function drawNotice(surface: Surface, lines: string[]): void {
  drawCard(surface, RED, 2);
  const lineHeight = 20;
  const top = MIDDLE - ((lines.length - 1) * lineHeight) / 2;
  for (const [index, line] of lines.entries()) {
    center(surface, line, top + index * lineHeight, LABEL_FONT, RED[0]);
  }
}

/** Fills the whole key, so that it cannot be missed. */
function drawFeedback(surface: Surface, face: Extract<Face, { type: 'feedback' }>): void {
  const whole = { x: 0, y: 0, width: SIZE, height: SIZE, radius: 16 };
  switch (face.outcome) {
    case 'ok':
      surface.box(whole, GREEN);
      center(surface, '✓', 38, ICON_FONT, BLACK);
      center(surface, face.label, 72, LABEL_FONT, BLACK);
      break;
    case 'failed':
      surface.box(whole, RED);
      center(surface, 'FAILED', MIDDLE, WORD_FONT, BLACK);
      break;
    case 'not-available':
      surface.box(whole, OFF);
      center(surface, 'N/A', MIDDLE, WORD_FONT, GREY);
      break;
  }
}

function drawCard(surface: Surface, edge: Shade, border: number): void {
  surface.box({ x: 0, y: 0, width: SIZE, height: SIZE, radius: 16 }, edge);
  const inside = SIZE - 2 * border;
  surface.box({ x: border, y: border, width: inside, height: inside, radius: 16 - border }, CARD);
}

function fill(surface: Surface, color: string): void {
  surface.fill(color, 0, 0, SIZE, SIZE);
}

function left(surface: Surface, text: string, y: number, font: string, color: string): void {
  if (text !== '') {
    surface.text(text, LEFT, y, { font, color, align: 'left' });
  }
}

function center(surface: Surface, text: string, y: number, font: string, color: string): void {
  surface.text(text, MIDDLE, y, { font, color, align: 'center' });
}
