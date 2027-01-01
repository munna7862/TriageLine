/**
 * Scores the cause rules on an app they were not written for (docs/PLAN.md 9.2): the demo shop of
 * Proofline, with the faults of Proofline.
 *
 *   npm run bench:heldout
 *
 * Needs network access to github.com and registry.npmjs.org. Exits 1 when the target is missed.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { must, npm, run } from '../../scripts/tools.ts';
import { analyse } from '../../src/core/analyse.ts';
import type { Cause, RunFile, TestRecord } from '../../src/types.ts';
import { heldoutProblems } from '../checks.ts';
import { REPO, sectionText, TARGET, writeSection } from '../accuracy.ts';
import { formatScore, score } from '../score.ts';

const PROOFLINE = { url: 'https://github.com/munna7862/proofline.git', commit: 'ed5af57366164ac0d0ca6060a9c42142e0a929cb' };

/** What is really wrong when Proofline puts in this fault. */
const TRUTH: Record<string, Cause> = {
  'http-500': 'product',
  'network-fail': 'environment',
  'empty-json': 'product',
  'shift-numbers': 'product',
  'blank-strings': 'product',
};

/** The parts of Proofline's types that are used here. */
interface Fault { id: string; operator: string; method: string; pattern: string; tests: { title: string; file: string; line: number }[]; notApplicable?: string }
interface Planner { planMutants(baseline: unknown[], options: object): Fault[]; stableBaseline(runs: unknown[][]): unknown[] }

const started = Date.now();
const say = (text: string) => console.log(`[${String(Math.round((Date.now() - started) / 1000)).padStart(3)} s] ${text}`);
const temp = mkdtempSync(join(tmpdir(), 'triageline-heldout-'));
const clone = join(temp, 'proofline');
const demo = join(clone, 'demo');
const playwright = join(clone, 'node_modules', '@playwright', 'test', 'cli.js');
/** Each lane has its own shop, because the shop keeps one cart in memory for everybody. */
const LANES = [0, 1, 2, 3];
const urlOf = (lane: number) => `http://localhost:${4173 + lane}`;
const shops: ChildProcess[] = [];

try {
  say('getting Proofline');
  await must('git', ['init', '-q', clone], { cwd: temp });
  await must('git', ['fetch', '-q', '--depth', '1', PROOFLINE.url, PROOFLINE.commit], { cwd: clone });
  await must('git', ['-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD'], { cwd: clone });
  const [packed] = await Promise.all([
    must(process.execPath, npm('pack', '--silent', '--pack-destination', temp), { cwd: REPO }),
    must(process.execPath, npm('ci', '--no-audit', '--no-fund'), { cwd: clone }),
  ]);
  const tarball = join(temp, packed.trim().split(/\r?\n/).at(-1)!);
  await must(process.execPath, npm('run', 'build'), { cwd: clone });
  await must(process.execPath, npm('install', '--no-save', '--no-audit', '--no-fund', tarball), { cwd: clone });
  await must(process.execPath, [playwright, 'install', 'chromium'], { cwd: clone });
  addTriageline();

  await Promise.all(LANES.map(async (lane) => {
    const shop = spawn(process.execPath, ['shop/server.ts'], { cwd: demo, stdio: 'ignore', env: { ...process.env, PORT: String(4173 + lane) } });
    shops.push(shop);
    await answers(shop, urlOf(lane));
  }));

  say('recording the suite twice');
  // The recorded addresses hold the port. Everything is planned for lane 0.
  const runs = await Promise.all([0, 1].map(async (lane) => {
    const proofline = join(temp, `record-${lane}`);
    await suite(lane, [], { PROOFLINE_MODE: 'record', PROOFLINE_DIR: proofline });
    const network = join(proofline, 'raw', 'network');
    return readdirSync(network).filter((file) => file.endsWith('.json')).sort().map((file) => JSON.parse(readFileSync(join(network, file), 'utf8').replaceAll(urlOf(lane), urlOf(0))) as unknown);
  }));
  const { planMutants, stableBaseline } = (await import(pathToFileURL(join(clone, 'src', 'proof', 'plan.ts')).href)) as Planner;
  const planned = planMutants(stableBaseline(runs), { operators: Object.keys(TRUTH), maxMutants: 200 });
  const faults = planned.filter((fault) => !fault.notApplicable);
  say(`${planned.length} faults, ${faults.length} of them applicable, from ${runs[0]!.length} tests`);

  const perFault: TestRecord[][] = faults.map(() => []);
  const truth = new Map<TestRecord, Cause>();
  let next = 0;
  await Promise.all(LANES.map(async (lane) => {
    while (next < faults.length) {
      const index = next++;
      const fault = faults[index]!;
      const places = [...new Set(fault.tests.map((test) => `${test.file}:${test.line}`))];
      const mutant = JSON.stringify(fault).replaceAll(urlOf(0), urlOf(lane));
      const result = await suite(lane, places, { PROOFLINE_MODE: 'mutant', PROOFLINE_MUTANT: mutant, PROOFLINE_DIR: join(temp, `faults-${lane}`) });
      if (result.tests.length !== fault.tests.length || result.globalErrors.length) {
        throw new Error(`Fault ${fault.operator} on ${fault.pattern} ran ${result.tests.length} tests, expected ${fault.tests.length}. ${result.globalErrors.join('\n')}`);
      }
      for (const test of result.tests.filter((candidate) => candidate.diagnosis)) {
        test.title += ` (${fault.operator} on ${fault.method} ${new URL(fault.pattern).pathname})`;
        perFault[index]!.push(test);
        truth.set(test, TRUTH[fault.operator]!);
      }
    }
  }));
  const failed = perFault.flat();

  const problems = heldoutProblems({ applicable: faults.length, failures: failed.length });
  if (problems.length) throw new Error(`This run cannot be scored: ${problems.join(', ')}.`);

  const result = score(failed, (test) => truth.get(test)!);
  say('done\n');
  for (const test of failed) console.log(`  ${test.diagnosis!.cause.padEnd(12)}${test.diagnosis!.rule.padEnd(18)}${test.title}`);
  console.log(`\n${formatScore(result)}`);
  const { version } = JSON.parse(readFileSync(join(clone, 'node_modules', '@playwright', 'test', 'package.json'), 'utf8')) as { version: string };
  writeSection('heldout', sectionText({
    title: 'API fault set',
    about: `The demo shop of [Proofline](https://github.com/munna7862/proofline), which existed before Triageline. Proofline broke its API in ${faults.length} ways, and ${failed.length} tests failed.`,
    score: result,
    playwright: version,
    limits: 'The named causes in this set are only 500 answers and dropped calls, and it was tried once with a prototype before Triageline was built. It checks that the parts work together. It does not prove general accuracy.',
  }));
  if (result.named === 0 || result.right / result.named < TARGET) {
    console.log('\nThe target of 90% precision is missed.');
    process.exitCode = 1;
  }
} finally {
  for (const shop of shops.filter((candidate) => candidate.exitCode === null)) {
    shop.kill();
    await once(shop, 'exit');
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/** Points the demo suite to both fixtures, and its config to Triageline's reporter. */
function addTriageline(): void {
  const replace = (file: string, from: string, to: string) => {
    const text = readFileSync(file, 'utf8');
    if (!text.includes(from)) throw new Error(`${file} does not contain ${from}`);
    writeFileSync(file, text.replace(from, to));
  };
  writeFileSync(join(demo, 'fixtures.ts'), [
    "import { mergeTests } from '@playwright/test';",
    "import { test as proofline } from 'proofline-pw/playwright';",
    "import { test as triageline } from 'triageline/playwright';",
    "export { expect } from '@playwright/test';",
    'export const test = mergeTests(proofline, triageline);', '',
  ].join('\n'));
  const specs = readdirSync(join(demo, 'tests')).filter((file) => file.endsWith('.spec.ts'));
  for (const spec of specs) replace(join(demo, 'tests', spec), "from 'proofline-pw/playwright'", "from '../fixtures.ts'");
  const config = join(demo, 'playwright.config.ts');
  replace(config, "['proofline-pw/reporter']", "['triageline/reporter', { outputDir: process.env.LANE_RESULTS }]");
  replace(config, "baseURL: 'http://localhost:4173'", 'baseURL: process.env.LANE_URL');
  replace(config, "url: 'http://localhost:4173'", 'url: process.env.LANE_URL');
}

/** Runs the demo suite, or the tests at these places, and explains its failures. */
async function suite(lane: number, places: string[], env: Record<string, string>) {
  const results = join(temp, `results-${lane}`);
  const file = join(results, 'run.json');
  rmSync(file, { force: true });
  const { output } = await run(process.execPath, [playwright, 'test', ...places, '--retries=0', '--output', join(temp, `output-${lane}`)], {
    cwd: demo, env: { ...env, LANE_URL: urlOf(lane), LANE_RESULTS: results, GITHUB_STEP_SUMMARY: undefined },
  });
  try {
    return analyse(JSON.parse(readFileSync(file, 'utf8')) as RunFile);
  } catch (error) {
    throw new Error(`Playwright wrote no usable run file.\n${output}`, { cause: error });
  }
}

async function answers(shop: ChildProcess, url: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (shop.exitCode !== null) throw new Error(`The demo shop stopped. Is something else using ${url}?`);
    if (await fetch(url).then((response) => response.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The demo shop does not answer at ${url}`);
}
