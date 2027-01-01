/**
 * Runs one set of seeded failures and compares the result with its expected.json.
 *
 *   node bench/run.ts tune
 *
 * Exits 1 on any difference.
 */
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyse } from '../src/core/analyse.ts';
import { rerunCommand } from '../src/core/rerun.ts';
import type { RunFile } from '../src/types.ts';
import { compare, type Expected, formatScore, score } from './score.ts';

/** Labels of the groups whose re-run command is really run: two files, a serial block and a page object. */
const RERUN_GROUPS = ['cart-500', 'S19', 'send-my-order'];

const set = process.argv[2];
if (set !== 'tune') {
  console.error('Usage: node bench/run.ts tune');
  process.exit(2);
}
const dir = join(dirname(fileURLToPath(import.meta.url)), set);
const results = join(dir, 'triageline-results', 'run.json');
rmSync(results, { force: true });

const cli = join(dirname(createRequire(import.meta.url).resolve('@playwright/test/package.json')), 'cli.js');
const env = { ...process.env };
// This run fails on purpose. Its summary does not belong on the page of the CI job.
delete env.GITHUB_STEP_SUMMARY;
const started = Date.now();
// The expected failures would bury the result, so Playwright's output is only shown when something is off.
const { status, error, stdout } = spawnSync(process.execPath, [cli, 'test', '-c', dir], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1e9, env });
if (error) throw error;
if (!existsSync(results)) {
  console.error(`${stdout}\nPlaywright wrote no run file.`);
  process.exit(1);
}

const run = analyse(JSON.parse(readFileSync(results, 'utf8')) as RunFile);
const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8')) as Record<string, Expected>;
const differences = compare(run, expected);
if (status !== 1) differences.push(`Playwright ended with exit code ${status}, expected 1`);
for (const problem of run.globalErrors) differences.push(`Error outside the tests: ${problem}`);

if (differences.length > 0) console.log(stdout);
differences.push(...(await Promise.all(RERUN_GROUPS.map(checkRerun))).flat());

console.log(`\n${set}: ${run.tests.length} tests, ${run.groups.length} groups, ${Math.round((Date.now() - started) / 1000)} s`);
console.log(formatScore(score(run.tests, (test) => expected[test.title]?.truth ?? 'unknown')));
if (differences.length > 0) {
  console.log(`\n${differences.length} differences from expected.json:\n${differences.map((line) => `  - ${line}`).join('\n')}`);
  // Not process.exit: that would cut off output that is still on its way.
  process.exitCode = 1;
} else {
  console.log(`\nEverything is as listed in expected.json. The commands of ${RERUN_GROUPS.length} groups ran exactly their tests.`);
}

/** Runs the command of one group and checks that exactly its tests ran (7.12). Each run has its own port. */
async function checkRerun(label: string, index: number): Promise<string[]> {
  const wanted = Object.keys(expected).filter((title) => expected[title]!.group === label).sort();
  const group = run.groups.find((candidate) => run.tests.some((test) => candidate.testIds.includes(test.id) && test.title === wanted[0]));
  const rerun = group && rerunCommand(run.run, run.tests.filter((test) => group.testIds.includes(test.id)));
  if (!rerun) return [`${label}: there is no command`];
  const [, args] = /^npx playwright (.+)$/.exec(rerun.command)!;
  const output = join(dir, 'test-results', `rerun-${index}`);
  const child = spawn(process.execPath, [cli, ...args!.split(' '), '--reporter=json', '--retries=0', '--output', output], {
    cwd: join(dir, '..', '..', rerun.workingDir ?? ''), env: { ...env, TUNE_PORT: String(4312 + index) }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let text = '';
  child.stdout.on('data', (chunk) => (text += chunk));
  await once(child, 'close');
  const ran = [...text.matchAll(/"title": "(S\d\d.*)"/g)].map((match) => match[1]!).sort();
  const names = wanted.map((title) => title.replace(/^.* › /, ''));
  return JSON.stringify(ran) === JSON.stringify(names) ? [] : [`${label}: "${rerun.command}" ran ${JSON.stringify(ran)}, expected ${JSON.stringify(names)}`];
}
