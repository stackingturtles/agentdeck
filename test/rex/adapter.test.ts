import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { Rex } from '../../src/rex/adapter.ts';
import type { Pane, RexEvent } from '../../src/rex/messages.ts';
import { ProgramFailure } from '../../src/rex/processes.ts';
import { FakeRex } from './fake-rex.ts';

const recordedEvents = readFileSync(new URL('fixtures/events.jsonl', import.meta.url), 'utf8');
const LIST_SESSIONS = 'ls --json --autostart=false';

let fake: FakeRex;
/** Everything the connection reported, in order. */
let reports: (
  { snapshot: Pane[] } | { event: RexEvent } | { warning: string } | { disconnected: string }
)[];

beforeEach(() => {
  fake = new FakeRex();
  reports = [];
});

function connect() {
  return new Rex('/bin/rex', fake).connect({
    onSnapshot: (snapshot) => reports.push({ snapshot }),
    onEvent: (event) => reports.push({ event }),
    onWarning: (warning) => reports.push({ warning }),
    onDisconnected: (disconnected) => reports.push({ disconnected }),
  });
}

/** Connects and forgets the snapshot, so that `reports` holds only what follows. */
async function connectAndSettle() {
  const connection = connect();
  await expect.poll(() => reports).toHaveLength(1);
  expect(reports.pop()).toHaveProperty('snapshot');
  return connection;
}

/** Holds back the reply to the first read call until the returned function is called. */
function holdFirstRead(): () => void {
  const { promise, resolve } = Promise.withResolvers<string>();
  fake.replies.set(LIST_SESSIONS, () => promise);
  return () => {
    resolve('{"sessions": []}');
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function closed(paneId: string): string {
  const event = { type: 'block_closed', payload: { block_id: paneId } };
  const payload = { session_id: 'session:1', event };
  return `${JSON.stringify({ type: 'session_event', payload })}\n`;
}

function closedEvent(paneId: string) {
  return { event: { type: 'pane-closed', sessionId: 'session:1', paneId } };
}

describe('snapshot', () => {
  test('gives every pane of every session, with status and working folder where there is one', async () => {
    const claude = { program: 'claude-code', effectiveProgram: 'claude-code' };

    expect(await new Rex('/bin/rex', fake).readSnapshot()).toEqual([
      {
        sessionId: 'session:one',
        sessionLabel: 'agentdeck-throwaway',
        tabId: 'window:one',
        paneId: 'block:claude-done',
        records: [
          {
            id: '',
            state: 'done',
            ...claude,
            updatedAt: '2026-12-25T12:09:43.916804Z',
            ownerPid: 92622,
          },
        ],
        workingFolder: '/Users/me/scratch',
      },
      {
        sessionId: 'session:one',
        sessionLabel: 'agentdeck-throwaway',
        tabId: 'window:two',
        paneId: 'block:claude-blocked',
        records: [
          {
            id: '',
            state: 'blocked',
            kind: 'permission',
            message: 'approve Update: /Users/me/scratch/ed.txt',
            updatedAt: '2026-12-25T12:16:00.743879Z',
            ownerPid: 791,
            ...claude,
          },
        ],
        workingFolder: '/Users/me/scratch',
      },
      {
        sessionId: 'session:two',
        sessionLabel: 'agentdeck-throwaway-2',
        tabId: 'window:three',
        paneId: 'block:cargo',
        records: [
          {
            id: '',
            state: 'working',
            program: 'cargo',
            effectiveProgram: 'cargo',
            message: 'Compiling',
            updatedAt: '2026-12-25T12:16:20.699338Z',
            ownerPid: 21389,
          },
          {
            id: 'tests',
            state: 'blocked',
            effectiveProgram: 'cargo',
            title: 'Unit tests',
            updatedAt: '2026-12-25T12:16:20.702138Z',
            ownerPid: 21389,
          },
        ],
        workingFolder: '/Users/me/scratch',
      },
      {
        sessionId: 'session:two',
        sessionLabel: 'agentdeck-throwaway-2',
        paneId: 'block:unplaced',
        records: [],
      },
    ]);
  });

  test('makes only read calls, and looks up no folder for a pane without status', async () => {
    await new Rex('/bin/rex', fake).readSnapshot();

    expect(fake.commands.toSorted()).toEqual([
      'block call -s session:one -b block:claude-blocked process --autostart=false',
      'block call -s session:one -b block:claude-blocked program_status --autostart=false',
      'block call -s session:one -b block:claude-done process --autostart=false',
      'block call -s session:one -b block:claude-done program_status --autostart=false',
      'block call -s session:two -b block:cargo process --autostart=false',
      'block call -s session:two -b block:cargo program_status --autostart=false',
      'block call -s session:two -b block:unplaced program_status --autostart=false',
      'block ls -s session:one --json --autostart=false',
      'block ls -s session:two --json --autostart=false',
      'ls --json --autostart=false',
    ]);
    expect(fake.eventProcesses).toEqual([]);
  });

  test('does not ask a pane that is not a terminal for its status', async () => {
    const block = { block_id: 'block:tour', creator_name: 'com.superlogical.onboarding' };
    fake.replies.set('block ls -s session:one --json --autostart=false', () =>
      Promise.resolve(JSON.stringify({ blocks: [block] })),
    );

    const panes = await new Rex('/bin/rex', fake).readSnapshot();

    expect(panes[0]).toMatchObject({ paneId: 'block:tour', records: [] });
    expect(fake.commands.filter((command) => command.includes('block:tour'))).toEqual([]);
  });

  test('leaves the working folder out when Rex cannot tell the foreground program', async () => {
    fake.replies.set('block call -s session:two -b block:cargo process --autostart=false', () =>
      Promise.resolve('{"last_exit": null, "foreground": null}'),
    );

    const panes = await new Rex('/bin/rex', fake).readSnapshot();

    expect(panes.find(({ paneId }) => paneId === 'block:cargo')).not.toHaveProperty(
      'workingFolder',
    );
  });

  test.each([
    ['null', null],
    ['missing', undefined],
    ['unusable', { pid: 0 }],
  ])('names no owner for a record whose owner is %s', async (_case, owner) => {
    const records = [{ state: 'idle', updated_at: 'now', owner }];
    fake.replies.set(
      'block call -s session:two -b block:cargo program_status --autostart=false',
      () => Promise.resolve(JSON.stringify({ records })),
    );

    const status = await new Rex('/bin/rex', fake).readStatus('session:two', 'block:cargo');

    expect(status).toEqual([{ id: '', state: 'idle', updatedAt: 'now' }]);
  });

  test('understands null, which Rex may send for an empty list', async () => {
    fake.replies.set(LIST_SESSIONS, () => Promise.resolve('{"sessions": null}'));

    expect(await new Rex('/bin/rex', fake).readSnapshot()).toEqual([]);
  });
});

describe('a pane or session that no longer exists', () => {
  const notFound = () => Promise.reject(new ProgramFailure('block target not found', 3));
  const read = (paneId: string, method: string) =>
    `block call -s session:one -b ${paneId} ${method} --autostart=false`;

  test('is left out of the snapshot when it closes while the snapshot is being read', async () => {
    fake.replies.set(read('block:claude-done', 'program_status'), notFound);
    fake.replies.set('block ls -s session:two --json --autostart=false', notFound);
    connect();
    await settle();

    expect(reports).toMatchObject([{ snapshot: [{ paneId: 'block:claude-blocked' }] }]);
  });

  test('stays in the snapshot, without a folder, when it closes just before that is read', async () => {
    fake.replies.set(read('block:claude-done', 'process'), notFound);

    const [pane] = await new Rex('/bin/rex', fake).readSnapshot();

    expect(pane).toMatchObject({ paneId: 'block:claude-done' });
    expect(pane).not.toHaveProperty('workingFolder');
  });

  test('gives nothing when looked up, and the connection carries on', async () => {
    const connection = await connectAndSettle();
    fake.replies.set(read('block:gone', 'process'), notFound);
    fake.replies.set(read('block:gone', 'program_status'), notFound);
    fake.replies.set('block ls -s session:gone --json --autostart=false', notFound);

    expect(await connection.readWorkingFolder('session:one', 'block:gone')).toBeUndefined();
    expect(await connection.readStatus('session:one', 'block:gone')).toBeUndefined();
    expect(await connection.listPanes('session:gone')).toBeUndefined();
    expect(reports).toEqual([]);
  });
});

describe('looking things up while connected', () => {
  test('gives the label and panes of a session, and the status and folder of a pane', async () => {
    const connection = await connectAndSettle();

    expect(await connection.listPanes('session:two')).toEqual({
      sessionLabel: 'agentdeck-throwaway-2',
      panes: [
        { paneId: 'block:cargo', tabId: 'window:three', isTerminal: true },
        { paneId: 'block:unplaced', isTerminal: true },
      ],
    });
    expect(await connection.readStatus('session:one', 'block:claude-done')).toMatchObject([
      { state: 'done' },
    ]);
    expect(await connection.readWorkingFolder('session:one', 'block:claude-done')).toBe(
      '/Users/me/scratch',
    );
  });

  test('ends the connection when a look-up fails', async () => {
    const connection = await connectAndSettle();

    expect(await connection.readWorkingFolder('session:one', 'block:unknown')).toBeUndefined();
    expect(reports).toEqual([
      { disconnected: expect.stringMatching(/^reading from Rex failed: /) as string },
    ]);
    expect(fake.events.stopped).toBe(true);
  });

  test('gives nothing once the connection has ended', async () => {
    const connection = await connectAndSettle();
    const answer = connection.readWorkingFolder('session:one', 'block:claude-done');
    connection.stop();

    expect(await answer).toBeUndefined();
  });
});

describe('following', () => {
  test('starts exactly one event process, which never starts a Rex server', async () => {
    await connectAndSettle();
    fake.events.onOutput(recordedEvents);

    expect(fake.eventProcesses.map(({ command }) => command)).toEqual([
      'events --all --json --autostart=false',
    ]);
  });

  test('delivers the recorded events in order, without programs connecting', async () => {
    await connectAndSettle();
    fake.events.onOutput(recordedEvents);

    const agent = { state: 'working', program: 'claude-code', effectiveProgram: 'claude-code' };
    const pane = (number: number) => ({ sessionId: 'session:1', paneId: `block:${number}` });
    const status = (paneNumber: number, time: string, record: object) => ({
      type: 'status-changed',
      ...pane(paneNumber),
      record: {
        id: '',
        ...agent,
        ...record,
        updatedAt: `2026-12-25T11:${time}Z`,
        ownerPid: paneNumber === 1 ? 85403 : 86420,
      },
    });
    expect(reports).toEqual(
      [
        { type: 'status-removed', ...pane(1), recordIds: [''] },
        { type: 'other', name: 'program_resume_changed' },
        status(1, '22:03.735042', { state: 'idle' }),
        { type: 'other', name: 'title_changed' },
        { type: 'other', name: 'ports_changed' },
        status(1, '22:14.498639', {}),
        status(1, '22:15.772356', { message: 'Creating empty file spike-test.txt' }),
        status(1, '22:17.076021', { state: 'done' }),
        { type: 'other', name: 'process_changed' },
        { type: 'other', name: 'block_created' },
        { type: 'other', name: 'block_owner_changed' },
        { type: 'other', name: 'window_created' },
        { type: 'layout-changed', sessionId: 'session:1' },
        status(1, '22:42.526959', {
          state: 'blocked',
          kind: 'question',
          message: 'answer: Which colour do you want? (Red · Green · Blue)',
        }),
        status(2, '23:07.53006', {
          state: 'blocked',
          kind: 'permission',
          message: 'approve Write: /Users/me/scratch/note.txt',
        }),
        { type: 'other', name: 'active_window_changed' },
        { type: 'other', name: 'size_changed' },
        { type: 'pane-closed', ...pane(1) },
        { type: 'session-destroyed', sessionId: 'session:1' },
      ].map((event) => ({ event })),
    );
  });

  test('takes the record ID of a status change from beside the record', async () => {
    await connectAndSettle();
    const details = {
      id: 'task-1',
      record: { state: 'working', effective_app: 'claude-code', updated_at: 'now' },
    };
    const event = {
      type: 'block_event',
      payload: { block_id: 'block:1', name: 'program_status_changed', payload: details },
    };
    const line = { type: 'session_event', payload: { session_id: 'session:1', event } };
    fake.events.onOutput(`${JSON.stringify(line)}\n`);

    expect(reports).toMatchObject([
      { event: { record: { id: 'task-1', state: 'working', effectiveProgram: 'claude-code' } } },
    ]);
  });

  test('delivers a line that arrives in pieces once and whole', async () => {
    await connectAndSettle();
    const line = closed('block:1');
    fake.events.onOutput(line.slice(0, 40));
    expect(reports).toEqual([]);
    fake.events.onOutput(line.slice(40) + closed('block:2').slice(0, 10));

    expect(reports).toEqual([closedEvent('block:1')]);
  });

  test('skips a line that is not JSON with one warning and carries on', async () => {
    await connectAndSettle();
    fake.events.onOutput(`${closed('block:1')}{"type": oops\n${closed('block:2')}`);

    expect(reports).toEqual([
      closedEvent('block:1'),
      { warning: 'skipped a line from Rex that is not valid JSON' },
      closedEvent('block:2'),
    ]);
  });

  test.each([
    ['not an object', '42'],
    ['an event without its session', '{"type":"session_event","payload":{}}'],
    ['an event with a list for a payload', '{"type":"session_destroyed","payload":[]}'],
    [
      'a removal without IDs',
      '{"type":"session_event","payload":{"session_id":"s","event":{"type":"block_event",' +
        '"payload":{"block_id":"b","name":"program_status_removed","payload":{}}}}}',
    ],
  ])('delivers JSON it cannot read as an unreadable event: %s', async (_case, line) => {
    await connectAndSettle();
    fake.events.onOutput(`${line}\n${closed('block:2')}`);

    expect(reports).toEqual([
      { event: { type: 'other', name: 'unreadable' } },
      closedEvent('block:2'),
    ]);
  });

  test('starts the event process before reading, and holds events until after the snapshot', async () => {
    const answer = holdFirstRead();
    connect();
    expect(fake.commands).toEqual(['events --all --json --autostart=false', LIST_SESSIONS]);

    fake.events.onOutput(closed('block:1') + closed('block:2'));
    await settle();
    expect(reports).toEqual([]);

    answer();
    await settle();
    fake.events.onOutput(closed('block:3'));
    expect(reports).toEqual([
      { snapshot: [] },
      closedEvent('block:1'),
      closedEvent('block:2'),
      closedEvent('block:3'),
    ]);
  });
});

describe('losing the connection', () => {
  test.each(['exit code 0', 'exit code 1', 'SIGKILL'])(
    'reports the end of the event process once and then nothing more: %s',
    async (how) => {
      await connectAndSettle();
      fake.events.onEnd(`it ended with ${how}`);
      fake.events.onOutput(`${closed('block:1')}not JSON\n`);
      fake.events.onEnd('again');

      expect(reports).toEqual([
        { disconnected: `the Rex event stream stopped: it ended with ${how}` },
      ]);
    },
  );

  test('gives no snapshot when the event process ends while it is being read', async () => {
    const answer = holdFirstRead();
    connect();
    fake.events.onOutput(closed('block:1'));
    fake.events.onEnd('it ended with exit code 1');
    answer();
    await settle();

    expect(reports).toEqual([
      { disconnected: 'the Rex event stream stopped: it ended with exit code 1' },
    ]);
  });

  test.each([
    ['fails', () => Promise.reject(new Error('no Rex server is running'))],
    ['answers with something that is not JSON', () => Promise.resolve('Error: no')],
    ['answers with a session that has no label', () => Promise.resolve('{"sessions":[{}]}')],
    ['answers without the list', () => Promise.resolve('{}')],
  ])(
    'reports it once and stops the event process when a read call %s',
    async (_case, reply: () => Promise<string>) => {
      fake.replies.set(LIST_SESSIONS, reply);
      connect();
      fake.events.onOutput(closed('block:1'));
      await settle();
      expect(fake.events.stopped).toBe(true);
      fake.events.onOutput(closed('block:2'));
      fake.events.onEnd('it ended with SIGTERM');

      expect(reports).toEqual([
        { disconnected: expect.stringMatching(/^reading from Rex failed: /) as string },
      ]);
    },
  );

  test('gives every read call 5 seconds', async () => {
    await connectAndSettle();

    expect(fake.timeouts).toHaveLength(10);
    expect(new Set(fake.timeouts)).toEqual(new Set([5000]));
  });
});

describe('stopping', () => {
  test('ends the event process and delivers nothing afterwards', async () => {
    const connection = await connectAndSettle();
    connection.stop();
    expect(fake.events.stopped).toBe(true);
    fake.events.onOutput(`${closed('block:1')}not JSON\n`);
    fake.events.onEnd('it ended with SIGTERM');
    await settle();

    expect(reports).toEqual([]);
  });

  test('delivers neither the snapshot nor held events when stopped while reading', async () => {
    const answer = holdFirstRead();
    const connection = connect();
    fake.events.onOutput(closed('block:1'));
    connection.stop();
    answer();
    await settle();

    expect(reports).toEqual([]);
  });

  test('delivers no held event when stopped by the snapshot handler', async () => {
    const answer = holdFirstRead();
    const events: RexEvent[] = [];
    const connection = new Rex('/bin/rex', fake).connect({
      onSnapshot: () => {
        connection.stop();
      },
      onEvent: (event) => events.push(event),
      onWarning: () => undefined,
      onDisconnected: () => undefined,
    });
    fake.events.onOutput(closed('block:1'));
    answer();
    await settle();

    expect(fake.events.stopped).toBe(true);
    expect(events).toEqual([]);
  });
});
