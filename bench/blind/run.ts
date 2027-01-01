/**
 * Scores the cause rules on tests whose author did not know them (docs/PLAN.md 9.3).
 *
 *   npm run bench:blind
 *
 * Exits 1 when the target is missed.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { run } from '../../scripts/tools.ts';
import { analyse } from '../../src/core/analyse.ts';
import type { Cause, RunFile } from '../../src/types.ts';
import { REPO, sectionText, TARGET, writeSection } from '../accuracy.ts';
import { formatScore, score } from '../score.ts';

const dir = join(REPO, 'bench', 'blind');
const truth = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8')) as Record<string, { cause: Cause; why: string }>;
const file = join(dir, 'triageline-results', 'run.json');
rmSync(file, { force: true });

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
// The addresses decide which ports must be closed, so none may come from outside.
const { output } = await run(process.execPath, [cli, 'test', '-c', dir], { cwd: REPO, env: { GITHUB_STEP_SUMMARY: undefined, CARRIER_URL: undefined, CATALOG_URL: undefined } });
if (!existsSync(file)) throw new Error(`Playwright wrote no run file.\n${output}`);
const result = analyse(JSON.parse(readFileSync(file, 'utf8')) as RunFile);

const failed = result.tests.filter((test) => test.diagnosis);
// Without a browser nearly every test fails for a reason that truth.json does not know.
if (failed.some((test) => test.diagnosis!.rule === 'browser-missing')) throw new Error('Playwright has no browser. Run: npx playwright install chromium');
const missing = Object.keys(truth).filter((title) => !failed.some((test) => test.title === title));
const extra = result.tests.filter((test) => !truth[test.title]).map((test) => test.title);
if (missing.length || extra.length || failed.length !== result.tests.length || result.globalErrors.length) {
  throw new Error(`The run does not fit truth.json. Did not fail: ${missing.join(', ') || 'none'}. Not listed: ${extra.join(', ') || 'none'}.\n${output}`);
}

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
