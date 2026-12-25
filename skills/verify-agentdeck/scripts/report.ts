import { appendFileSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export const PROJECT = join(import.meta.dirname, '../../..');

/** Prints the results of a run, and keeps them with the other evidence in `reports/verify/`. */
export class Report {
  readonly folder: string;
  private failures = 0;
  private checks = 0;

  constructor(name: string) {
    const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
    this.folder = join(PROJECT, 'reports/verify', `${stamp}-${name}`);
    mkdirSync(this.folder, { recursive: true });
  }

  get hasFailed(): boolean {
    return this.failures > 0;
  }

  /** `ids` name the behaviours in the feature map. */
  check(ids: string, expectation: string, isMet: boolean, seen = ''): void {
    this.checks += 1;
    this.failures += isMet ? 0 : 1;
    const detail = isMet || seen === '' ? '' : `\n     seen: ${seen}`;
    this.print(`${isMet ? 'PASS' : 'FAIL'} [${ids}] ${expectation}${detail}`);
  }

  /** Checks something that takes a while to happen, and says how long it took. */
  async checkWithin(
    ids: string,
    expectation: string,
    milliseconds: number,
    isMet: () => boolean | Promise<boolean>,
    seen: () => string | Promise<string> = () => '',
  ): Promise<void> {
    const start = performance.now();
    const happened = await waitUntil(isMet, milliseconds);
    const took = ((performance.now() - start) / 1000).toFixed(1);
    const limit = `within ${milliseconds / 1000} s`;
    const timing = happened ? `${limit}: took ${took} s` : limit;
    this.check(ids, `${expectation} (${timing})`, happened, happened ? '' : await seen());
  }

  print(line: string): void {
    console.log(line);
    appendFileSync(join(this.folder, 'results.txt'), `${line}\n`);
  }

  /** Prints the totals and gives the exit code: 0 only if something was checked and all of it passed. */
  finish(): number {
    const passed = this.checks - this.failures;
    this.print(`\n${passed} passed, ${this.failures} failed`);
    console.log(`Evidence: ${relative(process.cwd(), this.folder)}`);
    return this.failures === 0 && this.checks > 0 ? 0 : 1;
  }
}

export async function waitUntil(
  isMet: () => boolean | Promise<boolean>,
  milliseconds: number,
): Promise<boolean> {
  const end = performance.now() + milliseconds;
  do {
    if (await isMet()) {
      return true;
    }
    await sleep(50);
  } while (performance.now() < end);
  return false;
}
