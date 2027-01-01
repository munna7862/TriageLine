/**
 * Scores the cause rules on tests whose author did not know them (docs/PLAN.md 9.3).
 *
 *   npm run bench:blind
 *
 * Exits 1 when the target is missed.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { chromium } from '@playwright/test';
import { run } from '../../scripts/tools.ts';
import { analyse } from '../../src/core/analyse.ts';
import type { RunFile } from '../../src/types.ts';
import { blindProblems, type Truth } from '../checks.ts';
import { REPO, sectionText, TARGET, writeSection } from '../accuracy.ts';
import { formatScore, score } from '../score.ts';

const dir = join(REPO, 'bench', 'blind');
const truth = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8')) as Truth;
const file = join(dir, 'triageline-results', 'run.json');
rmSync(file, { force: true });

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
// Without a browser, or with something behind these ports, tests fail for reasons that truth.json does not know.
await chromium.launch().then((browser) => browser.close());
for (const port of [4327, 4328]) if (await answers(port)) throw new Error(`Port ${port} must be closed. Some tests need an address where nothing answers.`);
// The addresses decide which ports must be closed, so none may come from outside.
const { output } = await run(process.execPath, [cli, 'test', '-c', dir], { cwd: REPO, env: { GITHUB_STEP_SUMMARY: undefined, CARRIER_URL: undefined, CATALOG_URL: undefined } });
if (!existsSync(file)) throw new Error(`Playwright wrote no run file.\n${output}`);
const result = analyse(JSON.parse(readFileSync(file, 'utf8')) as RunFile);

const failed = result.tests.filter((test) => test.diagnosis);
const problems = blindProblems(result.tests, truth, result.globalErrors);
if (problems.length) throw new Error(`This run cannot be scored:\n${problems.join('\n')}\n${output}`);

const scored = score(failed, (test) => truth[test.title]!.cause);
for (const test of failed) console.log(`  ${truth[test.title]!.cause.padEnd(12)}→ ${test.diagnosis!.cause.padEnd(12)}${test.diagnosis!.rule.padEnd(18)}${test.title}`);
console.log(`\n${formatScore(scored)}`);
writeSection('blind', sectionText({
  title: 'Blind set',
  about: `${failed.length} failing tests for the demo shop in this repository. Their author, an AI agent, had not seen Triageline, its rules or the tests used to develop them. A second agent checked every cause before the first scoring.`,
  score: scored,
  playwright: (require('@playwright/test/package.json') as { version: string }).version,
  limits: `The set is small: one more or one less right answer changes the precision by ${scored.named ? (100 / scored.named).toFixed(0) : '100'} points. The faults were made on purpose in a small app, so real suites can give other results.`,
}));
if (scored.named === 0 || scored.right / scored.named < TARGET) {
  console.log('\nThe target of 90% precision is missed.');
  process.exitCode = 1;
}

function answers(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, 'localhost');
    const done = (open: boolean) => { socket.destroy(); resolve(open); };
    socket.once('connect', () => done(true)).once('error', () => done(false));
  });
}
