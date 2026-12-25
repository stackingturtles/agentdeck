import type { PaneReader } from '../rex/adapter.ts';
import type { ListedPane, Pane, RexEvent, StatusRecord } from '../rex/messages.ts';
import { agentProgram, compareByNeed, toAgent, type Agent, type PaneFacts } from './model.ts';

interface TrackedPane {
  sessionId: string;
  paneId: string;
  tabId: string | undefined;
  records: Map<string, StatusRecord>;
  /** Absent until looked up. A lookup that is replaced by a newer one changes nothing. */
  folder?: FolderLookup | undefined;
}

interface FolderLookup {
  isDone: boolean;
  path?: string | undefined;
}

/** Keeps the list of agents from a snapshot and the events after it. */
export class AgentTracker {
  private readonly reader: PaneReader;
  private readonly onChange: () => void;
  private readonly panes = new Map<string, TrackedPane>();
  private readonly sessionLabels = new Map<string, string>();
  /** Sessions whose panes are being listed, and whether that must be done again. */
  private readonly listing = new Map<string, boolean>();

  /** `onChange` is called after every change, including the results of lookups. */
  constructor(reader: PaneReader, onChange: () => void) {
    this.reader = reader;
    this.onChange = onChange;
  }

  /** In needs-you order. An agent appears once its project name is known. */
  get agents(): Agent[] {
    return [...this.panes.values()]
      .filter(({ folder }) => folder?.isDone)
      .map((pane) => toAgent(this.factsOf(pane)))
      .filter((agent) => agent !== undefined)
      .sort(compareByNeed);
  }

  applySnapshot(panes: Pane[]): void {
    this.panes.clear();
    for (const { sessionId, sessionLabel, paneId, tabId, records, workingFolder } of panes) {
      this.sessionLabels.set(sessionId, sessionLabel);
      const pane = this.addPane(sessionId, paneId, tabId, records);
      if (records.length > 0) {
        pane.folder = { isDone: true, path: workingFolder };
      }
    }
    this.removeOrphans();
    this.onChange();
  }

  /**
   * Drops the reports of programs that have ended, which Rex keeps when a program crashes. Rex
   * sends no event about that, so this must be called regularly.
   */
  discardOrphans(): void {
    if (this.removeOrphans()) {
      this.onChange();
    }
  }

  applyEvent(event: RexEvent): void {
    switch (event.type) {
      case 'status-changed':
        this.changeStatus(event.sessionId, event.paneId, event.record);
        break;
      case 'status-removed':
        this.removeStatus(event.paneId, event.recordIds);
        break;
      case 'pane-closed':
        this.panes.delete(event.paneId);
        break;
      case 'session-destroyed':
        this.removeSession(event.sessionId);
        break;
      case 'layout-changed':
        void this.listPanes(event.sessionId);
        return;
      case 'other':
        return;
    }
    this.onChange();
  }

  private changeStatus(sessionId: string, paneId: string, record: StatusRecord): void {
    const known = this.panes.get(paneId);
    const pane = known ?? this.addPane(sessionId, paneId, undefined, []);
    pane.records.set(record.id, record);
    this.lookUpFolder(pane);
    if (known === undefined) {
      // The event does not say whether the pane is in a tab.
      void this.listPanes(sessionId);
    }
  }

  private removeStatus(paneId: string, recordIds: string[]): void {
    const pane = this.panes.get(paneId);
    for (const id of recordIds) {
      pane?.records.delete(id);
    }
    if (pane?.records.size === 0) {
      // The next agent in this pane may work somewhere else.
      pane.folder = undefined;
    }
  }

  /** Gives whether there were any. */
  private removeOrphans(): boolean {
    let isChanged = false;
    for (const { paneId, records } of this.panes.values()) {
      const orphans = [...records.values()].filter((record) => this.isOrphan(record));
      if (orphans.length > 0) {
        this.removeStatus(
          paneId,
          orphans.map(({ id }) => id),
        );
        isChanged = true;
      }
    }
    return isChanged;
  }

  private isOrphan({ ownerPid }: StatusRecord): boolean {
    return ownerPid !== undefined && !this.reader.isRunning(ownerPid);
  }

  private removeSession(sessionId: string): void {
    for (const pane of this.panes.values()) {
      if (pane.sessionId === sessionId) {
        this.panes.delete(pane.paneId);
      }
    }
  }

  private addPane(
    sessionId: string,
    paneId: string,
    tabId: string | undefined,
    records: StatusRecord[],
  ): TrackedPane {
    const pane = {
      sessionId,
      paneId,
      tabId,
      records: new Map(records.map((record) => [record.id, record])),
    };
    this.panes.set(paneId, pane);
    return pane;
  }

  private lookUpFolder(pane: TrackedPane): void {
    if (pane.folder !== undefined || agentProgram([...pane.records.values()]) === undefined) {
      return;
    }
    const lookup: FolderLookup = { isDone: false };
    pane.folder = lookup;
    void this.reader.readWorkingFolder(pane.sessionId, pane.paneId).then((path) => {
      lookup.path = path;
      lookup.isDone = true;
      this.onChange();
    });
  }

  /** Finds out which tab each pane is in. One listing at a time, and always a last one. */
  private async listPanes(sessionId: string): Promise<void> {
    const isRunning = this.listing.has(sessionId);
    this.listing.set(sessionId, isRunning);
    if (isRunning) {
      return;
    }
    do {
      this.listing.set(sessionId, false);
      const listed = await this.reader.listPanes(sessionId);
      if (listed !== undefined) {
        this.sessionLabels.set(sessionId, listed.sessionLabel);
        await Promise.all(listed.panes.map((pane) => this.placePane(sessionId, pane)));
        this.onChange();
      }
    } while (this.listing.get(sessionId) === true);
    this.listing.delete(sessionId);
  }

  private async placePane(sessionId: string, listed: ListedPane): Promise<void> {
    const known = this.panes.get(listed.paneId);
    if (known !== undefined) {
      known.sessionId = sessionId;
      known.tabId = listed.tabId;
      return;
    }
    // Either new, or moved here from another session with an agent that has nothing new to say.
    const records = listed.isTerminal
      ? await this.reader.readStatus(sessionId, listed.paneId)
      : undefined;
    if (records !== undefined && !this.panes.has(listed.paneId)) {
      this.lookUpFolder(this.addPane(sessionId, listed.paneId, listed.tabId, records));
    }
  }

  private factsOf(pane: TrackedPane): PaneFacts {
    return {
      sessionId: pane.sessionId,
      paneId: pane.paneId,
      sessionLabel: this.sessionLabels.get(pane.sessionId),
      tabId: pane.tabId,
      workingFolder: pane.folder?.path,
      records: [...pane.records.values()],
    };
  }
}
