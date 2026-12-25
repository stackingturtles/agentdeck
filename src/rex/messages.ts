/** What Rex reports, in AgentDeck's terms, and the reading of Rex's JSON into it. */

/** One status report by a program in a pane. */
export interface StatusRecord {
  /** Empty for the program's main record; otherwise the ID of a task or subagent. */
  id: string;
  /** As Rex sent it. Rex may add states and kinds, so any text is possible. */
  state: string;
  kind?: string;
  program?: string;
  /** `program`, or the one inherited from a parent record. */
  effectiveProgram?: string;
  title?: string;
  message?: string;
  /** When Rex received the report. Two reports of the same state differ in this. */
  updatedAt: string;
  /** The process that made the report. Absent when Rex could not tell. */
  ownerPid?: number;
}

export interface Session {
  sessionId: string;
  sessionLabel: string;
}

export interface Pane extends Session {
  paneId: string;
  /** Absent when the pane is not placed in a tab. */
  tabId?: string;
  records: StatusRecord[];
  /** Of the pane's foreground program. Looked up only for panes that have records. */
  workingFolder?: string;
}

/** What it takes to show a pane. */
export interface PaneAddress {
  sessionId: string;
  tabId: string;
  paneId: string;
}

/** A pane as Rex lists it, before its status is read. */
export interface ListedPane {
  paneId: string;
  tabId?: string;
  isTerminal: boolean;
}

export type RexEvent =
  | { type: 'status-changed'; sessionId: string; paneId: string; record: StatusRecord }
  | { type: 'status-removed'; sessionId: string; paneId: string; recordIds: string[] }
  | { type: 'pane-closed'; sessionId: string; paneId: string }
  /** Panes were placed, moved, taken out of a tab, or focused. */
  | { type: 'layout-changed'; sessionId: string }
  | { type: 'session-destroyed'; sessionId: string }
  | { type: 'other'; name: string };

type Fields = Record<string, unknown>;

export function readSessions(json: string): Session[] {
  return list(fields(JSON.parse(json))['sessions']).map((session) => ({
    sessionId: text(session, 'session_id'),
    sessionLabel: text(session, 'label'),
  }));
}

export function readPanes(json: string): ListedPane[] {
  return list(fields(JSON.parse(json))['blocks']).map((pane) => ({
    paneId: text(pane, 'block_id'),
    isTerminal: pane['creator_name'] === 'com.superlogical.terminal',
    ...optionalText(pane, 'window_id', 'tabId'),
  }));
}

/** The IDs of the connected Rex apps on this Mac, in the order in which Rex lists them. */
export function readApps(json: string): string[] {
  return list(fields(JSON.parse(json))['clients'])
    .filter(({ info, principal }) => isFields(info) && info['kind'] === 'app' && isLocal(principal))
    .map((client) => text(client, 'client_id'));
}

export function readStatus(json: string): StatusRecord[] {
  return list(fields(JSON.parse(json))['records']).map(readRecord);
}

/** The foreground program's working folder. Rex leaves it out when it cannot tell. */
export function readForegroundFolder(json: string): string | undefined {
  const { foreground } = fields(JSON.parse(json));
  return isFields(foreground) ? optionalText(foreground, 'cwd', 'folder').folder : undefined;
}

/** Reads one line of `rex events --json`. Gives nothing if it is not valid JSON. */
export function readEvent(line: string): RexEvent | undefined {
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return undefined;
  }
  try {
    return readKnownEvent(event);
  } catch {
    // Newer Rex servers may send events we cannot read. Rex says to skip those.
    return { type: 'other', name: 'unreadable' };
  }
}

function readKnownEvent(event: unknown): RexEvent {
  const { type, payload } = fields(event);
  if (type === 'session_destroyed') {
    return { type: 'session-destroyed', sessionId: text(fields(payload), 'session_id') };
  }
  if (type === 'session_event') {
    const { event: inner } = fields(payload);
    return readSessionEvent(text(fields(payload), 'session_id'), fields(inner));
  }
  return { type: 'other', name: String(type) };
}

function readSessionEvent(sessionId: string, { type, payload }: Fields): RexEvent {
  if (type === 'block_closed') {
    return { type: 'pane-closed', sessionId, paneId: text(fields(payload), 'block_id') };
  }
  if (type === 'session_view_changed') {
    return { type: 'layout-changed', sessionId };
  }
  if (type === 'block_event') {
    const { name, payload: details } = fields(payload);
    return readPaneEvent(sessionId, text(fields(payload), 'block_id'), String(name), details);
  }
  return { type: 'other', name: String(type) };
}

function readPaneEvent(
  sessionId: string,
  paneId: string,
  name: string,
  details: unknown,
): RexEvent {
  switch (name) {
    case 'program_status_changed': {
      // The event carries the record's ID beside the record, not in it.
      const { id, record } = fields(details);
      return {
        type: 'status-changed',
        sessionId,
        paneId,
        record: readRecord({ ...fields(record), id }),
      };
    }
    case 'program_status_removed':
      return {
        type: 'status-removed',
        sessionId,
        paneId,
        recordIds: strings(fields(details)['ids']),
      };
    default:
      return { type: 'other', name };
  }
}

function readRecord(record: Fields): StatusRecord {
  return {
    id: optionalText(record, 'id', 'id').id ?? '',
    state: text(record, 'state'),
    ...optionalText(record, 'kind', 'kind'),
    ...optionalText(record, 'app', 'program'),
    ...optionalText(record, 'effective_app', 'effectiveProgram'),
    ...optionalText(record, 'title', 'title'),
    ...optionalText(record, 'msg', 'message'),
    updatedAt: text(record, 'updated_at'),
    ...ownerOf(record),
  };
}

function ownerOf({ owner }: Fields): Pick<StatusRecord, 'ownerPid'> {
  const pid = isFields(owner) ? owner['pid'] : undefined;
  return typeof pid === 'number' && pid > 0 ? { ownerPid: pid } : {};
}

/** Apps on other devices reach the server over the network. */
function isLocal(principal: unknown): boolean {
  return isFields(principal) && principal['transport'] === 'unix';
}

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fields(value: unknown): Fields {
  if (!isFields(value)) {
    throw new TypeError('Rex sent something other than the expected JSON object');
  }
  return value;
}

/** Rex sends null for an empty list in some replies. */
function list(value: unknown): Fields[] {
  return value === null ? [] : array(value).map(fields);
}

function strings(value: unknown): string[] {
  return array(value).filter((item) => typeof item === 'string');
}

function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError('Rex sent something other than the expected JSON list');
  }
  return value;
}

function text(from: Fields, name: string): string {
  const value = from[name];
  if (typeof value !== 'string') {
    throw new TypeError(`Rex sent no "${name}"`);
  }
  return value;
}

/** `{ [as]: value }`, or nothing when the field is missing or empty. */
function optionalText<Name extends string>(
  from: Fields,
  name: string,
  as: Name,
): Partial<Record<Name, string>> {
  const value = from[name];
  return typeof value === 'string' && value !== ''
    ? ({ [as]: value } as Partial<Record<Name, string>>)
    : {};
}
