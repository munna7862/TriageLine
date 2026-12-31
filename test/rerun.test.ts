import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { rerunCommand } from '../src/core/rerun.ts';
import { retryLosses } from '../src/core/retry.ts';
import { retryText } from '../src/page/format.ts';
import { record } from './helpers/build.ts';
import { configText, PLAYWRIGHT_CLI, Project } from './helpers/project.ts';

const command = (tests: Parameters<typeof record>[0][], run = {}) => rerunCommand({ workingDir: '', configArg: null, ...run }, tests.map((test) => record(test)));

test('places, projects and the config', () => {
  assert.deepEqual(command([{ file: 'tests/a.spec.ts', line: 3, project: 'chromium' }, { file: 'tests/b.spec.ts', line: null, project: 'Mobile Safari' }]), {
    command: 'npx playwright test --project="chromium" --project="Mobile Safari" tests/a.spec.ts:3 tests/b.spec.ts', workingDir: null,
  });
  assert.equal(command([{ line: 3 }, { line: 3 }])?.command, 'npx playwright test tests/a.spec.ts:3', 'no duplicates, and no --project for an empty name');
  assert.equal(command([{ project: 'a' }, { project: 'b"; rm' }])?.command, 'npx playwright test tests/a.spec.ts:1', 'one odd name leaves all projects out');
  assert.equal(command([{}], { configArg: 'e2e/pw.config.ts' })?.command, 'npx playwright test -c e2e/pw.config.ts tests/a.spec.ts:1');
  assert.equal(command([{}], { configArg: 'my tests/pw.config.ts' })?.command, 'npx playwright test -c "my tests/pw.config.ts" tests/a.spec.ts:1');
  for (const configArg of ['a$(x).ts', 'a"b.ts', 'a;b', 'ä.ts', '%PATH%']) assert.equal(command([{}], { configArg }), null, configArg);
  assert.equal(command([]), null);
});

test('files are written as seen from the working folder, with a dot for every special character', () => {
  const file = (name: string, workingDir = '') => command([{ file: name, line: 1 }], { workingDir })?.command.replace('npx playwright test ', '');
  assert.equal(file('e2e/tests/a.spec.ts', 'e2e'), 'tests/a.spec.ts:1');
  assert.equal(file('other/a.spec.ts', 'e2e/x'), 'other/a.spec.ts:1');
  assert.equal(file('e2e/y/a.spec.ts', 'e2e/x'), 'y/a.spec.ts:1');
  assert.equal(file("t/[id] $(x) `&|'é.spec.ts"), 't/.id....x........spec.ts:1');
  assert.equal(command([{}], { workingDir: 'e2e' })?.workingDir, 'e2e');
});

test('more than 20 places become files without lines', () => {
  const tests = (count: number) => Array.from({ length: count }, (_, index) => ({ line: index + 1 }));
  assert.equal(command(tests(20))?.command.split(' ').length, 23);
  assert.equal(command(tests(21))?.command, 'npx playwright test tests/a.spec.ts');
});

test('retry time in words', () => {
  const tests = [{ status: 'flaky', retryMs: 120_000 }, { status: 'failed', retryMs: 80_000 }, { status: 'passed', retryMs: 0 }] as const;
  assert.equal(retryText(retryLosses([...tests])), 'Retries used 3 min 20 s of test time: 2 min on flaky tests, 1 min 20 s on failed tests.');
  assert.equal(retryText(retryLosses([tests[0]])), 'Retries used 2 min of test time: 2 min on flaky tests.');
  assert.equal(retryText(retryLosses([tests[2]])), null);
});

/** Runs the command as a person would: through the shell of the system. */
function runInShell(text: string, cwd: string): Promise<string[]> {
  const line = `${text.replace(/^npx playwright/, `"${process.execPath}" "${PLAYWRIGHT_CLI}"`)} --reporter=json`;
  return new Promise((resolve, reject) => {
    const child = spawn(line, { cwd, shell: true, windowsHide: true });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.on('error', reject);
    child.on('close', () => {
      const names: string[] = [];
      type Suite = { suites?: Suite[]; specs: { title: string; tests: { projectName: string }[] }[] };
      const walk = (suite: Suite) => {
        for (const spec of suite.specs) for (const item of spec.tests) names.push(`${item.projectName}: ${spec.title}`);
        for (const inner of suite.suites ?? []) walk(inner);
      };
      for (const suite of (JSON.parse(out.slice(out.indexOf('{'))) as { suites: Suite[] }).suites) walk(suite);
      resolve(names.sort());
    });
  });
}

test('the command really runs the tests of the group, also with awkward names', async () => {
  const head = "import { test, expect } from '@playwright/test';\n";
  const project = new Project('rerun', {
    'app/my config/pw.config.ts': configText("projects: [{ name: 'one' }, { name: 'second one' }],").replace("testDir: 'tests'", "testDir: '../..'"),
    'app/tests/[id] $HOME (1).spec.ts': `${head}test('odd file', () => { expect(1).toBe(2); });\ntest('passes in the odd file', () => {});\n`,
    'other/outside.spec.ts': `${head}test('outside the working folder', () => { expect(1).toBe(2); });\n`,
    'app/tests/helper.ts': `${head}export const declare = () => test('declared in a helper', () => { expect(1).toBe(2); });\n`,
    'app/tests/helped.spec.ts': `${head}import { declare } from './helper.ts';\ndeclare();\ntest('same file as the helper test', () => {});\n`,
    'app/tests/neighbour.spec.ts': `${head}test('neighbour', () => {});\n`,
  });
  try {
    await project.playwright(['test', '-c', 'my config/pw.config.ts'], { cwd: project.path('app') });
    const { run, tests } = project.run('app/my config/triageline-results/run.json');
    assert.equal(tests.length, 12);
    const failed = tests.filter((item) => item.status === 'failed');
    const rerun = rerunCommand(run, failed)!;
    assert.equal(rerun.workingDir, 'app');
    const start = 'npx playwright test -c "my config/pw.config.ts" --project="one" --project="second one" ';
    assert.ok(rerun.command.startsWith(start), rerun.command);
    // The order of the files is the order of the run.
    assert.deepEqual(rerun.command.slice(start.length).split(' ').sort(), ['other/outside.spec.ts:2', 'tests/.id...HOME..1..spec.ts:2', 'tests/helped.spec.ts']);
    const wanted = ['odd file', 'outside the working folder', 'declared in a helper'];
    // Without a line, the whole file runs. Nothing else does.
    const explained = ['same file as the helper test'];
    const expected = ['one', 'second one'].flatMap((name) => [...wanted, ...explained].map((title) => `${name}: ${title}`)).sort();
    assert.deepEqual(await runInShell(rerun.command, project.path('app')), expected);
  } finally {
    project.remove();
  }
});
