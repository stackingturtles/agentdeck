import { beforeEach, describe, expect, test } from 'vitest';
import { fitToKeys, type Agent } from '../../src/agents/model.ts';
import { AgentTracker } from '../../src/agents/tracker.ts';
import type { PaneReader } from '../../src/rex/adapter.ts';
import type { ListedPane, Pane, RexEvent, StatusRecord } from '../../src/rex/messages.ts';

const settle = () => new Promise((resolve) => setImmediate(resolve));

function record(state: string, more: Partial<StatusRecord> = {}): StatusRecord {
  return { id: '', state, effectiveProgram: 'claude-code', updatedAt: '10:00', ...more };
}

function task(id: string, state: string, more: Partial<StatusRecord> = {}): StatusRecord {
  return record(state, { id, ...more });
}

/** The ID of a subagent's record, in the form Claude Code gives it. */
const subagent = (number: number) => `a${String(number).padStart(16, '0')}`;

function pane(name: string, records: StatusRecord[], more: Partial<Pane> = {}): Pane {
  return {
    sessionId: 'session:1',
    sessionLabel: 'label',
    tabId: 'window:1',
    paneId: `block:${name}`,
    records,
    workingFolder: `/proj/${name}`,
    ...more,
  };
}

function without<Field extends keyof Pane>(from: Pane, field: Field): Omit<Pane, Field> {
  return Object.fromEntries(Object.entries(from).filter(([name]) => name !== field)) as Omit<
    Pane,
    Field
  >;
}

/** The ID of a process that is no longer there. */
const ENDED = 404;

/** What Rex would answer. It counts the questions. */
class FakeReader implements PaneReader {
  folders = new Map<string, string>();
  statuses = new Map<string, StatusRecord[]>();
  listings = new Map<string, { sessionLabel: string; panes: ListedPane[] }>();
  readonly calls: string[] = [];

  listPanes(sessionId: string) {
    this.calls.push(`list ${sessionId}`);
    return Promise.resolve(this.listings.get(sessionId));
  }

  readStatus(sessionId: string, paneId: string) {
    this.calls.push(`status ${sessionId} ${paneId}`);
    return Promise.resolve(this.statuses.get(paneId));
  }

  isRunning(pid: number) {
    return pid !== ENDED;
  }

  readWorkingFolder(sessionId: string, paneId: string) {
    this.calls.push(`folder ${sessionId} ${paneId}`);
    return Promise.resolve(this.folders.get(paneId));
  }
}

let reader: FakeReader;
let tracker: AgentTracker;
let changes: number;

beforeEach(() => {
  reader = new FakeReader();
  changes = 0;
  tracker = new AgentTracker(reader, () => {
    changes += 1;
  });
});

/** The only agent there is after a snapshot of this pane. */
function agentFrom(only: Pane): Agent | undefined {
  tracker.applySnapshot([only]);
  expect(tracker.agents.length).toBeLessThanOrEqual(1);
  return tracker.agents[0];
}

const projects = () => tracker.agents.map(({ project }) => project);

function changed(name: string, changedRecord: StatusRecord, sessionId = 'session:1'): RexEvent {
  return { type: 'status-changed', sessionId, paneId: `block:${name}`, record: changedRecord };
}

function listed(name: string, tabId = 'window:1'): ListedPane {
  return { paneId: `block:${name}`, tabId, isTerminal: true };
}

describe('which panes are agents', () => {
  test.each(['claude-code', 'codex'])('one whose main record is for %s', (effectiveProgram) => {
    expect(agentFrom(pane('a', [record('working', { effectiveProgram })]))).toEqual({
      sessionId: 'session:1',
      tabId: 'window:1',
      paneId: 'block:a',
      program: effectiveProgram,
      project: 'a',
      state: 'working',
      subagents: 0,
      reportedAt: '10:00',
    });
  });

  test('one with no main record but any task record for an agent program', () => {
    const records = [
      task('1', 'done', { effectiveProgram: 'cargo' }),
      task('2', 'done', { effectiveProgram: 'codex' }),
    ];

    expect(agentFrom(pane('a', records))?.program).toBe('codex');
  });

  test.each([
    ['no records', []],
    [
      'records for other programs only',
      [
        record('working', { effectiveProgram: 'cargo' }),
        task('1', 'working', { effectiveProgram: 'cargo' }),
      ],
    ],
    [
      'a main record for another program and a task for an agent program',
      [record('working', { effectiveProgram: 'cargo' }), task('1', 'working')],
    ],
    ['a record that names no program', [{ id: '', state: 'working', updatedAt: '10:00' }]],
  ])('not one with %s', (_case, records) => {
    expect(agentFrom(pane('a', records))).toBeUndefined();
  });

  test('not one that is not placed in a tab', () => {
    expect(agentFrom(without(pane('a', [record('working')]), 'tabId'))).toBeUndefined();
  });
});

describe('what an agent is doing', () => {
  test.each(['blocked', 'error', 'done', 'working', 'idle'])(
    'its state is that of its main record: %s',
    (state) => {
      expect(agentFrom(pane('a', [task('1', 'working'), record(state)]))?.state).toBe(state);
    },
  );

  test('it is idle with no main record, or with a state that is not known', () => {
    expect(agentFrom(pane('a', [task('1', 'blocked')]))?.state).toBe('idle');
    expect(agentFrom(pane('a', [record('pondering')]))?.state).toBe('idle');
  });

  test.each([
    ['permission', 'permission'],
    ['question', 'question'],
    ['auth', 'sign-in'],
    ['riddle', undefined],
    [undefined, undefined],
  ])('blocked with the kind %s is blocked on %s', (kind, blockedOn) => {
    const blocked = record('blocked', kind === undefined ? {} : { kind });

    expect(agentFrom(pane('a', [blocked]))?.blockedOn).toBe(blockedOn);
  });

  test('a kind says nothing about an agent that is not blocked', () => {
    const agent = agentFrom(pane('a', [record('working', { kind: 'permission' })]));

    expect(agent).not.toHaveProperty('blockedOn');
  });

  test('its subagents are those that are working or blocked', () => {
    const records = [
      record('working'),
      task('a0345cb721a08d4bb', 'working'),
      task('ade2480a70e8d7b7e', 'blocked'),
      task(subagent(3), 'done'),
      task(subagent(4), 'error'),
      task(subagent(5), 'idle'),
      task(subagent(6), 'pondering'),
    ];

    expect(agentFrom(pane('a', records))?.subagents).toBe(2);
  });

  test('its background shell commands are not subagents', () => {
    const shell = task('bydk1h5nl', 'working');
    const subagents = [1, 2, 3].map((number) => task(subagent(number), 'working'));

    expect(agentFrom(pane('a', [record('working'), ...subagents, shell]))?.subagents).toBe(3);
    expect(agentFrom(pane('a', [record('working'), shell]))?.subagents).toBe(0);
  });

  test.each([
    'a0345cb721a08d4b',
    'a0345cb721a08d4bb0',
    'A0345cb721a08d4bb',
    'a0345cb721a08d4bG',
    'b0345cb721a08d4bb',
    'x/a0345cb721a08d4bb',
  ])('a task with the ID %s is not a subagent', (id) => {
    expect(agentFrom(pane('a', [record('working'), task(id, 'working')]))?.subagents).toBe(0);
  });
});

describe('project name', () => {
  const agent = pane('a', [record('idle')]);

  test.each([
    ['/Users/x/proj/agentdeck', 'agentdeck'],
    ['/Users/x/proj/agentdeck/', 'agentdeck'],
    ['/', 'label'],
  ])('comes from the last part of the working folder: %s', (workingFolder, project) => {
    expect(agentFrom({ ...agent, workingFolder })?.project).toBe(project);
  });

  test('is the session label with no working folder, and "unknown" with neither', () => {
    const noFolder = without(agent, 'workingFolder');

    expect(agentFrom(noFolder)?.project).toBe('label');
    expect(agentFrom({ ...noFolder, sessionLabel: '' })?.project).toBe('unknown');
  });
});

describe('order', () => {
  const inFolder = (paneId: string, state: string, project: string) =>
    pane(paneId, [record(state)], { workingFolder: `/proj/${project}` });
  const paneIds = () => tracker.agents.map(({ paneId }) => paneId.replace('block:', ''));

  test('is by state, then project name ignoring case, then pane ID', () => {
    tracker.applySnapshot([
      inFolder('8', 'idle', 'alpha'),
      inFolder('7', 'working', 'beta'),
      inFolder('6', 'done', 'zeta'),
      inFolder('5', 'done', 'Yak'),
      inFolder('4', 'error', 'alpha'),
      inFolder('3', 'blocked', 'same'),
      inFolder('2', 'blocked', 'same'),
      inFolder('1', 'blocked', 'Zulu'),
      inFolder('0', 'blocked', 'alpha'),
    ]);

    expect(paneIds()).toEqual(['0', '2', '3', '1', '4', '5', '6', '7', '8']);
  });

  test('stays the same when an agent reports the same state again', () => {
    tracker.applySnapshot([inFolder('1', 'done', 'a'), inFolder('2', 'done', 'b')]);
    tracker.applyEvent(changed('2', record('done', { updatedAt: '10:01' })));
    expect(paneIds()).toEqual(['1', '2']);
    tracker.applyEvent(changed('1', record('done', { updatedAt: '10:02' })));

    expect(paneIds()).toEqual(['1', '2']);
  });
});

describe('status events', () => {
  test('a change replaces the record it is about and looks nothing up', () => {
    tracker.applySnapshot([pane('a', [record('working'), task(subagent(1), 'working')])]);
    expect(tracker.agents).toMatchObject([{ subagents: 1 }]);
    tracker.applyEvent(changed('a', task(subagent(1), 'done')));
    expect(tracker.agents).toMatchObject([{ state: 'working', subagents: 0 }]);
    const question = { kind: 'question', message: 'answer: why?', updatedAt: '10:01' };
    tracker.applyEvent(changed('a', record('blocked', question)));

    expect(tracker.agents).toMatchObject([
      { state: 'blocked', blockedOn: 'question', message: 'answer: why?', reportedAt: '10:01' },
    ]);
    expect(reader.calls).toEqual([]);
    expect(changes).toBe(3);
  });

  test.each(['claude-code', 'codex'])(
    'a change in an unknown pane adds a %s agent with one folder look-up',
    async (effectiveProgram) => {
      reader.listings.set('session:1', { sessionLabel: 'label', panes: [listed('new')] });
      reader.folders.set('block:new', '/proj/found');
      tracker.applySnapshot([]);
      tracker.applyEvent(changed('new', record('idle', { effectiveProgram })));
      tracker.applyEvent(changed('new', record('working', { effectiveProgram })));
      await settle();

      expect(tracker.agents).toEqual([
        {
          sessionId: 'session:1',
          tabId: 'window:1',
          paneId: 'block:new',
          program: effectiveProgram,
          project: 'found',
          state: 'working',
          subagents: 0,
          reportedAt: '10:00',
        },
      ]);
      expect(reader.calls.filter((call) => call.startsWith('folder'))).toEqual([
        'folder session:1 block:new',
      ]);
    },
  );

  test('an agent that starts in a pane that had none is looked up once', async () => {
    reader.folders.set('block:a', '/proj/found');
    tracker.applySnapshot([without(pane('a', []), 'workingFolder')]);
    expect(projects()).toEqual([]);
    tracker.applyEvent(changed('a', record('idle')));
    tracker.applyEvent(changed('a', record('working')));
    await settle();

    expect(projects()).toEqual(['found']);
    expect(reader.calls).toEqual(['folder session:1 block:a']);
  });

  test('a program that is not an agent is not looked up', async () => {
    tracker.applySnapshot([]);
    tracker.applyEvent(changed('new', record('working', { effectiveProgram: 'cargo' })));
    await settle();

    expect(tracker.agents).toEqual([]);
    expect(reader.calls.filter((call) => call.startsWith('folder'))).toEqual([]);
  });

  test('removing records removes them, and with the last one the agent', () => {
    const removed = (...recordIds: string[]): RexEvent => ({
      type: 'status-removed',
      sessionId: 'session:1',
      paneId: 'block:a',
      recordIds,
    });
    tracker.applySnapshot([
      pane('a', [record('working'), task(subagent(1), 'working'), task(subagent(2), 'working')]),
    ]);
    tracker.applyEvent(removed(subagent(1)));
    expect(tracker.agents).toMatchObject([{ state: 'working', subagents: 1 }]);
    tracker.applyEvent(removed(''));
    expect(tracker.agents).toMatchObject([{ state: 'idle', subagents: 1 }]);
    tracker.applyEvent(removed(subagent(2)));

    expect(tracker.agents).toEqual([]);
  });

  test('the next agent in the same pane gets its own folder, even if the last look-up is late', async () => {
    const late = Promise.withResolvers<string>();
    const answers = [late.promise, Promise.resolve('/proj/second')];
    reader.readWorkingFolder = () => answers.shift() ?? Promise.resolve(undefined);
    tracker.applySnapshot([pane('a', [])]);
    tracker.applyEvent(changed('a', record('idle')));
    tracker.applyEvent({
      type: 'status-removed',
      sessionId: 'session:1',
      paneId: 'block:a',
      recordIds: [''],
    });
    tracker.applyEvent(changed('a', record('idle')));
    await settle();
    late.resolve('/proj/first');
    await settle();

    expect(projects()).toEqual(['second']);
  });
});

describe('panes and sessions that go away', () => {
  beforeEach(() => {
    tracker.applySnapshot([
      pane('a', [record('idle')]),
      pane('b', [record('idle')]),
      pane('c', [record('idle')], { sessionId: 'session:2' }),
    ]);
  });

  test('a closed pane takes its agent with it', () => {
    tracker.applyEvent({ type: 'pane-closed', sessionId: 'session:1', paneId: 'block:a' });

    expect(projects()).toEqual(['b', 'c']);
  });

  test('a destroyed session takes all its agents with it', () => {
    tracker.applyEvent({ type: 'session-destroyed', sessionId: 'session:1' });

    expect(projects()).toEqual(['c']);
  });

  test('unknown ones, and events of other types, change nothing', async () => {
    const before = tracker.agents;
    const unknown = { sessionId: 'session:9', paneId: 'block:z' };
    tracker.applyEvent({ type: 'status-removed', ...unknown, recordIds: ['', '1'] });
    tracker.applyEvent({ type: 'pane-closed', ...unknown });
    tracker.applyEvent({ type: 'session-destroyed', sessionId: 'session:9' });
    tracker.applyEvent({ type: 'layout-changed', sessionId: 'session:9' });
    tracker.applyEvent({ type: 'other', name: 'title_changed' });
    await settle();

    expect(tracker.agents).toEqual(before);
  });

  test('a new snapshot replaces the whole list', () => {
    tracker.applySnapshot([pane('b', [record('done')]), pane('d', [record('idle')])]);

    expect(tracker.agents).toMatchObject([
      { project: 'b', state: 'done' },
      { project: 'd', state: 'idle' },
    ]);
  });
});

describe('reports of programs that have ended', () => {
  const orphan = (id: string) => record('working', { id, ownerPid: ENDED });

  test('do not make an agent, although Rex still gives them', () => {
    expect(agentFrom(pane('a', [record('working', { ownerPid: ENDED })]))).toBeUndefined();
    expect(agentFrom(pane('a', [record('working', { ownerPid: 1 })]))?.state).toBe('working');
  });

  test('are kept when Rex does not say whose they are', () => {
    tracker.applySnapshot([pane('a', [record('working')])]);
    tracker.discardOrphans();

    expect(projects()).toEqual(['a']);
  });

  test('are dropped one by one, and tell of a change only when there is one', () => {
    tracker.applySnapshot([pane('a', [record('working', { ownerPid: 1 })])]);
    tracker.applyEvent(changed('a', orphan(subagent(1))));
    expect(tracker.agents).toMatchObject([{ subagents: 1 }]);
    changes = 0;
    tracker.discardOrphans();
    expect(tracker.agents).toMatchObject([{ state: 'working', subagents: 0 }]);
    tracker.discardOrphans();

    expect(changes).toBe(1);
  });

  test('make room for the next agent in the pane, which gets its own folder', async () => {
    reader.folders.set('block:a', '/proj/second');
    tracker.applySnapshot([pane('a', [orphan('')])]);
    tracker.applyEvent(changed('a', record('idle', { ownerPid: 1 })));
    await settle();

    expect(tracker.agents).toMatchObject([{ project: 'second', state: 'idle' }]);
  });
});

describe('changes of layout', () => {
  test('an agent taken out of its tab is gone, and is back once it is in a tab again', async () => {
    tracker.applySnapshot([pane('a', [record('working')])]);
    reader.listings.set('session:1', {
      sessionLabel: 'label',
      panes: [{ paneId: 'block:a', isTerminal: true }],
    });
    tracker.applyEvent({ type: 'layout-changed', sessionId: 'session:1' });
    await settle();
    expect(tracker.agents).toEqual([]);

    reader.listings.set('session:1', { sessionLabel: 'label', panes: [listed('a', 'window:7')] });
    tracker.applyEvent({ type: 'layout-changed', sessionId: 'session:1' });
    await settle();

    expect(tracker.agents).toMatchObject([{ project: 'a', tabId: 'window:7' }]);
  });

  test('an agent moved to another session is found there', async () => {
    tracker.applySnapshot([pane('a', [record('working')])]);
    reader.listings.set('session:2', { sessionLabel: 'other', panes: [listed('a', 'window:2')] });
    tracker.applyEvent({ type: 'layout-changed', sessionId: 'session:2' });
    await settle();

    expect(tracker.agents).toMatchObject([{ sessionId: 'session:2', tabId: 'window:2' }]);
  });

  test('an unknown pane is asked for its status, if it is a terminal', async () => {
    tracker.applySnapshot([]);
    reader.listings.set('session:1', {
      sessionLabel: 'label',
      panes: [listed('a'), { paneId: 'block:tour', tabId: 'window:1', isTerminal: false }],
    });
    reader.statuses.set('block:a', [record('done')]);
    reader.folders.set('block:a', '/proj/found');
    tracker.applyEvent({ type: 'layout-changed', sessionId: 'session:1' });
    await settle();

    expect(tracker.agents).toMatchObject([{ project: 'found', state: 'done' }]);
    expect(reader.calls).toEqual([
      'list session:1',
      'status session:1 block:a',
      'folder session:1 block:a',
    ]);
  });

  test('an event that overtakes the answer about its pane wins', async () => {
    tracker.applySnapshot([]);
    reader.listings.set('session:1', { sessionLabel: 'label', panes: [listed('a')] });
    const answer = Promise.withResolvers<StatusRecord[]>();
    reader.readStatus = () => answer.promise;
    tracker.applyEvent({ type: 'layout-changed', sessionId: 'session:1' });
    await settle();
    tracker.applyEvent(changed('a', record('blocked')));
    answer.resolve([record('working')]);
    await settle();

    expect(tracker.agents).toMatchObject([{ state: 'blocked', tabId: 'window:1' }]);
  });

  test('many changes at once cause two listings: one under way, and one after the last', async () => {
    tracker.applySnapshot([pane('a', [record('working')])]);
    reader.listings.set('session:1', { sessionLabel: 'label', panes: [listed('a')] });
    for (let change = 0; change < 10; change += 1) {
      tracker.applyEvent({ type: 'layout-changed', sessionId: 'session:1' });
    }
    await settle();

    expect(reader.calls).toEqual(['list session:1', 'list session:1']);
  });
});

describe('agents that have a key', () => {
  const agents = (count: number) => {
    const name = (index: number) => String(index).padStart(2, '0');
    tracker.applySnapshot(
      Array.from({ length: count }, (_, index) => pane(name(index), [record('idle')])),
    );
    return tracker.agents;
  };

  test('are the first 21 in order, and the rest are counted', () => {
    const all = agents(30);

    expect(all).toHaveLength(30);
    expect(fitToKeys(all)).toEqual({ visible: all.slice(0, 21), overflow: 9 });
  });

  test('are all of them when they fit', () => {
    const all = agents(21);

    expect(fitToKeys(all)).toEqual({ visible: all, overflow: 0 });
    expect(fitToKeys([])).toEqual({ visible: [], overflow: 0 });
  });
});
