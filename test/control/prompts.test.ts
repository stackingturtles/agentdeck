import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readPrompt, RECOGNISED_PROMPTS } from '../../src/control/prompts.ts';
import { readStatus } from '../../src/rex/messages.ts';

/**
 * A real prompt, captured with `rex` from a throwaway agent: the reply of `program_status` and
 * the end of the pane's text. Only paths were changed.
 */
interface Capture {
  claudeCodeVersion: string;
  status: { records: Record<string, unknown>[] };
  visibleText: string[];
}

const folder = new URL('fixtures/', import.meta.url);

function capture(name: string): Capture {
  return JSON.parse(readFileSync(new URL(`${name}.json`, folder), 'utf8')) as Capture;
}

/** Reads a capture, optionally with fields of its main record or lines of its text changed. */
function read(
  name: string,
  { record = {}, edit = (text: string) => text }: Changes = {},
): ReturnType<typeof readPrompt> {
  const { status, visibleText } = capture(name);
  const records = status.records.map((original) => ({ ...original, ...record }));
  return readPrompt(readStatus(JSON.stringify({ records })), edit(visibleText.join('\n')));
}

interface Changes {
  record?: Record<string, unknown>;
  edit?: (text: string) => string;
}

/** Replaces text that must be there, so that a test cannot pass because its edit did nothing. */
const replacing = (from: string, to: string) => (text: string) => {
  expect(text).toContain(from);
  return text.replace(from, to);
};

const unrecognised = { result: 'blocked-unrecognised' };
const recognised = (name: string) => ({
  result: 'recognised',
  shape: expect.objectContaining({ name }) as unknown,
});

describe('the recognised list', () => {
  test.each([...RECOGNISED_PROMPTS])(
    '$name has approval keys, an Escape flag and a captured example that it matches',
    ({ name, approvalKeys, escapeProven }) => {
      expect(approvalKeys.length).toBeGreaterThan(0);
      expect(escapeProven).toBeTypeOf('boolean');
      expect(existsSync(new URL(`${name}.json`, folder))).toBe(true);
      expect(capture(name).claudeCodeVersion).toMatch(/^\d+\.\d+\.\d+$/);
      expect(read(name)).toEqual(recognised(name));
    },
  );

  test('holds exactly the shapes and keys that were tried on a real agent', () => {
    expect(
      RECOGNISED_PROMPTS.map(({ name, approvalKeys, escapeProven }) => [
        name,
        approvalKeys,
        escapeProven,
      ]),
    ).toEqual([
      ['file-write', ['1'], true],
      ['file-overwrite', ['1'], true],
      ['file-edit', ['1'], true],
      ['shell-command', ['1'], true],
    ]);
  });

  test('every capture records the Claude Code version', () => {
    const names = readdirSync(folder).map((file) => file.replace('.json', ''));

    expect(
      names.filter((name) => !/^\d+\.\d+\.\d+$/.test(capture(name).claudeCodeVersion)),
    ).toEqual([]);
  });
});

describe('recognised', () => {
  test.each([
    ['file-write', 'file-write-outside-project'],
    ['file-write', 'file-write-narrow-pane'],
    ['file-write', 'file-write-taller-than-pane'],
    ['file-edit', 'file-edit-taller-than-pane'],
    ['file-write', 'file-write-from-subagent'],
    ['file-write', 'file-write-beside-subagents'],
    ['shell-command', 'shell-command-from-subagent'],
    ['shell-command', 'shell-command-imitating-a-prompt'],
  ])('%s, from the capture %s', (shape, name) => {
    expect(read(name)).toEqual(recognised(shape));
  });

  test('with blank lines below the prompt, as a pane that is not full has', () => {
    expect(read('file-write', { edit: (text) => `${text}\n\n\n` })).toEqual(
      recognised('file-write'),
    );
  });
});

describe('blocked but unrecognised', () => {
  test.each([
    'trust-folder',
    'question',
    'other-tool',
    'shell-command-with-warning',
    'shell-command-deleting',
    'file-write-claude-settings',
    'file-edit-not-fully-shown',
    'queued-prompts',
    'file-write-being-amended',
  ])('the captured prompt %s', (name) => {
    expect(read(name)).toEqual(unrecognised);
  });

  test.each([
    ['sign-in', { kind: 'auth' }],
    ['question', { kind: 'question' }],
    ['missing', { kind: undefined }],
    ['unknown', { kind: 'something-new' }],
  ])('a kind that is %s, even over the text of a recognised prompt', (_name, record) => {
    expect(read('file-write', { record })).toEqual(unrecognised);
  });

  test('a permission prompt with no text to go by', () => {
    expect(read('file-write', { edit: () => '' })).toEqual(unrecognised);
  });

  test.each([
    ['the first option is not the one-time yes', '1. Yes', '1. Yes, and always allow this'],
    ['the first option refuses', '1. Yes', '1. No'],
    ['another option is highlighted', '❯ 1. Yes\n   2. Yes', '  1. Yes\n ❯ 2. Yes'],
    ['the second option is one we have not seen', 'switch to accept edits', 'switch to anything'],
    ['there is another option', '3. No', '3. Yes, and never ask again\n   4. No'],
    ['the question is another one', 'Do you want to create', 'Do you want to publish'],
    ['the kind of prompt is another one', ' Create file', ' Create account'],
    ['something is said between the file and the question', ' Do you', ' Take care.\n Do you'],
  ])('a file-write prompt changed so that %s', (_change, from, to) => {
    expect(read('file-write', { edit: replacing(from, to) })).toEqual(unrecognised);
  });

  test('a command whose title is out of sight, because other tools ask the same question', () => {
    const edit = (text: string) =>
      replacing(
        ' tab to amend',
        ' ↑ 9 more lines\n tab to amend',
      )(text).replace('Bash command', '');

    expect(read('shell-command', { edit })).toEqual(unrecognised);
  });

  test('a queued command, even if its own text looks like the title of a prompt', () => {
    // As in the captured queued prompts, which is what makes this one unknown.
    const queue = replacing('report unwanted prompt', 'report unwanted prompt · 1 of 2');
    const imitate = replacing('\n git init', `\n ${'─'.repeat(40)}\n Bash command\n git init`);

    expect(read('shell-command-from-subagent', { edit: queue })).toEqual(unrecognised);
    expect(read('shell-command-from-subagent', { edit: (text) => imitate(queue(text)) })).toEqual(
      unrecognised,
    );
  });

  test('a recognised prompt that is no longer the last thing in the pane', () => {
    const trust = capture('trust-folder').visibleText.join('\n');

    expect(read('file-write', { edit: (text) => `${text}\n${trust}` })).toEqual(unrecognised);
    expect(read('file-write', { edit: (text) => `${text}\n⏺ Working on it` })).toEqual(
      unrecognised,
    );
  });

  test.each(RECOGNISED_PROMPTS.map(({ name }) => name))('%s in a Codex pane', (name) => {
    expect(read(name, { record: { app: 'codex', effective_app: 'codex' } })).toEqual(unrecognised);
  });

  test('a program that does not say what it is', () => {
    expect(read('file-write', { record: { app: undefined, effective_app: undefined } })).toEqual(
      unrecognised,
    );
  });
});

describe('not blocked', () => {
  test.each(['working', 'idle', 'done', 'error', 'a state added later'])(
    'a main record that is %s, even over the text of a recognised prompt',
    (state) => {
      expect(read('file-write', { record: { state } })).toEqual({ result: 'not-blocked' });
    },
  );

  test('a pane with no main record, even when one of its tasks is blocked', () => {
    expect(read('file-write', { record: { id: 'task-1' } })).toEqual({ result: 'not-blocked' });
    expect(readPrompt([], '')).toEqual({ result: 'not-blocked' });
  });
});
