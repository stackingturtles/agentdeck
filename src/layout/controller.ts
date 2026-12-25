import { isDeepStrictEqual } from 'node:util';
import type { Agent } from '../agents/model.ts';
import type { Deck } from '../deck/adapter.ts';
import { renderFace, type Control, type Face } from '../render/faces.ts';
import { controlAt, isLit, layOut, type Outcome, type View } from './layout.ts';

export type Keys = Pick<Deck, 'draw' | 'setBrightness'>;

const NOTICE_MS = 1000;

/** Decides what the keys show and what pressing them does. */
export class Controller {
  private readonly feedback = new Map<Control, Outcome>();
  private readonly feedbackTimers = new Map<Control, NodeJS.Timeout>();
  private brightness = 70;
  private agents: Agent[] | undefined;
  /** False until the first news from Rex, so that the keys are not drawn twice at the start. */
  private hasNews = false;
  private deck: Keys | undefined;
  /** What the deck shows, by key number. Empty when nothing is known about it. */
  private shown: Face[] = [];

  /** Starts using a deck that has just been opened. */
  attachDeck(deck: Keys): void {
    this.deck = deck;
    this.shown = [];
    deck.setBrightness(this.brightness);
    this.refresh();
  }

  /** Takes in the current agents, in needs-you order, or undefined if Rex cannot be reached. */
  update(agents: Agent[] | undefined): void {
    this.agents = agents;
    this.hasNews = true;
    this.refresh();
  }

  press(key: number): void {
    const control = controlAt(key);
    if (control !== undefined) {
      this.pressControl(control);
    }
  }

  private pressControl(control: Control): void {
    if (!isLit(control, this.view())) {
      this.showFeedback(control, 'not-available', NOTICE_MS);
    }
  }

  private showFeedback(control: Control, outcome: Outcome, durationMs: number): void {
    clearTimeout(this.feedbackTimers.get(control));
    this.feedback.set(control, outcome);
    this.feedbackTimers.set(
      control,
      setTimeout(() => {
        this.feedback.delete(control);
        this.refresh();
      }, durationMs),
    );
    this.refresh();
  }

  private view(): View {
    return { agents: this.agents, brightness: this.brightness, feedback: this.feedback };
  }

  /** Draws the keys whose face has changed. */
  private refresh(): void {
    if (this.deck === undefined || !this.hasNews) {
      return;
    }
    const faces = layOut(this.view());
    for (const [key, face] of faces.entries()) {
      if (!isDeepStrictEqual(face, this.shown[key])) {
        this.deck.draw(key, renderFace(face));
      }
    }
    this.shown = faces;
  }
}
