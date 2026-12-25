/** Joins the function inventory to Istanbul coverage and applies the CRAP formula and gate. */
import type { FunctionInfo, SourceAnalysis } from './analyze.ts';

export const LIMIT = 30;

/** The measurement cannot be trusted, so no score may be claimed. */
export class MeasurementError extends Error {}

interface Location {
  start: { line: number; column: number };
}

/** The part of Istanbul's per-file coverage that is used here. */
export interface FileCoverage {
  fnMap: Record<string, { loc: Location }>;
  f: Record<string, number>;
  branchMap: Record<string, { loc: Location }>;
  b: Record<string, number[]>;
}

export interface ScoredFunction {
  id: string;
  file: string;
  name: string;
  kind: string;
  line: number;
  endLine: number;
  complexity: number;
  basis: 'branch-outcomes' | 'function-hit-fallback';
  covered: number;
  total: number;
  coverage: number;
  crap: number;
}

/**
 * CRAP = C² × (1 − v)³ + C. Takes counts, not a fraction: with 1 − 0.8 in floating point, a
 * function at exactly 30 would come out just below 30 and pass.
 */
export function crapScore(complexity: number, covered: number, total: number): number {
  const valid =
    Number.isInteger(complexity) &&
    Number.isInteger(covered) &&
    Number.isInteger(total) &&
    complexity >= 1 &&
    total >= 1 &&
    covered >= 0 &&
    covered <= total;
  if (!valid) {
    throw new MeasurementError(`Invalid counts: C=${complexity}, covered ${covered} of ${total}`);
  }
  return (complexity ** 2 * (total - covered) ** 3) / total ** 3 + complexity;
}

export function failing(functions: readonly ScoredFunction[]): ScoredFunction[] {
  return functions.filter(({ crap }) => !(crap < LIMIT));
}

/** Scores every function, highest first, or throws listing everything that could not be matched. */
export function scoreAll(
  sources: readonly SourceAnalysis[],
  coverage: Readonly<Record<string, FileCoverage>>,
): ScoredFunction[] {
  const problems: string[] = [];
  const scored: ScoredFunction[] = [];
  const known = new Set(sources.map(({ file }) => file));
  for (const file of Object.keys(coverage)) {
    if (!known.has(file)) problems.push(`${file}: covered, but not in the source inventory`);
  }
  for (const source of sources) {
    problems.push(...source.problems);
    if (source.functions.length === 0) continue;
    const data = coverage[source.file];
    if (data) scored.push(...scoreFile(source, data, problems));
    else problems.push(`${source.file}: no coverage data`);
  }
  if (sources.every(({ functions }) => functions.length === 0)) {
    problems.push('No production functions found');
  }
  if (problems.length > 0) throw new MeasurementError(problems.join('\n'));
  return scored.sort((a, b) => b.crap - a.crap || (a.id < b.id ? -1 : 1));
}

function scoreFile(source: SourceAnalysis, data: FileCoverage, problems: string[]) {
  const hits = new Map<FunctionInfo, number[]>();
  const branches = new Map<FunctionInfo, number[]>();
  const offsetOf = ({ start }: Location) => source.offset(start.line, start.column);

  for (const [key, { loc }] of Object.entries(data.fnMap)) {
    const offset = offsetOf(loc);
    const owner = source.functions.find(({ bodyStart }) => bodyStart === offset);
    collect(hits, owner, [data.f[key]], loc);
  }
  for (const [key, { loc }] of Object.entries(data.branchMap)) {
    collect(branches, innermost(source.functions, offsetOf(loc)), data.b[key] ?? [undefined], loc);
  }

  function collect(
    into: Map<FunctionInfo, number[]>,
    owner: FunctionInfo | undefined,
    counters: (number | undefined)[],
    { start }: Location,
  ) {
    const where = `${source.file}:${start.line}`;
    if (!owner) {
      problems.push(`${where}: coverage entry belongs to no known function`);
      return;
    }
    const valid = counters.filter(
      (count) => count !== undefined && Number.isSafeInteger(count) && count >= 0,
    ) as number[];
    if (valid.length !== counters.length) problems.push(`${where}: invalid coverage counter`);
    into.set(owner, [...(into.get(owner) ?? []), ...valid]);
  }

  return source.functions.flatMap((info) => {
    const calls = hits.get(info) ?? [];
    const outcomes = branches.get(info) ?? [];
    if (calls.length !== 1) {
      problems.push(`${info.id}: ${calls.length} coverage entries instead of 1`);
      return [];
    }
    if (outcomes.length !== info.outcomes) {
      problems.push(
        `${info.id}: ${outcomes.length} branch outcomes measured, ${info.outcomes} in the source` +
          ' (coverage ignore comment, or syntax this tool does not support)',
      );
      return [];
    }
    const counters = outcomes.length > 0 ? outcomes : calls;
    const covered = counters.filter((count) => count > 0).length;
    const { id, file, name, kind, line, endLine, complexity } = info;
    return {
      ...{ id, file, name, kind, line, endLine, complexity },
      basis:
        outcomes.length > 0 ? ('branch-outcomes' as const) : ('function-hit-fallback' as const),
      covered,
      total: counters.length,
      coverage: covered / counters.length,
      crap: crapScore(complexity, covered, counters.length),
    };
  });
}

function innermost(functions: readonly FunctionInfo[], offset: number) {
  return functions
    .filter(({ start, end }) => start <= offset && offset < end)
    .sort((a, b) => a.end - a.start - (b.end - b.start))[0];
}
