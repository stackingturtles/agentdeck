import { beforeEach, expect, test } from 'vitest';
import { Rex } from '../../src/rex/adapter.ts';
import { FakeRex } from './fake-rex.ts';

const pane = { sessionId: 'session:one', tabId: 'window:two', paneId: 'block:claude-blocked' };
const LOOK_UP = 'client ls --json --autostart=false';
const SHOW =
  '-C client:app do session.select session_id=session:one window_id=window:two --autostart=false';
const FOCUS = 'focus -s session:one block:claude-blocked --autostart=false';
const TO_FRONT = '-a Rex';

let fake: FakeRex;
let rex: Rex;

beforeEach(() => {
  fake = new FakeRex();
  rex = new Rex('/bin/rex', fake);
});

function clients(...list: object[]): void {
  fake.replies.set(LOOK_UP, () => Promise.resolve(JSON.stringify({ clients: list })));
}

function app(name: string, transport = 'unix') {
  return { client_id: `client:${name}`, info: { kind: 'app' }, principal: { transport } };
}

test('looks up the app, shows the session and tab, focuses the pane, and brings Rex forward', async () => {
  expect(await rex.jumpTo(pane)).toEqual({ apps: 1 });
  expect(fake.commands).toEqual([LOOK_UP, SHOW, FOCUS, TO_FRONT]);
  expect(fake.programs).toEqual(['/bin/rex', '/bin/rex', '/bin/rex', '/usr/bin/open']);
});

test('looks the app up every time, and never uses an earlier ID', async () => {
  await rex.jumpTo(pane);
  clients(app('new'));
  await rex.jumpTo(pane);

  expect(fake.commands.slice(4)).toEqual([
    LOOK_UP,
    SHOW.replace('client:app', 'client:new'),
    FOCUS,
    TO_FRONT,
  ]);
});

test('uses the first of several apps, leaving out those on other devices', async () => {
  clients(app('phone', 'tcp'), app('first'), app('second'));

  expect(await rex.jumpTo(pane)).toEqual({ apps: 2 });
  expect(fake.commands[1]).toBe(SHOW.replace('client:app', 'client:first'));
});

test('stops when there is no Rex app', async () => {
  clients({ client_id: 'client:cli', info: { kind: 'cli' }, principal: { transport: 'unix' } });

  expect(await rex.jumpTo(pane)).toEqual({
    apps: 0,
    failure: { step: 'finding the Rex app', reason: 'no Rex app is connected' },
  });
  expect(fake.commands).toEqual([LOOK_UP]);
});

test.each([
  [LOOK_UP, 0, 'finding the Rex app', 1],
  [SHOW, 1, 'showing the session and tab', 2],
  [FOCUS, 1, 'focusing the pane', 3],
  [TO_FRONT, 1, 'bringing Rex to the front', 4],
])('stops when "%s" fails, and says which step it was', async (command, apps, step, calls) => {
  fake.replies.set(command, () => Promise.reject(new Error('not allowed')));

  expect(await rex.jumpTo(pane)).toEqual({ apps, failure: { step, reason: 'not allowed' } });
  expect(fake.commands).toHaveLength(calls);
});
