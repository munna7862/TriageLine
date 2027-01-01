/** The reporter in the real test runner: every row of both tables in plan section 3. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { rerunCommand } from '../src/core/rerun.ts';
import { startsCall } from '../src/playwright/reporter.ts';
import { configText, ES_MODULES, find, Project, ROOT, runNode, statuses } from './helpers/project.ts';

const HEAD = "import { test, expect } from '@playwright/test';\n";
const PASSING = { 'tests/a.spec.ts': `${HEAD}test('ok', () => {});\n` };
/** Stops the run like Ctrl+C does. Works on Windows too, where a signal cannot be sent. */
const STOP_REPORTER = `export default class {
  onTestBegin(test) { if (test.title === 'running') setTimeout(() => process.emit('SIGINT'), 300); }
  printsToStdio() { return false; } }\n`;

async function withProject(name: string, files: Record<string, string>, body: (project: Project) => Promise<void>): Promise<void> {
  const project = new Project(name, files);
  try {
    await body(project);
  } finally {
    project.remove();
  }
}

describe('reporter', { concurrency: 4 }, () => {
  test('every test state gets its status, and failures keep their details', () =>
    withProject('states', {
      'playwright.config.ts': configText("retries: 1, timeout: 1500, projects: [{ name: 'main' }],"),
      'tests/helper.ts': `${HEAD}export const declare = (name) => test(name, () => { throw new Error('from helper'); });\n`,
      'tests/states.spec.ts': `${HEAD}import { declare } from './helper.ts';
test('passes', () => {});
test('fails', async () => { await test.step('open the cart', async () => {}); expect(1).toBe(2); });
test('times out', async () => { await new Promise(() => {}); });
test('flaky', async ({}, info) => { await new Promise((r) => setTimeout(r, 60)); expect(info.retry).toBe(1); });
test.skip('skip', () => {});
test.fixme('fixme', () => {});
test('skips inside', () => { test.skip(true); });
test('expected to fail', () => { test.fail(); expect(1).toBe(2); });
test('unexpected pass', () => { test.fail(); });
test.describe('group', () => { test('nested, ann@example.com', () => {}); });
declare('declared in a helper');
test.describe.serial('serial', () => { test('first', () => { expect(1).toBe(2); }); test('second', () => {}); });
test.describe('hook', () => { test.beforeAll(() => { throw new Error('no database'); }); test('one', () => {}); test('two', () => {}); });\n`,
    }, async (project) => {
      const { code, stdout } = await project.playwright();
      assert.equal(code, 1);
      const run = project.run();
      assert.deepEqual(statuses(run), {
        passes: 'passed', fails: 'failed', 'times out': 'failed', flaky: 'flaky', skip: 'skipped', fixme: 'skipped',
        'skips inside': 'skipped', 'expected to fail': 'passed', 'unexpected pass': 'failed', 'group › nested, [email]': 'passed',
        'declared in a helper': 'failed', 'serial › first': 'failed', 'serial › second': 'blocked', 'hook › one': 'failed', 'hook › two': 'blocked',
      });
      assert.match(stdout, /^\[triageline\] 6 failed tests in 6 groups \(0 named, 6 to investigate\)\. 1 flaky test\. Report: triageline-results\/report\.html$/m);
      assert.equal(project.has('triageline-results/report.html'), true);

      const fails = find(run, 'fails');
      assert.equal(fails.file, 'tests/states.spec.ts');
      assert.equal(fails.line, 4);
      assert.equal(fails.project, 'main');
      assert.equal(fails.attempts, 2);
      assert.deepEqual(fails.failure?.steps, ['open the cart']);
      assert.deepEqual(fails.failure?.error?.location, { file: 'tests/states.spec.ts', line: 4 });
      assert.equal(fails.failure?.error?.matcher, 'toBe');
      assert.equal(fails.failure?.retry, 1);
      assert.equal(find(run, 'times out').failure?.status, 'timedOut');

      const flaky = find(run, 'flaky');
      assert.equal(flaky.failure?.retry, 0, 'the attempt that failed');
      assert.ok(flaky.retryMs >= 50 && flaky.retryMs < flaky.durationMs);

      const pass = find(run, 'unexpected pass');
      assert.equal(pass.failure?.status, 'passed');
      assert.equal(pass.failure?.error, null);

      const helper = find(run, 'declared in a helper');
      assert.equal(helper.file, 'tests/states.spec.ts');
      assert.equal(helper.line, null);
      assert.equal(helper.failure?.error?.location?.file, 'tests/helper.ts');
      assert.equal(find(run, 'passes').failure, null);
      assert.ok(!JSON.stringify(run).includes(JSON.stringify(project.dir).slice(1, -1)), 'no absolute path is stored');
    }));

  test('secrets are hidden in every stored field', () =>
    withProject('secrets', {
      'playwright.config.ts': configText(),
      'triageline.config.json': '{ "redact": ["corp-acme"] }',
      'tests/a.spec.ts': `${HEAD}
const secret = (n) => 'password=leak-' + n + ' corp-acme-' + n;
test('title ' + secret(1), async ({}, info) => {
  await test.step('step ' + secret(2), async () => {});
  await test.step('Entering password: "leak-7" leak-8', async () => {});
  await test.step('Entering password:leak-9 leak-10', async () => {});
  const call = { method: 'GET', origin: 'http://corp-acme.test', path: '/api/corp-acme/token=leak-3', status: 404, failure: null };
  const page = { path: '/corp-acme', heading: 'corp-acme', near: { kind: 'similar', role: 'button', name: 'corp-acme' } };
  await info.attach('triageline-evidence', { contentType: 'application/json', body: JSON.stringify({ schemaVersion: 1, calls: [call], dropped: 0, page }) });
  expect.soft('a').toBe('b');
  expect.soft(1, 'soft ' + secret(4)).toBe(2);
  throw new Error('last ' + secret(5));
});
test.afterAll(() => { throw new Error('after ' + secret(6)); });\n`,
    }, async (project) => {
      await project.playwright();
      const [test] = project.run().tests;
      assert.equal(test!.failure!.otherErrors.length >= 2, true);
      assert.deepEqual([test!.failure!.steps.length, test!.failure!.calls?.length, test!.failure!.page?.heading], [3, 1, '[hidden]']);
      for (const file of ['run.json', 'report.html']) assert.doesNotMatch(readFileSync(project.path(`triageline-results/${file}`), 'utf8'), /leak-|corp-acme/, file);
    }));

  test('minTests and reportUrl of the reporter also count in the commands', () =>
    withProject('options', { 'playwright.config.ts': configText('', "{ minTests: 5, reportUrl: 'https://report.test/{suite}' }"), ...PASSING }, async (project) => {
      const check = () => runNode([join(ROOT, 'src', 'cli.ts'), 'check'], { cwd: project.dir });
      assert.match((await project.playwright()).stdout, /Incomplete: Only 1 test found, at least 5 expected/);
      assert.deepEqual(project.run().options, { minTests: 5, reportUrl: 'https://report.test/{suite}' });
      const result = await check();
      assert.deepEqual([result.code, /Only 1 test found, at least 5 expected/.test(result.stdout)], [1, true]);

      const shard = await project.playwright(['test', '--shard=1/2']);
      assert.doesNotMatch(shard.stdout, /Incomplete/, 'one shard alone cannot be counted');
      assert.equal(project.run().options?.minTests, 5);
    }));

  test('a flaky test.fail() is explained by the attempt that passed', () =>
    withProject('flaky-fail', {
      'playwright.config.ts': configText('retries: 1,'),
      'tests/a.spec.ts': `${HEAD}test('known bug', async ({}, info) => { test.fail(); if (info.retry) notDefined(); });\n`,
    }, async (project) => {
      await project.playwright();
      const found = find(project.run(), 'known bug');
      assert.deepEqual([found.status, found.failure?.status, found.failure?.error], ['flaky', 'passed', null]);
    }));

  test('a config outside the repository: no folder names and no command', () =>
    withProject('outside', { 'repo/.git/HEAD': '', 'repo/tests/a.spec.ts': `${HEAD}test('fails', () => { expect(1).toBe(2); });\n`,
      'private-folder/pw.config.ts': configText('', "{ outputDir: '../repo/out' }").replace("'tests'", "'../repo/tests'") }, async (project) => {
      await project.playwright(['test', '-c', '../private-folder/pw.config.ts'], { cwd: project.path('repo') });
      const { run } = project.run('repo/out/run.json');
      assert.equal(run.configArg, '…/pw.config.ts');
      assert.equal(rerunCommand(run, project.run('repo/out/run.json').tests), null);

      project.write({ 'repo/e2e/pw.config.ts': configText('', "{ outputDir: '../out' }").replace("'tests'", "'../tests'") });
      await project.playwright(['test', '-c', '../repo/e2e/pw.config.ts'], { cwd: project.path('private-folder') });
      assert.equal(project.run('repo/out/run.json').run.configArg, '…/pw.config.ts', 'started outside the repository');
    }));

  test('a line that cannot start a test is not stored', () => {
    const project = new Project('lines', { 'a.spec.ts': "// comment\ntest('a', () => {\n  run();\n});\nтест('b');\n" });
    const at = (line: number, column: number) => startsCall({ file: project.path('a.spec.ts'), line, column });
    assert.deepEqual([at(2, 1), at(2, 5), at(3, 1), at(4, 1), at(6, 1), at(99, 1), at(3, 3), at(5, 1)], [true, true, false, false, false, false, true, true]);
    assert.equal(startsCall({ file: project.path('gone.ts'), line: 1, column: 1 }), true, 'a file that cannot be read says nothing');

    const files = new Map<string, string[]>();
    const again = () => startsCall({ file: project.path('a.spec.ts'), line: 2, column: 1 }, files);
    assert.equal(again(), true);
    project.write({ 'a.spec.ts': '' });
    assert.equal(again(), true, 'a file is read once for all of its tests');
    project.remove();
  });

  test('a failed setup project: its dependents did not run', () =>
    withProject('setup', {
      'playwright.config.ts': configText("projects: [{ name: 'setup', testMatch: /setup/ }, { name: 'app', testMatch: /app/, dependencies: ['setup'] }],"),
      'tests/setup.spec.ts': `${HEAD}test('log in', () => { throw new Error('no'); });\n`,
      'tests/app.spec.ts': `${HEAD}test('uses the login', () => {});\n`,
    }, async (project) => {
      await project.playwright();
      assert.deepEqual(statuses(project.run()), { 'log in': 'failed', 'uses the login': 'not-run' });
    }));

  test('--max-failures', () =>
    withProject('max', {
      'playwright.config.ts': configText('maxFailures: 1,'),
      'tests/a.spec.ts': `${HEAD}test('fails', () => { expect(1).toBe(2); });\ntest('never starts', () => {});\n`,
    }, async (project) => {
      await project.playwright();
      const run = project.run();
      assert.deepEqual(statuses(run), { fails: 'failed', 'never starts': 'not-run' });
      assert.equal(run.run.runnerStatus, 'failed');
      assert.match(run.globalErrors.join(), /^Testing stopped early after 1 maximum allowed failures/);
    }));

  test('global timeout', () =>
    withProject('timeout', {
      'playwright.config.ts': configText('globalTimeout: 6000,'),
      'tests/a.spec.ts': `${HEAD}test('running', async () => { await new Promise(() => {}); });\ntest('never starts', () => {});\n`,
    }, async (project) => {
      await project.playwright();
      const run = project.run();
      assert.deepEqual(statuses(run), { running: 'interrupted', 'never starts': 'not-run' });
      assert.equal(run.run.runnerStatus, 'timedout');
      assert.match(run.globalErrors.join(), /Timed out waiting 6s for the test suite to run/);
    }));

  test('Ctrl+C', () =>
    withProject('ctrlc', {
      'playwright.config.ts': configText().replace('reporter: [', "reporter: [['./stop.js'], "),
      'stop.js': STOP_REPORTER,
      'tests/a.spec.ts': `${HEAD}test('running', async () => { await new Promise(() => {}); });\ntest('never starts', () => {});\n`,
    }, async (project) => {
      await project.playwright();
      const run = project.run();
      assert.deepEqual(statuses(run), { running: 'interrupted', 'never starts': 'not-run' });
      assert.equal(run.run.runnerStatus, 'interrupted');
      assert.deepEqual(run.globalErrors, []);
    }));

  test('runs that did not start: import error, web server, no matching tests', () =>
    withProject('broken', { ...ES_MODULES, 'playwright.config.ts': configText(), ...PASSING }, async (project) => {
      await project.playwright(['test', 'nothing-matches']);
      let run = project.run();
      assert.deepEqual([run.run.runnerStatus, run.tests.length], ['failed', 0]);
      assert.match(run.globalErrors.join(), /^Error: No tests found/);

      project.write({ 'tests/b.spec.ts': "import './nope.ts';\n" });
      await project.playwright();
      run = project.run();
      assert.deepEqual([run.run.runnerStatus, run.tests.length], ['failed', 0]);
      assert.match(run.globalErrors.join(), /^Error: Cannot find module 'tests\/nope\.ts' imported from tests\/b\.spec\.ts/);

      project.write({
        'tests/b.spec.ts': '',
        'playwright.config.ts': configText("webServer: { command: 'node -e 0', url: 'http://localhost:45997', timeout: 5000 },"),
      });
      await project.playwright();
      run = project.run();
      assert.equal(run.run.runnerStatus, 'failed');
      assert.match(run.globalErrors.join(), /^Error: Process from config\.webServer/);
    }));

  test('--list writes nothing and keeps the last result', () =>
    withProject('list', { 'playwright.config.ts': configText(), ...PASSING }, async (project) => {
      await project.playwright(['test', '--list']);
      assert.equal(project.has('triageline-results/run.json'), false);
      await project.playwright();
      const before = project.run();
      writeFileSync(project.path('triageline-results/report.html'), 'old report');
      await project.playwright(['test', '--list']);
      assert.deepEqual(project.run(), before);
      assert.equal(project.has('triageline-results/report.html'), true);
      assert.equal(project.has('triageline-results/run.json.previous'), false);
    }));

  test('a crashed run leaves no old result, also after a later --list', () =>
    withProject('crash', {
      'playwright.config.ts': configText(),
      'tests/a.spec.ts': `${HEAD}test('ok', () => {});\n`,
      'crash.config.ts': configText().replace('reporter: [', "reporter: [['./crash.js'], "),
      'crash.js': 'export default class { onTestBegin() { process.exit(3); } printsToStdio() { return false; } }\n',
    }, async (project) => {
      await project.playwright();
      assert.equal(project.has('triageline-results/run.json'), true);
      assert.equal((await project.playwright(['test', '-c', 'crash.config.ts'])).code, 3);
      assert.equal(project.has('triageline-results/run.json'), false);
      await project.playwright(['test', '--list']);
      assert.equal(project.has('triageline-results/run.json'), false);
      await project.playwright();
      assert.equal(project.has('triageline-results/run.json.previous'), false);
    }));

  test('a shard without tests writes a file', () =>
    withProject('shard', { 'playwright.config.ts': configText(), ...PASSING }, async (project) => {
      const { code, stdout } = await project.playwright(['test', '--shard=2/2']);
      assert.equal(code, 0);
      assert.match(stdout, /^\[triageline\] No failed tests in 0 tests\. Results: triageline-results\/run\.json$/m);
      assert.equal(project.has('triageline-results/report.html'), false, 'merge makes the report');
      const run = project.run();
      assert.deepEqual(run.run.shard, { current: 2, total: 2 });
      assert.deepEqual([run.tests.length, run.run.runnerStatus], [0, 'passed']);
    }));

  test('an error inside the reporter does not change the exit code', () =>
    withProject('throws', { 'playwright.config.ts': configText('', "{ outputDir: 'blocked/results' }"), ...PASSING, blocked: 'a file, not a folder' }, async (project) => {
      const { code, stderr } = await project.playwright();
      assert.equal(code, 0);
      assert.match(stderr, /\[triageline\] Warning: no report was written\./);
      assert.equal(stderr.match(/\[triageline\]/g)?.length, 1, 'one line');
    }));

  test('run details: working folder, config argument, output folder and GitHub values', () =>
    withProject('details', {
      'e2e/config/my.config.ts': configText('', "{ suite: 'nightly' }").replace("'tests'", "'../tests'"),
      'e2e/tests/a.spec.ts': PASSING['tests/a.spec.ts'],
    }, async (project) => {
      await project.playwright(['test', '-c', 'config/my.config.ts'], {
        cwd: project.path('e2e'),
        env: {
          GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '77', GITHUB_RUN_ATTEMPT: '2', GITHUB_RUN_NUMBER: '5', GITHUB_WORKFLOW: 'nightly',
          GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'abc', GITHUB_REF_NAME: 'main', GITHUB_HEAD_REF: '',
        },
      });
      const { run, tests } = project.run('e2e/config/triageline-results/run.json');
      assert.equal(run.suite, 'nightly');
      assert.equal(run.workingDir, 'e2e');
      assert.equal(run.configArg, 'config/my.config.ts');
      assert.deepEqual(run.ci, { runId: '77', attempt: 2, runNumber: 5, workflow: 'nightly', url: 'https://github.com/o/r/actions/runs/77' });
      assert.deepEqual([run.branch, run.sha, run.repository], ['main', 'abc', 'o/r']);
      assert.match(run.startedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
      assert.equal(tests[0]!.file, 'e2e/tests/a.spec.ts');
    }));
});
