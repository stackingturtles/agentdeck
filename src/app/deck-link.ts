import { openDeck, type Deck, type DeckLibrary } from '../deck/adapter.ts';
import type { Controller } from '../layout/controller.ts';
import { RETRY_MS } from './retry.ts';

const NOT_FOUND = 'No Stream Deck XL was found. Waiting for one.';
const IN_USE =
  'The Stream Deck is in use by another program, most likely the Elgato Stream Deck app. ' +
  'Quit it to let AgentDeck take over.';

/** Connects the controller to the deck, waits for one if needed, and gets over losing it. */
export class DeckLink {
  private readonly library: DeckLibrary;
  private readonly controller: Controller;
  private readonly print: (line: string) => void;
  private opening: Promise<void>;
  private deck: Deck | undefined;
  private retry: NodeJS.Timeout | undefined;
  private isStopped = false;
  /** So that each of these is printed once, and not after every attempt. */
  private readonly knownProblems = new Set<string>();
  private hasWarnedOfSlowEncoder = false;

  constructor(library: DeckLibrary, controller: Controller, print: (line: string) => void) {
    this.library = library;
    this.controller = controller;
    this.print = print;
    this.opening = this.open();
  }

  /** Hands the deck back. */
  async stop(): Promise<void> {
    this.isStopped = true;
    clearTimeout(this.retry);
    await this.opening;
    await this.deck?.close();
  }

  private async open(): Promise<void> {
    const handlers = {
      onKeyDown: (key: number) => {
        this.controller.press(key);
      },
      onLost: (reason: string) => {
        this.lost(reason);
      },
    };
    const opened = await openDeck(handlers, this.library);
    switch (opened.result) {
      case 'opened':
        this.use(opened.deck, opened.warning === 'slow-encoder');
        break;
      case 'not-found':
        this.waitFor(NOT_FOUND);
        break;
      case 'in-use':
        this.waitFor(IN_USE);
        break;
      case 'failed':
        this.waitFor(`Could not open the Stream Deck: ${opened.message}. Trying again.`);
        break;
    }
  }

  private use(deck: Deck, isSlow: boolean): void {
    this.deck = deck;
    this.knownProblems.clear();
    this.print(`Opened the ${deck.model}.`);
    if (isSlow && !this.hasWarnedOfSlowEncoder) {
      this.hasWarnedOfSlowEncoder = true;
      this.print('Warning: the fast image encoder is missing, so drawing keys will be slow.');
    }
    this.controller.attachDeck(deck);
  }

  private lost(reason: string): void {
    this.print(`Lost the Stream Deck: ${reason}. Waiting for it to come back.`);
    // Frees it to be opened again. An unplugged deck may never answer, so this does not wait.
    void this.deck?.close();
    this.deck = undefined;
    // Not news after this.
    this.knownProblems.add(NOT_FOUND);
    this.openLater();
  }

  private waitFor(problem: string): void {
    if (!this.knownProblems.has(problem)) {
      this.knownProblems.add(problem);
      this.print(problem);
    }
    this.openLater();
  }

  private openLater(): void {
    if (!this.isStopped) {
      this.retry = setTimeout(() => {
        this.opening = this.open();
      }, RETRY_MS);
    }
  }
}
