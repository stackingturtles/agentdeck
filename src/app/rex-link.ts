import { AgentTracker } from '../agents/tracker.ts';
import type { Controller } from '../layout/controller.ts';
import type { Rex } from '../rex/adapter.ts';
import { RETRY_MS } from './retry.ts';

type Connection = ReturnType<Rex['connect']>;

/** A crashed agent must be gone within 5 seconds. */
const ORPHAN_CHECK_MS = 1000;

/** Keeps the controller up to date with what Rex reports, and reconnects when Rex goes away. */
export class RexLink {
  private readonly rex: Rex;
  private readonly controller: Controller;
  private readonly print: (line: string) => void;
  private connection: Connection | undefined;
  private retry: NodeJS.Timeout | undefined;
  private orphanCheck: NodeJS.Timeout | undefined;
  /** So that this is printed once, and not after every attempt. */
  private isKnownToBeAway = false;

  constructor(rex: Rex, controller: Controller, print: (line: string) => void) {
    this.rex = rex;
    this.controller = controller;
    this.print = print;
    this.connect();
  }

  stop(): void {
    clearTimeout(this.retry);
    clearInterval(this.orphanCheck);
    this.connection?.stop();
  }

  private connect(): void {
    const connection: Connection = this.rex.connect({
      onSnapshot: (panes) => {
        this.isKnownToBeAway = false;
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
        this.disconnected(reason);
      },
    });
    const tracker = new AgentTracker(connection, () => {
      // A look-up that was under way when the connection ended has nothing to say any more.
      if (this.connection === connection) {
        this.controller.update(tracker.agents);
      }
    });
    this.connection = connection;
    this.orphanCheck = setInterval(() => {
      tracker.discardOrphans();
    }, ORPHAN_CHECK_MS);
  }

  private disconnected(reason: string): void {
    clearInterval(this.orphanCheck);
    this.connection = undefined;
    this.controller.update(undefined);
    if (!this.isKnownToBeAway) {
      this.isKnownToBeAway = true;
      this.print(`Rex cannot be reached: ${reason}. Waiting for it.`);
    }
    this.retry = setTimeout(() => {
      this.connect();
    }, RETRY_MS);
  }
}
