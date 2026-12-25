/** Collects one measurement run, and turns a finished run into reports after re-validating it. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { analyzeSource } from './analyze.ts';
import {
  failing,
  type FileCoverage,
  LIMIT,
  MeasurementError,
  type ScoredFunction,
  scoreAll,
} from './score.ts';

const PROFILE = {
  name: 'agentdeck-typescript-v1',
  scope: 'every .ts file in src/, no exclusions',
  complexity: 'eslint-complexity-classic',
  coverage: 'istanbul-branch-outcomes, function-hit fallback for functions without branches',
  tests: 'test/**/*.test.ts, skipped tests rejected',
  gate: `unrounded CRAP < ${LIMIT}`,
};
const TOOLS = [
  'typescript',
  'vitest',
  '@vitest/coverage-istanbul',
  '@vitest/istanbul-lib-instrument',
  '@vitest/istanbul-lib-source-maps',
];
const PROJECT = path.resolve(import.meta.dirname, '../..');
const MANIFEST = 'manifest.json';
const TEST_LOG = 'tests.log';
const TEST_RESULTS = 'tests.json';
const COVERAGE = 'coverage/coverage-final.json';
const TEST_TIMEOUT_MS = 10 * 60_000;

interface Manifest {
  status: 'incomplete' | 'complete';
  /** Everything that must still be true for the run to describe the current checkout. */
  state: ReturnType<typeof currentState>;
  git: { revision: string; dirty: boolean };
  tests?: { total: number };
  artifacts?: Record<string, string>;
}

interface TestResults {
  numTotalTests: number;
  numPassedTests: number;
  testResults: { assertionResults: { fullName: string; status: string }[] }[];
}

export interface Report {
  profile: typeof PROFILE;
  run: Manifest;
  passed: boolean;
  summary: { files: number; functions: number; failing: number; highest: number };
  functions: ScoredFunction[];
}

export function collect(projectRoot: string, output?: string): { run: string; report: Report } {
  const root = realpathSync(projectRoot);
  const run = createRunDirectory(root, output);
  const manifest: Manifest = { status: 'incomplete', state: currentState(root), git: git(root) };
  writeJson(path.join(run, MANIFEST), manifest);

  const tests = runTests(root, run);
  if (!isDeepStrictEqual(currentState(root), manifest.state)) {
    throw new MeasurementError('Files changed while the tests were running; collect again');
  }
  const artifacts = Object.fromEntries(
    [TEST_LOG, TEST_RESULTS, COVERAGE].map((file) => [file, sha256(path.join(run, file))]),
  );
  writeJson(path.join(run, MANIFEST), { ...manifest, status: 'complete', tests, artifacts });
  return { run, report: report(root, run) };
}

export function report(projectRoot: string, runDirectory: string): Report {
  const root = realpathSync(projectRoot);
  const run = resolveInside(root, runDirectory);
  const manifest = readJson(path.join(run, MANIFEST)) as Manifest;
  if (manifest.status !== 'complete') throw new MeasurementError('The run did not finish');
  if (!isDeepStrictEqual(manifest.state, currentState(root))) {
    throw new MeasurementError('Stale run: files, tools or settings changed since; collect again');
  }
  for (const [file, hash] of Object.entries(manifest.artifacts ?? {})) {
    if (sha256(path.join(run, file)) !== hash) {
      throw new MeasurementError(`${file} was changed after the run`);
    }
  }

  const sources = listFiles(root, 'src').map((file) => {
    if (!file.endsWith('.ts'))
      throw new MeasurementError(`${file}: only .ts files can be measured`);
    return analyzeSource(file, readFileSync(path.join(root, file), 'utf8'));
  });
  const absolute = readJson(path.join(run, COVERAGE)) as Record<string, FileCoverage>;
  const coverage = Object.fromEntries(
    Object.entries(absolute).map(([file, data]) => [path.relative(root, file), data]),
  );
  const functions = scoreAll(sources, coverage);
  const failures = failing(functions);
  const result: Report = {
    profile: PROFILE,
    run: manifest,
    passed: failures.length === 0,
    summary: {
      files: sources.length,
      functions: functions.length,
      failing: failures.length,
      highest: functions[0]?.crap ?? 0,
    },
    functions,
  };
  writeJson(path.join(run, 'report.json'), result);
  writeFileSync(path.join(run, 'report.txt'), `${formatReport(result)}\n`);
  return result;
}

export function formatReport({ summary, functions, passed }: Report, limit = Infinity): string {
  const rows = functions.slice(0, limit).map((info) => {
    const covered = `${info.covered}/${info.total}${info.basis === 'branch-outcomes' ? '' : ' (hit)'}`;
    const flag = failing([info]).length > 0 ? 'FAIL' : 'ok';
    return [
      flag.padEnd(5),
      info.crap.toFixed(2).padStart(8),
      String(info.complexity).padStart(4),
      covered.padStart(12),
      `  ${info.id} (line ${info.line})`,
    ].join('');
  });
  return [
    'gate      CRAP   C     covered  function',
    ...rows,
    `${passed ? 'PASS' : 'FAIL'}: ${summary.functions} functions in ${summary.files} files, ` +
      `${summary.failing} at or above ${LIMIT}, highest ${summary.highest}`,
  ].join('\n');
}

function runTests(root: string, run: string): { total: number } {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      path.join(PROJECT, 'node_modules/vitest/vitest.mjs'),
      'run',
      `--root=${root}`,
      `--config=${path.join(root, 'vitest.config.ts')}`,
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${path.join(run, TEST_RESULTS)}`,
      '--no-fsModuleCache', // instrument afresh instead of reusing an earlier process's output
      '--coverage.enabled',
      '--coverage.reporter=json',
      `--coverage.reportsDirectory=${path.join(run, path.dirname(COVERAGE))}`,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: TEST_TIMEOUT_MS,
      // Tests need no credentials, so the user's environment is not passed on.
      env: { PATH: process.env['PATH'], HOME: process.env['HOME'], TMPDIR: process.env['TMPDIR'] },
    },
  );
  writeFileSync(path.join(run, TEST_LOG), stdout + stderr);
  if (status !== 0) {
    throw new MeasurementError(`The tests failed or did not finish; see ${run}/${TEST_LOG}`);
  }
  const results = readJson(path.join(run, TEST_RESULTS)) as TestResults;
  if (results.numTotalTests === 0) throw new MeasurementError('No tests ran');
  if (results.numPassedTests !== results.numTotalTests) {
    const skipped = results.testResults
      .flatMap(({ assertionResults }) => assertionResults)
      .filter((test) => test.status !== 'passed')
      .map((test) => test.fullName);
    throw new MeasurementError(`Skipped tests are not allowed: ${skipped.join('; ')}`);
  }
  return { total: results.numTotalTests };
}

function currentState(root: string) {
  const files = [
    ...listFiles(root, 'src'),
    ...listFiles(root, 'test'),
    ...listFiles(root, 'tools/crap'),
    ...['package.json', 'package-lock.json', 'tsconfig.json', 'vitest.config.ts'].filter((file) =>
      existsSync(path.join(root, file)),
    ),
  ];
  return {
    profile: PROFILE,
    platform: `${process.platform}-${process.arch}`,
    node: process.version,
    tools: Object.fromEntries(TOOLS.map((name) => [name, installedVersion(name)])),
    files: Object.fromEntries(files.map((file) => [file, sha256(path.join(root, file))])),
  };
}

/** The installed version, which must equal the exact pin for tools package.json lists. */
function installedVersion(name: string): string {
  const { version } = readJson(path.join(PROJECT, 'node_modules', name, 'package.json')) as {
    version: string;
  };
  const { devDependencies } = readJson(path.join(PROJECT, 'package.json')) as {
    devDependencies: Record<string, string>;
  };
  const pin = devDependencies[name];
  if (pin !== undefined && pin !== version) {
    throw new MeasurementError(`${name} ${version} is installed but ${pin} is pinned; run npm ci`);
  }
  return version;
}

function git(root: string): Manifest['git'] {
  const run = (...args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout;
  return {
    revision: run('rev-parse', '--verify', '--quiet', 'HEAD').trim() || 'no commits',
    dirty: run('status', '--porcelain').trim() !== '',
  };
}

/** Creates a directory no earlier run has used. */
function createRunDirectory(root: string, output?: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = resolveInside(root, output ?? `reports/crap/${stamp}-${process.pid}`);
  if (existsSync(target)) throw new MeasurementError(`${target} already exists; choose a new one`);
  mkdirSync(path.dirname(target), { recursive: true });
  mkdirSync(target);
  return target;
}

/** Resolves symlinks, then requires the path to be inside the project's reports/ or coverage/. */
function resolveInside(root: string, requested: string): string {
  let existing = path.resolve(root, requested);
  const missing: string[] = [];
  while (!existsSync(existing)) {
    missing.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  const target = path.join(realpathSync(existing), ...missing);
  if (
    !['reports', 'coverage'].some((folder) => target.startsWith(path.join(root, folder) + path.sep))
  ) {
    throw new MeasurementError(`${target} is not inside the project's reports/ or coverage/`);
  }
  return target;
}

/** Every file below a folder, as sorted project-relative paths. Symlinks would hide code, so fail. */
function listFiles(root: string, folder: string): string[] {
  if (!existsSync(path.join(root, folder))) return [];
  return readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory() && entry.name !== '.DS_Store')
    .map((entry) => {
      const file = path.relative(root, path.join(entry.parentPath, entry.name));
      if (!entry.isFile()) throw new MeasurementError(`${file}: not a regular file`);
      return file;
    })
    .sort();
}

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file: string, value: unknown): void {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
