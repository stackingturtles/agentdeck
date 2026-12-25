import { isDeepStrictEqual } from 'node:util';
import type { Agent } from '../agents/model.ts';
import { approve, deny, stop, type PaneActions } from '../control/actions.ts';
import type { Deck } from '../deck/adapter.ts';
import { renderFace, type Control, type Face } from '../render/faces.ts';
import type { Rex } from '../rex/adapter.ts';
import type { Usage } from '../usage/usage.ts';
import {
  agentAt,
  controlAt,
  isLit,
  layOut,
  selectedAgent,
  type FeedbackPlace,
  type Outcome,
  type View,
} from './layout.ts';

export type Keys = Pick<Deck, 'draw' | 'setBrightness'>;

/** What the controller asks of Rex. */
export type RexActions = Pick<Rex, 'jumpTo'> & PaneActions;

const FEEDBACK_MS: Record<Outcome, number> = { ok: 300, failed: 1000, 'not-available': 1000 };

/** What the keys that act on the selected agent do. */
const ACTIONS = { APPROVE: approve, DENY: deny, STOP: stop };

type Action = keyof typeof ACTIONS;

/** In the order in which presses of BRIGHT go through them, in percent. */
const BRIGHTNESS_LEVELS = [70, 40, 15, 100] as const;

/** After an answer, so that a quick second press cannot answer a next prompt that nobody has seen. */
const ANSWER_PAUSE_MS = 1000;

/** How long an agent gets to react to what was sent to it. */
const REACTION_MS = 5000;

function isAction(control: Control): control is Action {
  return control in ACTIONS;
}

/** Decides what the keys show and what pressing them does. */
export class Controller {
  private readonly rex: RexActions;
  private readonly print: (line: string) => void;
  private readonly feedback = new Map<FeedbackPlace, Outcome>();
  private readonly feedbackTimers = new Map<FeedbackPlace, NodeJS.Timeout>();
  private brightness: number = BRIGHTNESS_LEVELS[0];
  private agents: Agent[] | undefined;
  private usage: Usage | undefined;
  /** By pane, so that it stays with the agent when the order changes or Rex is away. */
  private selectedPaneId: string | undefined;
  /** From a press of APPROVE, DENY or STOP until its result is known. Nothing is sent meanwhile. */
  private isActing = false;
  /** From the sending of an answer. APPROVE and DENY are ignored meanwhile. */
  private isAnswerPaused = false;
  /** Called after every update from Rex. */
  private onUpdate: () => void = () => undefined;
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
    this.onUpdate();
  }

  /** Takes in the use of Claude, or undefined if it is not known. */
  updateUsage(usage: Usage | undefined): void {
    this.usage = usage;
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
    if (isAction(control)) {
      void this.act(control);
    } else if (!isLit(control, this.view())) {
      this.showFeedback(control, 'not-available');
    } else if (control === 'NEXT') {
      this.selectNextBlocked();
    } else {
      this.changeBrightness();
    }
  }

  private changeBrightness(): void {
    const next = BRIGHTNESS_LEVELS.findIndex((level) => level === this.brightness) + 1;
    this.brightness = BRIGHTNESS_LEVELS[next] ?? BRIGHTNESS_LEVELS[0];
    this.deck?.setBrightness(this.brightness);
    this.refresh();
  }

  /** Does what a control says to the selected agent, shows how it went and prints it. */
  private async act(control: Action): Promise<void> {
    if (this.isAnswerPaused && control !== 'STOP') {
      return;
    }
    const agent = selectedAgent(this.view());
    if (agent === undefined || this.isActing || !isLit(control, this.view())) {
      this.showFeedback(control, 'not-available');
      this.report(control, agent, 'not available');
      return;
    }
    this.isActing = true;
    this.report(control, agent, await this.carryOut(control, agent));
    this.isActing = false;
  }

  /** Gives the outcome to print. */
  private async carryOut(control: Action, agent: Agent): Promise<string> {
    const answer = await ACTIONS[control](this.rex, agent, () => {
      this.pauseAnswers();
    });
    switch (answer.result) {
      case 'unrecognised':
        if (this.selectedPaneId !== agent.paneId) {
          // The user has gone on to another agent, and Rex must stay with that one.
          this.showFeedback(control, 'not-available');
          return 'not available';
        }
        return (await this.jump(agent, control)) ? 'jumped' : 'failed';
      case 'not-available':
        this.showFeedback(control, 'not-available');
        return 'not available';
      case 'failed':
        this.showFeedback(control, 'failed');
        return `failed (${answer.reason})`;
      case 'sent': {
        const hasWorked = await this.waitFor(agent, answer.hasWorked);
        this.showFeedback(control, hasWorked ? 'ok' : 'failed');
        return hasWorked ? 'sent' : 'failed (sent, but the agent did not react within 5 seconds)';
      }
    }
  }

  private pauseAnswers(): void {
    this.isAnswerPaused = true;
    for (const control of ['APPROVE', 'DENY'] as const) {
      this.endFeedback(control);
    }
    this.refresh();
    setTimeout(() => {
      this.isAnswerPaused = false;
      this.refresh();
    }, ANSWER_PAUSE_MS);
  }

  /** Whether what Rex reports about the agent meets the condition within the reaction time. */
  private waitFor(
    { paneId }: Agent,
    condition: (now: Agent | undefined) => boolean,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        finish(false);
      }, REACTION_MS);
      const finish = (isMet: boolean) => {
        clearTimeout(timer);
        this.onUpdate = () => undefined;
        resolve(isMet);
      };
      this.onUpdate = () => {
        // While Rex cannot be reached, nothing is known about the agent.
        if (this.agents && condition(this.agents.find((agent) => agent.paneId === paneId))) {
          finish(true);
        }
      };
      this.onUpdate();
    });
  }

  private report(control: Control, agent: Agent | undefined, outcome: string): void {
    if (agent !== undefined) {
      this.print(`${control} ${agent.project} ${agent.paneId}: ${outcome}`);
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

  /** Gives whether it worked. */
  private async jump(agent: Agent, place: FeedbackPlace): Promise<boolean> {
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
      this.showFeedback(place, 'failed');
    }
    return failure === undefined;
  }

  private showFeedback(place: FeedbackPlace, outcome: Outcome): void {
    this.endFeedback(place);
    this.feedback.set(place, outcome);
    this.feedbackTimers.set(
      place,
      setTimeout(() => {
        this.endFeedback(place);
        this.refresh();
      }, FEEDBACK_MS[outcome]),
    );
    this.refresh();
  }

  private endFeedback(place: FeedbackPlace): void {
    clearTimeout(this.feedbackTimers.get(place));
    this.feedback.delete(place);
  }

  private view(): View {
    return {
      agents: this.agents,
      usage: this.usage,
      selectedPaneId: this.selectedPaneId,
      brightness: this.brightness,
      isAnswerPaused: this.isAnswerPaused,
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
