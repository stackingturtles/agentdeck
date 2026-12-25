import { openDeck, type Deck, type DeckLibrary } from '../deck/adapter.ts';
import type { Controller } from '../layout/controller.ts';

/** Connects the controller to the deck. */
export class DeckLink {
  private readonly library: DeckLibrary;
  private readonly controller: Controller;
  private readonly print: (line: string) => void;
  private readonly giveUp: () => void;
  private readonly opening: Promise<void>;
  private deck: Deck | undefined;

  constructor(
    library: DeckLibrary,
    controller: Controller,
    print: (line: string) => void,
    giveUp: () => void,
  ) {
    this.library = library;
    this.controller = controller;
    this.print = print;
    this.giveUp = giveUp;
    this.opening = this.open();
  }

  /** Hands the deck back. */
  async stop(): Promise<void> {
    await this.opening;
    await this.deck?.close();
  }

  private async open(): Promise<void> {
    const opened = await openDeck(
      {
        onKeyDown: (key) => {
          this.controller.press(key);
        },
        onLost: (reason) => {
          this.print(`Lost the Stream Deck: ${reason}.`);
          this.giveUp();
        },
      },
      this.library,
    );
    if (opened.result !== 'opened') {
      this.print(`Could not open a Stream Deck XL: ${opened.result}.`);
      this.giveUp();
      return;
    }
    this.deck = opened.deck;
    this.print(`Opened the ${opened.deck.model}.`);
    if (opened.warning === 'slow-encoder') {
      this.print('Warning: the fast image encoder is missing, so drawing keys will be slow.');
    }
    this.controller.attachDeck(opened.deck);
  }
}
