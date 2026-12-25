/** How much of a limit on the use of Claude is used up. */
interface Limit {
  percent: number;
  /** The day, or the time if that is today, as Claude Code words it. */
  resets?: string;
}

/** What Claude Code says about the limits of the subscription. It leaves out those not in force. */
export interface Usage {
  session?: Limit;
  week?: Limit;
  fable?: Limit;
}

const TITLES: Record<keyof Usage, string> = {
  session: 'Current session',
  week: 'Current week (all models)',
  fable: 'Current week (Fable)',
};

/** Reads the answer to `/usage`. Undefined if there is no limit in it, as its wording may change. */
export function parseUsage(report: string): Usage | undefined {
  const usage: Usage = {};
  for (const line of report.split('\n')) {
    for (const [name, title] of Object.entries(TITLES)) {
      const limit = line.startsWith(`${title}: `) ? parseLimit(line) : undefined;
      if (limit !== undefined) {
        usage[name as keyof Usage] = limit;
      }
    }
  }
  return Object.keys(usage).length === 0 ? undefined : usage;
}

function parseLimit(line: string): Limit | undefined {
  const percent = /: (\d+)% used/.exec(line)?.[1];
  const resets = /resets (.+?)( at .+)?( \(.+\))?$/.exec(line)?.[1];
  return percent === undefined
    ? undefined
    : { percent: Number(percent), ...(resets !== undefined && { resets }) };
}
