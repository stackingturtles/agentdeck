import type { Controller } from '../layout/controller.ts';
import { parseUsage } from '../usage/usage.ts';

const REFRESH_MS = 5 * 60 * 1000;
/** Figures older than this many failed attempts are not shown any more. */
const MAX_FAILURES = 3;

/** Keeps the usage keys up to date. */
export class UsageLink {
  private readonly read: () => Promise<string>;
  private readonly controller: Pick<Controller, 'updateUsage'>;
  private readonly print: (line: string) => void;
  private failures = 0;
  private isStopped = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    read: () => Promise<string>,
    controller: Pick<Controller, 'updateUsage'>,
    print: (line: string) => void,
  ) {
    this.read = read;
    this.controller = controller;
    this.print = print;
    void this.refresh();
  }

  stop(): void {
    this.isStopped = true;
    clearTimeout(this.timer);
  }

  private async refresh(): Promise<void> {
    const usage = parseUsage(await this.read().catch(() => ''));
    if (this.isStopped) {
      return;
    }
    this.failures = usage === undefined ? this.failures + 1 : 0;
    if (usage !== undefined) {
      this.controller.updateUsage(usage);
    } else if (this.failures === MAX_FAILURES) {
      this.print('Claude Code gives no usage figures. The usage keys stay dark until it does.');
      this.controller.updateUsage(undefined);
    }
    this.timer = setTimeout(() => void this.refresh(), REFRESH_MS);
  }
}
