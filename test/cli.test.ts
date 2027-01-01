import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { RunFile } from '../src/types.ts';
import { attempt, record, TEXT } from './helpers/build.ts';
import { configText, Project, ROOT, runNode } from './helpers/project.ts';

const CLI = join(ROOT, 'src', 'cli.ts');
const runFile = (failed: boolean, change: Partial<RunFile['run']> = {}): string => JSON.stringify({
  schemaVersion: 1, tool: '0', globalErrors: [], tests: [failed ? record({ title: 'a', failure: attempt(TEXT.value()) }) : record({ title: 'a' })],
  run: {
    suite: 'default', startedAt: '2027-01-01T00:00:00.000Z', durationMs: 1, playwrightVersion: null, runnerStatus: failed ? 'failed' : 'passed', shard: null, missingShards: [],
    ci: null, branch: null, sha: null, repository: null, workingDir: '', configArg: null, ...change,
  },
});

describe('cli', { concurrency: 4 }, () => {
  let project: Project;
  before(() => {
    project = new Project('cli', {
      'triageline-results/run.json': runFile(true),
      'passed.json': runFile(false),
      'incomplete.json': runFile(false, { runnerStatus: 'interrupted' }),
      'other.json': '{ "schemaVersion": 2 }',
      'broken.json': '{',
      'bad.config.json': '{ "minTest": 1 }',
      'min.config.json': '{ "minTests": 5 }',
      'rule.config.json': '{ "rules": [{ "id": "mine", "match": { "title": "a" }, "cause": "test-data" }] }',
    });
  });
  after(() => project.remove());
  const cli = (...args: string[]) => runNode([CLI, ...args], { cwd: project.dir });

  const CODES: [args: string[], code: number, output: RegExp][] = [
    [['check'], 1, /^Needs attention: 1 failed test in 1 group/],
    [['check', '--input', 'passed.json'], 0, /^Passed: No failed tests in 1 test\./],
    [['check', '--input', 'passed.json', '--config', 'min.config.json'], 1, /^Incomplete: .*\n- Only 1 test found, at least 5 expected/],
    [['check', '--input', 'incomplete.json'], 1, /- The run was interrupted/],
    [['check', '--input', 'none.json'], 2, /none\.json does not exist/],
    [['check', '--input', 'other.json'], 2, /other\.json is not a run file of this version/],
    [['check', '--input', 'broken.json'], 2, /broken\.json cannot be read/],
    [['check', '--config', 'bad.config.json'], 2, /"minTest" is not a known key/],
    [['check', '--config', 'none.config.json'], 2, /none\.config\.json does not exist/],
    [['check', '--inptu', 'x'], 2, /--inptu/],
    [['report', '--out', 'out'], 0, /Report: out\/report\.html$/m],
    [['report', '--input', 'none.json'], 2, /does not exist/],
    [['init'], 0, /triageline\/reporter[\s\S]*mergeTests[\s\S]*\.gitignore/],
    [['--help'], 0, /triageline check/],
    [['publish', '--help'], 0, /triageline check/],
    [['help'], 0, /triageline check/],
    [['--version'], 0, /^\d+\.\d+\.\d+$/m],
    [['chekc'], 2, /Unknown command "chekc"/],
    [[], 2, /No command/],
  ];
  for (const [args, code, output] of CODES) {
    test(`triageline ${args.join(' ')} exits ${code}`, async () => {
      const result = await cli(...args);
      assert.equal(result.code, code, result.stderr);
      assert.match(code === 2 ? result.stderr : result.stdout, output);
      assert.doesNotMatch(result.stderr, /^\s+at /m, 'no stack trace');
    });
  }

  test('report writes next to its input, and uses the config', async () => {
    assert.equal((await cli('report', '--config', 'rule.config.json')).code, 0);
    assert.match(readFileSync(project.path('triageline-results/report.html'), 'utf8'), /Matched your rule mine\./);
  });

  test('the reporter uses the config file next to the Playwright config, and its own options first', async () => {
    const own = new Project('config', {
      'app/playwright.config.ts': configText('', '{ minTests: 2 }'),
      'app/tests/a.spec.ts': "import { test, expect } from '@playwright/test';\ntest('a', () => { expect('ACCT-1 hunter').toBe('x'); });\n",
      'app/triageline.config.json': JSON.stringify({ suite: 'from-file', minTests: 1, redact: ['/ACCT-\\d+/'], rules: [{ id: 'mine', match: { title: 'a' }, cause: 'test-data' }] }),
      'summary.md': '',
    });
    try {
      const env = { GITHUB_STEP_SUMMARY: own.path('summary.md') };
      const first = await own.playwright(['test', '-c', 'app'], { env });
      const run = own.run('app/triageline-results/run.json');
      assert.equal(run.run.suite, 'from-file');
      assert.equal(run.tests[0]!.failure!.error!.received, '"[hidden] hunter"');
      assert.match(first.stdout, /1 failed test in 1 group \(1 named, 0 to investigate\)\. Incomplete: Only 1 test found, at least 2 expected\./);
      const summary = readFileSync(own.path('summary.md'), 'utf8');
      assert.match(summary, /^## Incomplete: from-file$/m);
      assert.match(summary, /\| 1 \| Test data \|/);

      const second = await own.playwright(['test', '-c', 'app', '--shard=1/1'], { env: { ...env, TRIAGELINE_SUITE: 'from-env' } });
      assert.equal(second.code, 1);
      assert.equal(own.run('app/triageline-results/run.json').run.suite, 'from-env');

      writeFileSync(own.path('app/triageline.config.json'), '{ "redcat": ["x"] }');
      const third = await own.playwright(['test', '-c', 'app']);
      assert.equal(third.code, 1);
      assert.match(third.stderr, /\[triageline\] triageline\.config\.json: "redcat" is not a known key/);
      const hidden = own.run('app/triageline-results/run.json');
      assert.equal(hidden.run.suite, 'default');
      assert.doesNotMatch(JSON.stringify(hidden), /hunter/);
    } finally {
      own.remove();
    }
  });

  test('a sharded run writes no job summary', async () => {
    const own = new Project('sharded', {
      'playwright.config.ts': configText(), 'summary.md': '',
      'tests/a.spec.ts': "import { test } from '@playwright/test';\ntest('a', () => {});\n", 'tests/b.spec.ts': "import { test } from '@playwright/test';\ntest('b', () => {});\n",
    });
    try {
      await own.playwright(['test', '--shard=1/2'], { env: { GITHUB_STEP_SUMMARY: own.path('summary.md') } });
      assert.equal(own.run().tests.length, 1);
      assert.equal(readFileSync(own.path('summary.md'), 'utf8'), '');
    } finally {
      own.remove();
    }
  });
});
