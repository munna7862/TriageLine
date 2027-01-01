/** Shards become one run (docs/PLAN.md 7.8). */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { analyse } from '../src/core/analyse.ts';
import { mergeRuns } from '../src/core/merge.ts';
import type { RunFile, RunInfo, TestRecord } from '../src/types.ts';
import { attempt, call, record, runFile, TEXT } from './helpers/build.ts';
import { configText, Project, ROOT, runNode } from './helpers/project.ts';

const shard = (current: number, tests: TestRecord[] = [record()], run: Partial<RunInfo> = {}, globalErrors: string[] = []): RunFile =>
  runFile(tests, { shard: { current, total: 4 }, sha: 'abc', startedAt: `2027-01-01T00:0${current}:00.000Z`, durationMs: 60_000, ...run }, globalErrors);

test('four shards become one run', () => {
  const ci = { runId: '7', attempt: 1, runNumber: 5, workflow: 'w', url: 'u' };
  const merged = mergeRuns([
    shard(3, [record({ title: 'c' })], { ci }),
    shard(1, [record({ title: 'a' })], { ci, workingDir: 'first', configArg: 'x.ts' }),
    shard(2, [record({ title: 'b' })], { ci: { ...ci, attempt: 2 }, durationMs: 600_000 }, ['Error: x']),
    shard(4, [record({ title: 'd' })], { ci }, ['Error: x']),
  ]);
  assert.deepEqual(merged.tests.map((item) => item.title), ['a', 'b', 'c', 'd']);
  assert.deepEqual(merged.globalErrors, ['Error: x'], 'the same error in two shards is one error');
  assert.equal(merged.run.startedAt, '2027-01-01T00:01:00.000Z');
  assert.equal(merged.run.durationMs, 11 * 60_000, 'until the latest end');
  assert.equal(merged.run.ci?.attempt, 2);
  assert.deepEqual([merged.run.workingDir, merged.run.configArg, merged.run.missingShards], ['first', 'x.ts', []]);
  assert.deepEqual(merged.run.shard, { current: 0, total: 4 });
});

test('a missing shard makes the run incomplete', () => {
  const merged = mergeRuns([shard(1), shard(2), shard(4)]);
  assert.deepEqual(merged.run.missingShards, [3]);
  const result = analyse(merged);
  assert.equal(result.verdict, 'incomplete');
  assert.deepEqual(result.verdictReasons, ['Shard 3 of 4 is missing']);
});

test('an empty shard is fine', () => {
  const merged = mergeRuns([shard(1), shard(2, []), shard(3), shard(4)]);
  assert.equal(merged.tests.length, 3);
  assert.equal(analyse(merged).verdict, 'passed');
});

test('a shard that was run again replaces its first run', () => {
  const failed = record({ title: 'x', failure: attempt(TEXT.value()) });
  const again = shard(2, [record({ title: 'x' })], { startedAt: '2027-01-01T03:00:00.000Z' });
  const files = [shard(1), shard(2, [failed], { runnerStatus: 'failed' }), shard(3), shard(4)];
  for (const order of [[...files, again], [again, ...files]]) {
    const merged = mergeRuns(order);
    assert.equal(merged.tests.length, 4);
    assert.equal(analyse(merged).verdict, 'passed');
  }
});

test('the worst runner status wins', () => {
  const worst = (...list: RunInfo['runnerStatus'][]) => mergeRuns(list.map((runnerStatus, index) => shard(index + 1, [], { runnerStatus }))).run.runnerStatus;
  assert.equal(worst('passed', 'passed'), 'passed');
  assert.equal(worst('passed', 'failed', 'passed'), 'failed');
  assert.equal(worst('failed', 'timedout'), 'timedout');
  assert.equal(worst('timedout', 'interrupted', 'failed'), 'interrupted');
});

test('files that do not belong together are refused, and the difference is named', () => {
  const refused = (files: RunFile[], text: RegExp) => assert.throws(() => mergeRuns(files), text);
  refused([shard(1), shard(2, [], { sha: 'def' })], /different commits: abc, def/);
  refused([shard(1), shard(2, [], { sha: null })], /different commits: abc, not known/);
  refused([shard(1), shard(2, [], { suite: 'other' })], /different suites: default, other/);
  refused([shard(1), shard(2, [], { shard: { current: 2, total: 3 } })], /different numbers of shards: 4, 3/);
  refused([shard(1), shard(2, [], { shard: null })], /different numbers of shards: 4, none/);
  refused([shard(1, [], { shard: null }), shard(2, [], { shard: null })], /separate runs.*suite/i);
  refused([], /no run/i);
});

test('one run without shard information stays as it is', () => {
  const run = runFile([record()], {});
  assert.deepEqual(mergeRuns([run]), run);
});

test('a setup test that ran in every shard counts once, with its worst result', () => {
  const setup = (status: TestRecord['status']) => record({ id: 'setup', title: 'login', status, failure: status === 'failed' ? attempt(TEXT.value()) : null });
  const statusOf = (...list: TestRecord['status'][]) => {
    const merged = mergeRuns(list.map((status, index) => shard(index + 1, [setup(status)])));
    assert.equal(merged.tests.length, 1);
    return merged.tests[0]!.status;
  };
  assert.equal(statusOf('passed', 'passed'), 'passed');
  assert.equal(statusOf('passed', 'failed', 'passed'), 'failed');
  assert.equal(statusOf('flaky', 'passed'), 'flaky');
  assert.equal(statusOf('passed', 'not-run'), 'not-run');
  assert.equal(statusOf('interrupted', 'failed'), 'failed');
});

test('files of two CI runs are refused, also for the same commit', () => {
  const ci = (runId: string) => ({ ci: { runId, attempt: 1, runNumber: 5, workflow: 'w', url: 'u' } });
  assert.throws(() => mergeRuns([shard(1, [], ci('7')), shard(2, [], ci('8'))]), /different CI runs: 7, 8/);
  assert.equal(mergeRuns([shard(1, [], ci('7')), shard(2, [], ci('7'))]).run.missingShards.length, 2);
});

describe('triageline merge', { concurrency: 4 }, () => {
  const CLI = join(ROOT, 'src', 'cli.ts');
  const merge = (project: Project, args: string[], env = {}) => runNode([CLI, 'merge', ...args], { cwd: project.dir, env });
  const withProject = async (name: string, files: Record<string, string>, body: (project: Project) => Promise<void>) => {
    const project = new Project(name, files);
    try { await body(project); } finally { project.remove(); }
  };
  const text = JSON.stringify;

  test('writes run.json, the report and a job summary', () => withProject('merge', {
    'shards/triageline-1/run.json': text(shard(1, [record({ failure: attempt(TEXT.missing(), { calls: [call(500)] }) })], { runnerStatus: 'failed' })),
    'shards/triageline-2/run.json': text(shard(2)), 'shards/triageline-3/run.json': text(shard(3)),
    'shards/triageline-3/report.html': 'x', 'summary.md': '',
    'triageline.config.json': '{ "rules": [{ "id": "mine", "match": { "endpoint": "/api/cart" }, "cause": "product" }] }',
  }, async (project) => {
    const result = await merge(project, ['shards'], { GITHUB_STEP_SUMMARY: project.path('summary.md') });
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /\[triageline\] Merged 3 of 4 shards\. 1 failed test in 1 group .*Incomplete: Shard 4 of 4 is missing\. Report: triageline-results\/report\.html/);
    assert.equal(project.run().tests.length, 3);
    const page = readFileSync(project.path('triageline-results/report.html'), 'utf8');
    assert.match(page, /Matched your rule mine\./);
    assert.match(page, /4 shards/);
    assert.match(readFileSync(project.path('summary.md'), 'utf8'), /^## Incomplete: default$/m);
    // The result is no shard, so a second merge that also finds it gives the same.
    assert.equal((await merge(project, ['.', '--out', 'again'])).code, 0);
    assert.deepEqual(project.run('again/run.json'), project.run());
  }));

  test('bad input exits 2 and writes nothing', () => withProject('merge-bad', {
    'empty/x.txt': '', 'two/a/run.json': text(runFile([], {})), 'two/b/run.json': text(runFile([], {})), 'broken/run.json': '{',
  }, async (project) => {
    for (const [args, error] of [
      [[], /which folder/i], [['none'], /none does not exist/], [['empty'], /No run\.json .* empty/], [['two'], /separate runs/],
      [['broken'], /broken\/run\.json cannot be read/],
    ] as const) {
      const result = await merge(project, [...args]);
      assert.equal(result.code, 2, args.join());
      assert.match(result.stderr, error);
      assert.doesNotMatch(result.stderr, /^\s+at /m);
    }
    assert.equal(project.has('triageline-results'), false);
  }));

  test('a file of another version is skipped with one line, and its shard counts as missing', () => withProject('merge-version', {
    'shards/1/run.json': text(shard(1, [], { shard: { current: 1, total: 2 } })), 'shards/2/run.json': '{ "schemaVersion": 2 }',
  }, async (project) => {
    const result = await merge(project, ['shards']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stderr, /shards\/2\/run\.json .*skipped/);
    assert.deepEqual(project.run().run.missingShards, [2]);
  }));

  test('a cut-off file counts as a missing shard', () => withProject('merge-cut', {
    'shards/1/run.json': text(shard(1, [], { shard: { current: 1, total: 2 } })), 'shards/2/run.json': '{ "schemaVersion": 1, "ru', 'plain/1/run.json': text(runFile([])), 'plain/2/run.json': '{',
  }, async (project) => {
    const result = await merge(project, ['shards']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stderr, /shards\/2\/run\.json cannot be read.*skipped/);
    assert.deepEqual(project.run().run.missingShards, [2]);
    const plain = await merge(project, ['plain', '--out', 'plain-out']);
    assert.equal(plain.code, 2, 'without shard numbers nobody would see that something is missing');
    assert.equal(project.has('plain-out'), false);
  }));

  test('minTests and reportUrl of the reporter also count after a merge', () => withProject('merge-options', {
    'shards/1/run.json': text({ ...shard(1, [record()], { shard: { current: 1, total: 1 } }), options: { minTests: 5, reportUrl: 'https://report.test/{suite}' } }),
  }, async (project) => {
    const result = await merge(project, ['shards']);
    assert.match(result.stdout, /Incomplete: Only 1 test found, at least 5 expected/);
    assert.match(readFileSync(project.path('triageline-results/report.html'), 'utf8'), /https:\/\/report\.test\/default/);
  }));

  test('two real shards give the same groups as one run', () => withProject('merge-real', {
    'playwright.config.ts': configText("projects: [{ name: 'setup', testMatch: /setup\\.ts/ }, { name: 'app', dependencies: ['setup'], testMatch: /spec\\.ts/ }],"),
    'helper.ts': "import { expect } from '@playwright/test';\nexport const check = (n: number) => { expect(n, 'total').toBe(0); };\n",
    'tests/login.setup.ts': "import { test } from '@playwright/test';\ntest('login', () => {});\n",
    ...Object.fromEntries(['a', 'b', 'c', 'd'].map((name) => [`tests/${name}.spec.ts`,
      `import { test, expect } from '@playwright/test';\nimport { check } from '../helper';\ntest('shared ${name}', () => check(1));\ntest('own ${name}', () => { expect('${name}').toBe('x'); });\ntest('fine ${name}', () => {});\n`])),
  }, async (project) => {
    for (const number of [1, 2]) {
      await project.playwright(['test', `--shard=${number}/2`]);
      mkdirSync(dirname(project.path(`shards/${number}/run.json`)), { recursive: true });
      renameSync(project.path('triageline-results/run.json'), project.path(`shards/${number}/run.json`));
    }
    await project.playwright(['test']);
    const whole = analyse(project.run());
    assert.equal((await merge(project, ['shards', '--out', 'merged'])).code, 0);
    const merged = analyse(project.run('merged/run.json'));
    assert.equal(whole.groups.length, 5);
    assert.deepEqual(merged.groups, whole.groups);
    assert.deepEqual([merged.counts, merged.verdict], [whole.counts, whole.verdict]);
  }));
});
