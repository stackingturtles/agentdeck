import { AgentTracker } from '../agents/tracker.ts';
import type { Controller } from '../layout/controller.ts';
import type { Rex } from '../rex/adapter.ts';

type Connection = ReturnType<Rex['connect']>;

/** Keeps the controller up to date with what Rex reports. */
export class RexLink {
  private readonly rex: Rex;
  private readonly controller: Controller;
  private readonly print: (line: string) => void;
  private readonly connection: Connection;

  constructor(rex: Rex, controller: Controller, print: (line: string) => void) {
    this.rex = rex;
    this.controller = controller;
    this.print = print;
    this.connection = this.connect();
  }

  stop(): void {
    this.connection.stop();
  }

  private connect(): Connection {
    const connection: Connection = this.rex.connect({
      onSnapshot: (panes) => {
        tracker.applySnapshot(panes);
        const { length } = tracker.agents;
        this.print(`Connected to Rex with ${length} ${length === 1 ? 'agent' : 'agents'}.`);
      },
      onEvent: (event) => {
        tracker.applyEvent(event);
      },
      onWarning: (message) => {
        this.print(`Warning: ${message}.`);
      },
      onDisconnected: (reason) => {
        this.controller.update(undefined);
        this.print(`Rex cannot be reached: ${reason}.`);
      },
    });
    const tracker = new AgentTracker(connection, () => {
      this.controller.update(tracker.agents);
    });
    return connection;
  }
}
