import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, type Expected, formatScore, score } from '../bench/score.ts';
import { analyse } from '../src/core/analyse.ts';
import type { RunFile } from '../src/types.ts';
import { attempt, call, record, TEXT } from './helpers/build.ts';

const file: RunFile = {
  schemaVersion: 1, tool: '0', globalErrors: [],
  run: {
    suite: 'x', startedAt: '2027-01-01T00:00:00.000Z', durationMs: 1, playwrightVersion: null, runnerStatus: 'failed', shard: null, missingShards: [],
    ci: null, branch: null, sha: null, repository: null, workingDir: '', configArg: null,
  },
  tests: [
    record({ title: 'a', failure: attempt(TEXT.missing(), { calls: [call(500)] }) }),
    record({ title: 'b', failure: attempt(TEXT.missing(), { calls: [call(500)] }) }),
    record({ title: 'c', failure: attempt(TEXT.value()) }),
    record({ title: 'd' }),
  ],
};
const run = analyse(file);
const RIGHT: Record<string, Expected> = {
  a: { truth: 'product', status: 'failed', rule: 'api-5xx', cause: 'product', group: 'api', evidence: ['500'], locationFile: undefined },
  b: { truth: 'environment', status: 'failed', rule: 'api-5xx', cause: 'product', group: 'api' },
  c: { truth: 'test-data', status: 'failed', rule: 'value-mismatch', cause: 'unknown', group: 'c' },
  d: { truth: 'product', status: 'passed', rule: null, cause: null, group: null },
};
const change = (title: string, values: Partial<Expected>) => compare(run, { ...RIGHT, [title]: { ...RIGHT[title]!, ...values } });

test('no differences when everything is as listed', () => assert.deepEqual(compare(run, RIGHT), []));

test('every kind of difference is found', () => {
  assert.match(change('a', { status: 'flaky' }).join(), /a: status is "failed", expected "flaky"/);
  assert.match(change('a', { rule: 'api-gateway' }).join(), /rule/);
  assert.match(change('a', { cause: 'unknown' }).join(), /cause/);
  assert.match(change('a', { evidence: ['503'] }).join(), /evidence/);
  assert.match(change('c', { locator: 'x' }).join(), /locator/);
  assert.match(change('c', { locationFile: 'x' }).join(), /location/);
  assert.match(change('b', { group: 'other' }).join(), /is in one group with "api", expected "other"/);
  assert.match(change('c', { group: 'api' }).join(), /not in one group/);
  assert.match(change('c', { group: null }).join(), /group/);
  assert.match(change('d', { group: 'd' }).join(), /group/);
  const { d, ...missing } = RIGHT;
  assert.match(compare(run, missing).join(), /d: not listed/);
  assert.match(compare(run, { ...RIGHT, e: d! }).join(), /e: did not run/);
});

test('precision counts named causes only, coverage counts all failures', () => {
  const result = score(run.tests, (item) => RIGHT[item.title]!.truth);
  assert.deepEqual([result.failures, result.named, result.right], [3, 2, 1]);
  assert.deepEqual(result.wrong, [{ title: 'b', truth: 'environment', cause: 'product' }]);
  const text = formatScore(result);
  assert.match(text, /Precision: 50\.0% \(1 of 2 /);
  assert.match(text, /Coverage: {2}66\.7% \(2 of 3 /);
  assert.match(text, /WRONG b: named product, really environment/);
  assert.match(formatScore(score([], () => 'unknown')), /Precision: no cases/);
});
