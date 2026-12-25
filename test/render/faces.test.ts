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

function mostCommonColor(image: Uint8Array): string | undefined {
  return [...colorCounts(image)].toSorted(([, a], [, b]) => b - a)[0]?.[0];
}

const STATE_COLORS: [AgentState, string][] = [
  ['blocked', '#E8A200'],
  ['error', '#C8281E'],
  ['done', '#1E9646'],
  ['working', '#1E50D2'],
  ['idle', '#3A3A3A'],
];

const CONTROLS: Control[] = ['APPROVE', 'DENY', 'STOP', 'NEXT', 'BRIGHT'];

const everyFace: Face[] = [
  ...STATE_COLORS.map(([state]) => agent({ state })),
  agent({ isSelected: true, isCodex: true, subagents: 3, project: 'a-very-long-project-name' }),
  { type: 'control', control: 'STOP', isLit: true },
  { type: 'control', control: 'BRIGHT', isLit: true, detail: '70%' },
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
  test.each(STATE_COLORS)('is mostly the colour of its state: %s', (state, color) => {
    expect(mostCommonColor(render(agent({ state })).image)).toBe(color);
    expect(mostCommonColor(render(agent({ state, isSelected: true })).image)).toBe(color);
  });

  test.each<[Partial<AgentFace>, string]>([
    [{ state: 'blocked', blockedOn: 'permission' }, 'PERMISSION'],
    [{ state: 'blocked', blockedOn: 'question' }, 'QUESTION'],
    [{ state: 'blocked', blockedOn: 'sign-in' }, 'SIGN-IN'],
    [{ state: 'blocked' }, 'BLOCKED'],
    [{ state: 'error' }, 'ERROR'],
    [{ state: 'done' }, 'DONE'],
    [{ state: 'working' }, 'WORKING'],
    [{ state: 'idle' }, 'IDLE'],
  ])('shows the project and one word for %o: %s', (state, word) => {
    expect(render(agent(state)).words).toEqual(['demo', word]);
  });

  test.each(STATE_COLORS)('has text that stands out: %s', (state) => {
    const { texts } = render(agent({ state, subagents: 2, isCodex: true }));

    expect(texts).toHaveLength(4);
    expect(new Set(texts.map(({ color }) => color))).toEqual(
      new Set([state === 'blocked' ? '#000000' : '#FFFFFF']),
    );
  });

  test.each([
    [0, 84],
    [1, 60],
    [12, 60],
  ])('with %i subagents, cuts names wider than %i pixels', (subagents, limit) => {
    let name = '';
    let lastWhole = '';
    let cut = '';
    while (cut === '') {
      name += 'n';
      const [drawn] = render(agent({ project: name, subagents })).texts;
      if (drawn?.text === name) {
        expect(drawn.width).toBeLessThanOrEqual(limit);
        lastWhole = name;
      } else {
        cut = drawn?.text ?? '';
        expect(drawn?.width).toBeLessThanOrEqual(limit);
      }
    }

    expect(cut).toMatch(/^n+…$/);
    // One more letter would not have fitted, so nothing was cut too early.
    const font = createSurface();
    const letter = font.measure('n', '600 15px "Avenir Next Condensed"');
    expect(lastWhole.length * letter).toBeGreaterThan(limit - letter);
  });

  test('cuts between whole characters', () => {
    const [name] = render(agent({ project: '👩‍💻'.repeat(20) })).words;

    expect(name).toMatch(/^(👩‍💻)+…$/u);
  });

  test('shows a count of subagents only when there are any', () => {
    expect(render(agent({ subagents: 1 })).words).toEqual(['demo', '1', 'WORKING']);
    expect(render(agent({ subagents: 12 })).words).toEqual(['demo', '12', 'WORKING']);
    expect(render(agent({ subagents: 0 })).words).toEqual(['demo', 'WORKING']);
  });

  test('says "codex" for Codex only', () => {
    expect(render(agent({ isCodex: true })).words).toContain('codex');
    expect(render(agent({ isCodex: false })).words).not.toContain('codex');
  });

  test('has a white border, 6 pixels wide, only when selected', () => {
    const points: [number, number][] = [
      [0, 0],
      [95, 0],
      [0, 95],
      [95, 95],
      [48, 2],
      [2, 48],
    ];
    const selected = render(agent({ isSelected: true })).image;
    const normal = render(agent()).image;
    for (const [x, y] of points) {
      expect(colorAt(selected, x, y)).toBe('#FFFFFF');
      expect(colorAt(normal, x, y)).toBe('#1E50D2');
    }
    expect(colorAt(selected, 5, 90)).toBe('#FFFFFF');
    expect(colorAt(selected, 6, 89)).toBe('#1E50D2');
  });
});

describe('control face', () => {
  test.each(CONTROLS)('%s is bright when lit and faint when dim', (control) => {
    const lit = render({ type: 'control', control, isLit: true });
    const dim = render({ type: 'control', control, isLit: false });

    expect(lit.texts).toMatchObject([{ text: control, color: '#FFFFFF' }]);
    expect(mostCommonColor(lit.image)).toBe('#4A4A4A');
    expect(dim.texts).toMatchObject([{ text: control, color: '#5A5A5A' }]);
    expect(mostCommonColor(dim.image)).toBe('#141414');
  });

  test('of brightness also shows the level', () => {
    const { words } = render({ type: 'control', control: 'BRIGHT', isLit: true, detail: '70%' });

    expect(words).toEqual(['BRIGHT', '70%']);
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

  expect(texts).toMatchObject(lines.map((text) => ({ text, color: '#FFFFFF' })));
  expect(mostCommonColor(image)).toBe('#C8281E');
});

test.each([
  ['ok', '#FFFFFF', 'DENY', '#000000'],
  ['failed', '#C8281E', 'FAILED', '#FFFFFF'],
  ['not-available', '#141414', 'N/A', '#FFFFFF'],
] as const)('feedback "%s" is mostly %s and says %s', (outcome, color, text, textColor) => {
  const { image, texts } = render({ type: 'feedback', outcome, label: 'DENY' });

  expect(mostCommonColor(image)).toBe(color);
  expect(texts).toMatchObject([{ text, color: textColor }]);
});
