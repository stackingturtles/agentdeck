import { Controller } from '../../src/layout/controller.ts';
import type { Face } from '../../src/render/faces.ts';
import { Rex } from '../../src/rex/adapter.ts';
import { FakeRex } from '../rex/fake-rex.ts';
import { FakeKeys } from './fake-keys.ts';

export const LOOK_UP_APP = 'client ls --json --autostart=false';

/** A controller with a fake deck attached, and the real Rex adapter on a fake `rex` program. */
export function setUp() {
  const keys = new FakeKeys();
  const fake = new FakeRex();
  const lines: string[] = [];
  const controller = new Controller(new Rex('/bin/rex', fake), (line) => lines.push(line));
  controller.attachDeck(keys);
  return { keys, fake, lines, controller };
}

/** The four calls that show the agent of this name, as made by `agent()`. */
export function jumpTo(name: string): string[] {
  const target = `session_id=session:1 window_id=window:${name}`;
  return [
    LOOK_UP_APP,
    `-C client:app do session.select ${target} --autostart=false`,
    `focus -s session:1 block:${name} --autostart=false`,
    '-a Rex',
  ];
}

export function feedback(outcome: 'ok' | 'failed' | 'not-available', label: string): Face {
  return { type: 'feedback', outcome, label };
}
