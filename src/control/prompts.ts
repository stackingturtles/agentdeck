import { mainRecord } from '../agents/model.ts';
import type { StatusRecord } from '../rex/messages.ts';

/** A kind of Claude Code permission prompt that has been proven safe to answer from the deck. */
export interface PromptShape {
  name: string;
  /** The first line of the prompt, unless `question` says that it is out of sight. */
  title: string;
  /** Everything from the question to the end of the pane, with line breaks as single spaces. */
  question: RegExp;
  /** Rex key names that say yes once and leave the agent's permissions as they were. */
  approvalKeys: string[];
  /** Whether Escape was shown to refuse the prompt and leave the agent ready for more work. */
  escapeProven: boolean;
}

export type PromptReading =
  | { result: 'recognised'; shape: PromptShape }
  | { result: 'blocked-unrecognised' }
  | { result: 'not-blocked' };

// The middle part is left out of a narrow pane, and is about subagents while any are running.
const HELP = String.raw`tab to amend · (ctrl\+x (r to report unwanted prompt|ctrl\+k twice to stop background agents) · )?esc to cancel`;

// Shown on the title's line when a subagent asks, or while the agent has subagents running.
const BESIDE_TITLE = /( · from the \S+ agent)?( {2,}ctrl\+x r to report unwanted prompt)?$/;

// Shown when the file does not fit in the pane. The top of the prompt, with its title, is then
// out of sight.
const CLIPPED = String.raw`↑ \d+ more lines`;

const FILE_OPTIONS = String.raw`❯ 1\. Yes 2\. Yes, and switch to accept edits \(auto-approve file edits and common file commands\) for this session(; Yes, and always allow access to .+ for this session)? \(shift\+tab\) 3\. No (${CLIPPED} )?${HELP}`;

const COMMAND_OPTIONS = String.raw`❯ 1\. Yes 2\. Yes, and always allow access to .+ from this project 3\. Yes, and switch to auto mode · auto mode handles these prompts for you 4\. No ${HELP}`;

// The digit picks "Yes" itself. Enter would pick whatever is highlighted, and if the prompt had
// just gone it could submit text waiting in the agent's input box.
const PROVEN = { approvalKeys: ['1'], escapeProven: true };

/**
 * Each entry was approved and refused repeatedly on a real agent before it was added, and has a
 * captured example in `test/control/fixtures/`. The patterns match nothing beyond what was tried:
 * a prompt that offers other choices, or adds a warning, is left for the user to read.
 */
export const RECOGNISED_PROMPTS: readonly PromptShape[] = [
  {
    name: 'file-write',
    title: 'Create file',
    question: new RegExp(String.raw`^Do you want to create [^?]+\? ${FILE_OPTIONS}$`),
    ...PROVEN,
  },
  {
    name: 'file-overwrite',
    title: 'Overwrite file',
    question: new RegExp(String.raw`^Do you want to overwrite [^?]+\? ${FILE_OPTIONS}$`),
    ...PROVEN,
  },
  {
    name: 'file-edit',
    title: 'Edit file',
    question: new RegExp(String.raw`^Do you want to make this edit to [^?]+\? ${FILE_OPTIONS}$`),
    ...PROVEN,
  },
  {
    name: 'shell-command',
    title: 'Bash command',
    question: new RegExp(String.raw`^Do you want to proceed\? ${COMMAND_OPTIONS}$`),
    ...PROVEN,
  },
];

/** Decides which prompt, if any, a pane is showing. Anything not proven is unrecognised. */
export function readPrompt(records: StatusRecord[], visibleText: string): PromptReading {
  const main = mainRecord(records);
  if (main?.state !== 'blocked') {
    return { result: 'not-blocked' };
  }
  const shape =
    main.effectiveProgram === 'claude-code' && main.kind === 'permission'
      ? findShape(visibleText)
      : undefined;
  return shape === undefined ? { result: 'blocked-unrecognised' } : { result: 'recognised', shape };
}

/**
 * Only the end of the text counts. What comes before it is the conversation, and the file or
 * command being asked about, and those can contain anything, including the text of a prompt.
 */
function findShape(visibleText: string): PromptShape | undefined {
  const lines = visibleText.split('\n').map((line) => line.trimEnd());
  // Claude Code indents a command, so a line in its text cannot be taken for the one above the title.
  const top = lines.findLastIndex((line) => /^─{10,}$/.test(line));
  const prompt = lines.slice(top + 1).map((line) => line.trim());
  const details = prompt.findLastIndex((line) => /^╌{10,}$/.test(line));
  const question = prompt
    .slice(details + 1)
    .filter((line) => line !== '')
    .join(' ');
  const title = prompt[0]?.replace(BESIDE_TITLE, '');
  const isClipped = new RegExp(` ${CLIPPED} `).test(question);
  return RECOGNISED_PROMPTS.find(
    (shape) => (isClipped || shape.title === title) && shape.question.test(question),
  );
}
