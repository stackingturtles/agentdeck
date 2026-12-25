/** Verifies the built program without a person. See ../SKILL.md. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanUp, OwnServer, ROOT, SERVER } from './own-server.ts';
import { PROJECT, Report } from './report.ts';
import { plainEnvironment, rexProgram, runProgram, ThrowawayRex } from './rex.ts';

const JOURNEYS = ['start', 'agents', 'control', 'recovery'] as const;
type Journey = (typeof JOURNEYS)[number];

const progress = { isInterrupted: false };

const USAGE = `Usage: node skills/verify-agentdeck/scripts/verify.ts doctor | all | clean | ${JOURNEYS.join(' | ')}`;

/** Checks what every journey needs, and changes nothing. */
async function doctor(report: Report): Promise<void> {
  const version = async (program: string) =>
    runProgram('/usr/bin/env', [program, '--version'], plainEnvironment()).catch(() => '');
  report.check(
    'doctor',
    'the build is there (make build)',
    existsSync(join(PROJECT, 'dist/main.js')),
  );
  report.check('doctor', `rex is installed: ${rexProgram()}`, true);
  const claude = await version('claude');
  report.check('doctor', `Claude Code is installed: ${claude.trim()}`, claude !== '');
  const proven = provenVersion();
  report.print(
    `     its prompts were captured with ${proven}; another version may word them differently`,
  );
  const codex = await version('codex');
  report.check('doctor', `Codex is installed: ${codex.trim()}`, codex !== '');
  report.check('doctor', 'no earlier run left anything behind (clean)', !existsSync(ROOT));
  const { canOpenDeck } = await import('./program.ts');
  const deck = await canOpenDeck();
  report.check('doctor', 'the Stream Deck XL is attached and free', deck === 'opened', deck);
}

function provenVersion(): string {
  const file = join(PROJECT, 'test/control/fixtures/file-write.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { claudeCodeVersion: string })
    .claudeCodeVersion;
}

async function runJourney(journey: Journey, report: Report): Promise<void> {
  const { startAndExit, agentKeys, controlKeys, recovery } = await import('./journeys.ts');
  const { stopAll } = await import('./program.ts');
  const steps = { start: startAndExit, agents: agentKeys, control: controlKeys, recovery };
  report.print(`\n${journey}`);
  const server = await OwnServer.start();
  const rex = new ThrowawayRex(SERVER);
  try {
    await steps[journey]({ report, server, rex });
  } catch (error) {
    report.check(journey, 'the journey can be finished', false, String(error));
  } finally {
    await stopAll();
    await rex.closeSessions();
    await cleanUp();
  }
}

async function main(what: string | undefined): Promise<number> {
  if (what === 'clean') {
    await cleanUp();
    return 0;
  }
  const journeys = what === 'all' ? JOURNEYS : JOURNEYS.filter((journey) => journey === what);
  if (what !== 'doctor' && journeys.length === 0) {
    console.error(USAGE);
    return 2;
  }
  const report = new Report(what ?? '');
  await doctor(report);
  if (report.hasFailed) {
    return report.finish();
  }
  for (const journey of journeys) {
    if (!progress.isInterrupted) {
      await runJourney(journey, report);
    }
  }
  return report.finish();
}

async function stopEverything(): Promise<void> {
  console.error('\nStopped. Cleaning up.');
  // Without its server the journey cannot start anything else.
  await cleanUp();
  // Not loaded at the start, as it needs the build, which the first check looks for.
  if (existsSync(join(PROJECT, 'dist/main.js'))) {
    const { stopAll } = await import('./program.ts');
    await stopAll();
  }
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (!progress.isInterrupted) {
      progress.isInterrupted = true;
      void stopEverything().then(() => process.exit(130));
    }
  });
}
const exitCode = await main(process.argv[2]);
if (!progress.isInterrupted) {
  process.exit(exitCode);
}
