import { isDeepStrictEqual } from 'node:util';
import type { Agent } from '../agents/model.ts';
import type { Deck } from '../deck/adapter.ts';
import { renderFace, type Control, type Face } from '../render/faces.ts';
import type { Rex } from '../rex/adapter.ts';
import {
  agentAt,
  controlAt,
  isLit,
  layOut,
  type FeedbackPlace,
  type Outcome,
  type View,
} from './layout.ts';

export type Keys = Pick<Deck, 'draw' | 'setBrightness'>;

/** What the controller asks of Rex. */
export type RexActions = Pick<Rex, 'jumpTo'>;

const NOTICE_MS = 1000;

/** Decides what the keys show and what pressing them does. */
export class Controller {
  private readonly rex: RexActions;
  private readonly print: (line: string) => void;
  private readonly feedback = new Map<FeedbackPlace, Outcome>();
  private readonly feedbackTimers = new Map<FeedbackPlace, NodeJS.Timeout>();
  private brightness = 70;
  private agents: Agent[] | undefined;
  /** By pane, so that it stays with the agent when the order changes or Rex is away. */
  private selectedPaneId: string | undefined;
  private lastJump: Promise<unknown> = Promise.resolve();
  /** False until the first news from Rex, so that the keys are not drawn twice at the start. */
  private hasNews = false;
  private deck: Keys | undefined;
  /** What the deck shows, by key number. Empty when nothing is known about it. */
  private shown: Face[] = [];

  constructor(rex: RexActions, print: (line: string) => void) {
    this.rex = rex;
    this.print = print;
  }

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
    if (agents?.every(({ paneId }) => paneId !== this.selectedPaneId)) {
      this.selectedPaneId = undefined;
    }
    this.hasNews = true;
    this.refresh();
  }

  press(key: number): void {
    const control = controlAt(key);
    const agent = agentAt(key, this.view());
    if (control !== undefined) {
      this.pressControl(control);
    } else if (agent !== undefined) {
      this.select(agent, agent.paneId);
    }
  }

  private pressControl(control: Control): void {
    if (!isLit(control, this.view())) {
      this.showFeedback(control, 'not-available', NOTICE_MS);
    } else if (control === 'NEXT') {
      this.selectNextBlocked();
    }
  }

  /** Goes through the blocked agents in order, and from the last one back to the first. */
  private selectNextBlocked(): void {
    const blocked = (this.agents ?? []).filter(({ state }) => state === 'blocked');
    const current = blocked.findIndex(({ paneId }) => paneId === this.selectedPaneId);
    const next = blocked[(current + 1) % blocked.length];
    if (next !== undefined) {
      this.select(next, 'NEXT');
    }
  }

  /** Selects an agent and shows it in Rex. If that fails, `place` says so. */
  private select(agent: Agent, place: FeedbackPlace): void {
    this.selectedPaneId = agent.paneId;
    this.refresh();
    void this.jump(agent, place);
  }

  private async jump(agent: Agent, place: FeedbackPlace): Promise<void> {
    // One at a time, so that after quick presses Rex ends up at the last one.
    const jump = this.lastJump.then(() => this.rex.jumpTo(agent));
    this.lastJump = jump;
    const { apps, failure } = await jump;
    if (apps > 1) {
      this.print(`Warning: ${apps} Rex apps are connected. Using the first one.`);
    }
    if (failure !== undefined) {
      this.print(
        `Could not show the pane in Rex: ${failure.step} failed (${failure.reason}). ` +
          'Remote Control must be on in the Rex app.',
      );
      this.showFeedback(place, 'failed', NOTICE_MS);
    }
  }

  private showFeedback(place: FeedbackPlace, outcome: Outcome, durationMs: number): void {
    clearTimeout(this.feedbackTimers.get(place));
    this.feedback.set(place, outcome);
    this.feedbackTimers.set(
      place,
      setTimeout(() => {
        this.feedback.delete(place);
        this.refresh();
      }, durationMs),
    );
    this.refresh();
  }

  private view(): View {
    return {
      agents: this.agents,
      selectedPaneId: this.selectedPaneId,
      brightness: this.brightness,
      feedback: this.feedback,
    };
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
