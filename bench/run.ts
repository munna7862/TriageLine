/**
 * Runs one set of seeded failures and compares the result with its expected.json.
 *
 *   node bench/run.ts tune
 *
 * Exits 1 on any difference.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyse } from '../src/core/analyse.ts';
import type { RunFile } from '../src/types.ts';
import { compare, type Expected, formatScore, score } from './score.ts';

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

console.log(`\n${set}: ${run.tests.length} tests, ${run.groups.length} groups, ${Math.round((Date.now() - started) / 1000)} s`);
console.log(formatScore(score(run.tests, (test) => expected[test.title]?.truth ?? 'unknown')));
if (differences.length > 0) {
  console.log(stdout);
  console.log(`\n${differences.length} differences from expected.json:\n${differences.map((line) => `  - ${line}`).join('\n')}`);
  process.exit(1);
}
console.log('\nEverything is as listed in expected.json.');
