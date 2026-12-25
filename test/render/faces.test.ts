import { describe, expect, test } from 'vitest';
import type { AgentState } from '../../src/agents/model.ts';
import { renderFace, type Control, type Face } from '../../src/render/faces.ts';
import { createSurface, type Surface } from '../../src/render/surface.ts';

type AgentFace = Extract<Face, { type: 'agent' }>;

function agent(more: Partial<AgentFace> = {}): AgentFace {
  return {
    type: 'agent',
    state: 'working',
    project: 'demo',
    subagents: 0,
    isCodex: false,
    isSelected: false,
    ...more,
  };
}

/** The image of a face, and every text drawn on it with its colour and width. */
function render(face: Face) {
  const real = createSurface();
  const texts: { text: string; color: string; width: number }[] = [];
  const recorder: Surface = {
    ...real,
    text(text, x, y, style) {
      texts.push({ text, color: style.color, width: real.measure(text, style.font) });
      real.text(text, x, y, style);
    },
  };
  const image = renderFace(face, recorder);
  return { image, texts, words: texts.map(({ text }) => text) };
}

function colorAt(image: Uint8Array, x: number, y: number): string {
  const start = (y * 96 + x) * 4;
  const [red, green, blue] = image.subarray(start, start + 3);
  return `#${[red, green, blue].map((part) => part?.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function colorCounts(image: Uint8Array): Map<string, number> {
  const counts = new Map<string, number>();
  for (let pixel = 0; pixel < 96 * 96; pixel += 1) {
    const color = colorAt(image, pixel % 96, Math.floor(pixel / 96));
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  return counts;
}

/** The colour of the status line, and one from the middle of the bar beside it. */
const STATES: [AgentState, string][] = [
  ['blocked', '#FFD166'],
  ['error', '#FF8A80'],
  ['done', '#7EE2A8'],
  ['working', '#8DB8FF'],
  ['idle', '#8A8E99'],
];

const CONTROLS: [Control, string][] = [
  ['APPROVE', '✓'],
  ['DENY', '✕'],
  ['STOP', '■'],
  ['NEXT', '▶'],
];

/** How far the brightest part of a pixel is above the darkest: about 0 for greys. */
function strengthAt(image: Uint8Array, x: number, y: number): number {
  const start = (y * 96 + x) * 4;
  const parts = [...image.subarray(start, start + 3)];
  return Math.max(...parts) - Math.min(...parts);
}

const everyFace: Face[] = [
  ...STATES.map(([state]) => agent({ state })),
  agent({ isSelected: true, isCodex: true, subagents: 3, project: 'a-very-long-project-name' }),
  { type: 'control', control: 'STOP', isLit: true },
  { type: 'control', control: 'BRIGHT', isLit: true, detail: '70%' },
  { type: 'usage', label: 'SESSION' },
  { type: 'usage', label: 'WEEK', percent: 100, resets: 'Dec 31' },
  { type: 'dark' },
  { type: 'overflow', count: 6 },
  { type: 'notice', lines: ['REX', 'NOT', 'REACHABLE'] },
  { type: 'feedback', outcome: 'ok', label: 'STOP' },
  { type: 'feedback', outcome: 'failed', label: 'STOP' },
  { type: 'feedback', outcome: 'not-available', label: 'STOP' },
];

test('every face is a 96 x 96 RGBA image, opaque and the same every time', () => {
  for (const face of everyFace) {
    const image = renderFace(face);
    expect(image).toHaveLength(36_864);
    expect(image.every((value, index) => index % 4 !== 3 || value === 255)).toBe(true);
    expect(Buffer.compare(image, renderFace(face))).toBe(0);
  }
});

test('all text keeps clear of the sides of the key', () => {
  for (const face of everyFace) {
    for (const { width } of render(face).texts) {
      expect(width).toBeLessThanOrEqual(84);
    }
  }
});

describe('agent face', () => {
  test.each(STATES)(
    'has a bar and a status line in the colour of its state: %s',
    (state, color) => {
      const { image, texts } = render(agent({ state }));

      expect(texts[0]?.color).toBe(color);
      expect(colorAt(image, 12, 14)).not.toBe(colorAt(image, 30, 90));
      if (state !== 'idle') {
        expect(strengthAt(image, 12, 48)).toBeGreaterThan(80);
      }
    },
  );

  test('has a different bar for every state', () => {
    const bars = STATES.map(([state]) => colorAt(render(agent({ state })).image, 12, 48));

    expect(new Set(bars).size).toBe(STATES.length);
  });

  test.each<[Partial<AgentFace>, string[]]>([
    [{ state: 'blocked', blockedOn: 'permission' }, ['! INPUT', 'demo', 'claude', 'permission']],
    [{ state: 'blocked', blockedOn: 'question' }, ['! INPUT', 'demo', 'claude', 'question']],
    [{ state: 'blocked', blockedOn: 'sign-in' }, ['! INPUT', 'demo', 'claude', 'sign-in']],
    [{ state: 'blocked' }, ['! INPUT', 'demo', 'claude', 'needs you']],
    [{ state: 'error' }, ['✕ ERROR', 'demo', 'claude']],
    [{ state: 'done' }, ['✓ DONE', 'demo', 'claude', 'tap = open']],
    [{ state: 'working' }, ['◆ WORKING', 'demo', 'claude']],
    [{ state: 'idle' }, ['○ IDLE', 'demo', 'claude']],
    [{ isCodex: true }, ['◆ WORKING', 'demo', 'codex']],
    [{ subagents: 1 }, ['◆ WORKING', 'demo', 'claude', '1 agent']],
    [{ subagents: 12 }, ['◆ WORKING', 'demo', 'claude', '12 agents']],
  ])('for %o says %j', (more, words) => {
    expect(render(agent(more)).words).toEqual(words);
  });

  test('keeps all text between the bar and the edge', () => {
    for (const face of everyFace.filter(({ type }) => type === 'agent')) {
      for (const { width } of render(face).texts) {
        expect(width).toBeLessThanOrEqual(70);
      }
    }
  });

  test.each(['api', 'webshop', 'agentdeck', 'billing-api', 'clankerball'])(
    'shows the whole name: %s',
    (project) => {
      expect(render(agent({ project })).words).toContain(project);
    },
  );

  test('cuts a name that is too long even in the smallest size, between whole characters', () => {
    const [, long] = render(agent({ project: 'a-very-long-project-name' })).words;
    const [, emoji] = render(agent({ project: '👩‍💻'.repeat(20) })).words;

    expect(long).toMatch(/^a-very-.*…$/);
    expect(emoji).toMatch(/^(👩‍💻)+…$/u);
  });

  test('has a white border, 4 pixels wide, only when selected', () => {
    const isWhite = (image: Uint8Array, x: number, y: number) =>
      image.subarray((y * 96 + x) * 4, (y * 96 + x) * 4 + 3).every((part) => part >= 250);
    const selected = render(agent({ isSelected: true })).image;
    const others = [agent(), agent({ state: 'blocked' })].map((face) => render(face).image);
    for (const [x, y] of [
      [48, 1],
      [1, 48],
      [94, 48],
      [48, 94],
    ] as const) {
      expect(isWhite(selected, x, y)).toBe(true);
      expect(others.some((image) => isWhite(image, x, y))).toBe(false);
    }
    expect(isWhite(selected, 48, 3)).toBe(true);
    expect(isWhite(selected, 48, 5)).toBe(false);
  });

  test('has an amber border when it needs the user', () => {
    expect(strengthAt(render(agent({ state: 'blocked' })).image, 94, 48)).toBeGreaterThan(80);
    expect(strengthAt(render(agent()).image, 94, 48)).toBeLessThan(30);
  });
});

describe('control face', () => {
  test.each(CONTROLS)('%s is coloured when lit and grey when dim', (control, icon) => {
    const lit = render({ type: 'control', control, isLit: true });
    const dim = render({ type: 'control', control, isLit: false });

    expect(lit.texts).toMatchObject([{ text: icon }, { text: control, color: '#F5F6F8' }]);
    expect(strengthAt(lit.image, 12, 48)).toBeGreaterThan(80);
    expect(dim.texts).toMatchObject([
      { text: icon, color: '#50535C' },
      { text: control, color: '#50535C' },
    ]);
    expect(strengthAt(dim.image, 12, 48)).toBeLessThan(30);
  });

  test('of brightness shows the level, and a bar that is as full', () => {
    const at = (detail: string) =>
      render({ type: 'control', control: 'BRIGHT', isLit: true, detail });

    expect(at('70%').words).toEqual(['BRIGHT', '70%']);
    expect(strengthAt(at('100%').image, 12, 16)).toBeGreaterThan(80);
    expect(strengthAt(at('40%').image, 12, 16)).toBeLessThan(30);
    expect(strengthAt(at('40%').image, 12, 75)).toBeGreaterThan(80);
  });
});

describe('usage face', () => {
  test('shows the percentage used and when that is reset', () => {
    const face: Face = { type: 'usage', label: 'WEEK', percent: 32, resets: 'Dec 31' };
    expect(render(face).words).toEqual(['WEEK', '32%', 'resets', 'Dec 31']);
    expect(render({ type: 'usage', label: 'WEEK', percent: 32 }).words).toEqual(['WEEK', '32%']);
    expect(render({ type: 'usage', label: 'SESSION' }).words).toEqual(['SESSION', '—', 'no data']);
  });

  test.each([
    [0, '#7EE2A8'],
    [74, '#7EE2A8'],
    [75, '#FFD166'],
    [89, '#FFD166'],
    [90, '#FF8A80'],
    [100, '#FF8A80'],
  ])('at %i%% has the colour %s', (percent, color) => {
    expect(render({ type: 'usage', label: 'WEEK', percent }).texts[1]?.color).toBe(color);
  });
});

test('a dark face is black all over', () => {
  const { image, words } = render({ type: 'dark' });

  expect([...colorCounts(image)]).toEqual([['#000000', 96 * 96]]);
  expect(words).toEqual([]);
});

test('an overflow face says how many more agents there are', () => {
  expect(render({ type: 'overflow', count: 6 }).words).toEqual(['+6', 'more']);
});

test.each([[['REX']], [['REX', 'NOT', 'REACHABLE']]])('a notice shows its lines: %j', (lines) => {
  const { image, texts } = render({ type: 'notice', lines });

  expect(texts).toMatchObject(lines.map((text) => ({ text, color: '#FF8A80' })));
  expect(strengthAt(image, 94, 48)).toBeGreaterThan(80);
});

test.each([
  ['ok', ['✓', 'DENY'], '#000000', true],
  ['failed', ['FAILED'], '#000000', true],
  ['not-available', ['N/A'], '#9A9DA6', false],
] as const)('feedback "%s" fills the key and says %j', (outcome, words, color, isColored) => {
  const { image, texts } = render({ type: 'feedback', outcome, label: 'DENY' });

  expect(texts).toMatchObject(words.map((text) => ({ text, color })));
  expect(strengthAt(image, 10, 48) > 50).toBe(isColored);
});
