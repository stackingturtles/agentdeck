/**
 * node tools/crap/cli.ts collect [new-directory] | report <run-directory>
 * Exit codes: 0 every function is below the limit, 1 no valid measurement, 2 the gate failed.
 */
import { collect, formatReport, report } from './run.ts';

const [command, directory] = process.argv.slice(2);

try {
  const result = execute();
  console.log(formatReport(result.report, 15));
  console.log(`Full report: ${result.run}/report.txt and report.json`);
  process.exitCode = result.report.passed ? 0 : 2;
} catch (error) {
  console.error(`INVALID MEASUREMENT: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

function execute() {
  if (command === 'collect') return collect(process.cwd(), directory);
  if (command === 'report' && directory) {
    return { run: directory, report: report(process.cwd(), directory) };
  }
  throw new Error('usage: cli.ts collect [new-directory] | report <run-directory>');
}
