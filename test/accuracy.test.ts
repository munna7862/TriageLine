import assert from 'node:assert/strict';
import { test } from 'node:test';
import { putSection, sectionText } from '../bench/accuracy.ts';
import { blindProblems, heldoutProblems, type Truth } from '../bench/checks.ts';
import { score } from '../bench/score.ts';
import { analyse } from '../src/core/analyse.ts';
import { attempt, record, runFile, TEXT } from './helpers/build.ts';

const diagnosed = (title: string, message: string) => analyse(runFile([record({ title, failure: attempt(message) })])).tests[0]!;

const TRUTH: Truth = { a: { cause: 'product', why: '' }, b: { cause: 'test-data', why: '' } };
const a = diagnosed('a', TEXT.value());
const b = diagnosed('b', TEXT.value());
const problems = (tests = [a, b], truth: unknown = TRUTH, globalErrors: string[] = []) => blindProblems(tests, truth as Truth, globalErrors).join('\n');

test('a run that fits truth.json has no problems', () => assert.equal(problems(), ''));
test('a label that is no cause is refused', () => assert.match(problems([a, b], { ...TRUTH, b: { cause: 'testdata', why: '' } }), /b: "testdata" is no cause/));
test('a test that did not run, passed or is not listed is refused', () => {
  assert.match(problems([a]), /b: did not fail/);
  assert.match(problems([a, { ...b, diagnosis: null }]), /b: did not fail/);
  assert.match(problems([a, b, diagnosed('c', TEXT.value())]), /c: is not in truth\.json/);
  assert.match(problems([a, b, { ...diagnosed('c', TEXT.value()), diagnosis: null }]), /c: is not in truth\.json/);
});
test('two tests with one title are refused', () => assert.match(problems([a, b, b]), /b: ran 2 times/));
test('an error outside the tests is refused', () => assert.match(problems([a, b], TRUTH, ['Error: no server']), /no server/));
test('a browser that is missing or does not start is refused', () => {
  for (const text of ["Error: browserType.launch: Executable doesn't exist at /x", 'Error: browserType.launch: Target page, context or browser has been closed']) {
    assert.match(problems([a, diagnosed('b', text)]), /b: the browser did not start/);
  }
});

test('the api fault set needs about as many faults and failures as planned', () => {
  assert.deepEqual(heldoutProblems({ applicable: 40, failures: 20 }), []);
  assert.equal(heldoutProblems({ applicable: 12, failures: 20 }).length, 1);
  assert.equal(heldoutProblems({ applicable: 40, failures: 4 }).length, 1);
});

const text = (title: string) => sectionText({ title, about: 'About.', score: score([a, b], (each) => TRUTH[each.title]!.cause), playwright: '1.2.3', limits: 'Only two cases.' });
test('a section has the counts, the table, the limit, the date, the commit and the version', () => {
  for (const part of [/0 of 0 named causes are right/, /0 of 2 failures got a name/, /\| test-data \| 0 \| 0 \| 0 \| 0 \| 1 \|/, /\*\*Limits\.\*\* Only two cases\./, /Measured on \d{4}-\d\d-\d\d with commit `[0-9a-f]{10}`/, /Playwright 1\.2\.3/]) {
    assert.match(text('Blind set'), part);
  }
});
test('a new section replaces only the old one of the same name', () => {
  const first = putSection(putSection(null, 'blind', 'ONE'), 'heldout', 'TWO');
  const second = putSection(first.replaceAll('\n', '\r\n'), 'blind', 'THREE');
  assert.match(second, /^# Accuracy/);
  assert.doesNotMatch(second, /ONE/);
  assert.match(second, /THREE[\s\S]*TWO/);
  assert.equal(putSection(second, 'blind', 'ONE'), first);
});
