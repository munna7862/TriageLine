import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decisiveCall, diagnose } from '../src/core/cause.ts';
import { parseError, primaryIndex } from '../src/core/parse.ts';
import { attempt, call, TEXT } from './helpers/build.ts';
import { EXPECTED } from './samples/expected.ts';
import { SAMPLE_MASK, VERSIONS } from './samples/load.ts';

const rule = (...args: Parameters<typeof attempt>) => diagnose(attempt(...args)).rule;
const named = (...args: Parameters<typeof attempt>) => {
  const { rule, cause, lean } = diagnose(attempt(...args));
  return [rule, cause, lean];
};

test('rule 2: a test.fail() that passed', () => assert.deepEqual(named(null), ['passed-unexpectedly', 'unknown', null]));
test('rule 3: the browser is missing', () => assert.deepEqual(named(TEXT.noBrowser), ['browser-missing', 'environment', null]));
test('rule 4: the app cannot be reached', () => {
  assert.deepEqual(named(TEXT.refused()), ['app-unreachable', 'environment', null]);
  for (const code of ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN']) {
    assert.equal(rule(`Error: apiRequestContext.get: connect ${code} 127.0.0.1:4998`), 'app-unreachable');
  }
  // Codes that say nothing about the connection.
  assert.equal(rule('Error: page.goto: net::ERR_ABORTED at http://localhost/'), 'unrecognised');
  assert.equal(rule('Error: page.goto: net::ERR_CERT_AUTHORITY_INVALID at https://localhost/'), 'unrecognised');
});
test('rule 5: strict mode', () => {
  assert.deepEqual(named(TEXT.strict()), ['strict-mode', 'test-code', null]);
  assert.equal(rule(TEXT.strictExpect()), 'strict-mode');
});
test('rule 6: a call without an answer', () => assert.deepEqual(named(TEXT.missing(), { calls: [call(null)] }), ['api-no-response', 'environment', null]));
test('rule 7: 502, 503 and 504', () => {
  for (const status of [502, 503, 504]) assert.deepEqual(named(TEXT.missing(), { calls: [call(status)] }), ['api-gateway', 'environment', null]);
});
test('rule 8: any other 5xx', () => {
  for (const status of [500, 501, 505]) assert.deepEqual(named(TEXT.missing(), { calls: [call(status)] }), ['api-5xx', 'product', null]);
});
test('rule 9: the test itself received a 5xx', () => {
  assert.deepEqual(named(TEXT.value('200', '500')), ['status-5xx', 'product', null]);
  assert.deepEqual(named(TEXT.value('200', '503')), ['status-5xx', 'environment', null]);
});
test('rule 10: a name that does not exist', () => assert.deepEqual(named('ReferenceError: total is not defined'), ['undefined-name', 'test-code', null]));
test('rule 11: a script error stays unknown', () => {
  for (const kind of ['TypeError', 'SyntaxError', 'RangeError']) assert.deepEqual(named(`${kind}: x`), ['script-error', 'unknown', 'test-code']);
});
test('rule 12: screenshots', () => {
  assert.deepEqual(named('Error: expect(page).toHaveScreenshot(expected) failed'), ['visual', 'unknown', null]);
  assert.equal(rule("Error: A snapshot doesn't exist at a.png, writing actual."), 'visual');
  assert.equal(rule('Error: expect(string).toMatchSnapshot(expected) failed'), 'visual');
});
test('rule 13: found, but not ready', () => assert.deepEqual(named(TEXT.notReady()), ['element-not-ready', 'unknown', null]));
test('rule 14: a missing element stays unknown', () => {
  assert.deepEqual(named(TEXT.missing()), ['element-missing', 'unknown', 'test-code']);
  assert.deepEqual(named(TEXT.notFound()), ['element-missing', 'unknown', 'test-code']);
});
test('rule 15: a wrong value', () => assert.deepEqual(named(TEXT.mismatch()), ['value-mismatch', 'unknown', null]));

test('rule 16: unknown text never gets a named cause', () => {
  const words = ['total', 'broken', 'server', 'environment', 'timeout', 'product', 'data', 'test', 'network', '500', '503', 'error', 'failed', '\n', ':', 'expected'];
  let seed = 7;
  const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
  for (let i = 0; i < 500; i++) {
    const text = Array.from({ length: 1 + next(12) }, () => words[next(words.length)]).join(' ');
    const result = diagnose(attempt(`Error: ${text}`));
    assert.equal(result.cause, 'unknown', text);
    assert.equal(result.lean, null, text);
  }
  assert.equal(rule('Error: anything'), 'unrecognised');
  assert.equal(diagnose(attempt('', { status: 'failed' })).cause, 'unknown');
});

/** Neighbouring rules that can both match: the first one must win. */
const ORDER: [first: string, second: string, message: string, calls: ReturnType<typeof call>[]][] = [
  ['browser-missing', 'app-unreachable', `${TEXT.noBrowser}\nECONNREFUSED 127.0.0.1:1`, []],
  ['app-unreachable', 'strict-mode', `${TEXT.refused()}\nstrict mode violation: x resolved to 2`, []],
  ['app-unreachable', 'api-no-response', TEXT.refused(), [call(null)]],
  ['strict-mode', 'api-no-response', TEXT.strict(), [call(null)]],
  ['strict-mode', 'api-5xx', TEXT.strict(), [call(500)]],
  ['api-no-response', 'api-gateway', TEXT.missing(), [call(503), call(null)]],
  ['api-gateway', 'api-no-response', TEXT.missing(), [call(null), call(503)]],
  ['api-gateway', 'api-5xx', TEXT.missing(), [call(500), call(503)]],
  ['api-5xx', 'api-gateway', TEXT.missing(), [call(503), call(500)]],
  ['api-gateway', 'status-5xx', TEXT.value('200', '500'), [call(503)]],
  ['api-5xx', 'status-5xx', TEXT.value('200', '503'), [call(500)]],
  ['api-5xx', 'undefined-name', 'ReferenceError: x is not defined', [call(500)]],
  ['status-5xx', 'script-error', 'TypeError: status code 500', []],
  ['status-5xx', 'value-mismatch', TEXT.value('200', '500'), []],
  ['undefined-name', 'visual', 'ReferenceError: toHaveScreenshot is not defined', []],
  ['script-error', 'visual', 'TypeError: toMatchSnapshot is not a function', []],
  ['visual', 'element-missing', `${TEXT.notFound().replace('toBeVisible()', 'toHaveScreenshot(expected)')}`, []],
  ['visual', 'value-mismatch', 'Error: expect(page).toHaveScreenshot(expected) failed', []],
  ['element-missing', 'value-mismatch', TEXT.notFound(), []],
];
for (const [first, second, message, calls] of ORDER) {
  test(`order: ${first} before ${second}`, () => assert.equal(rule(message, { calls }), first));
}

test('a refused connection inside a check is not "app unreachable"', () => {
  assert.equal(rule(TEXT.mismatch("getByRole('alert')", '"Saved"', '"ECONNREFUSED"')), 'value-mismatch');
});

test('the decisive call: last one, without 4xx, cancelled, ignored and non-Chromium calls', () => {
  assert.equal(decisiveCall(null), null);
  assert.equal(decisiveCall([call(404), call(null, '/a', 'net::ERR_ABORTED'), call(null, '/a', 'NS_ERROR_FAILURE')]), null);
  assert.equal(decisiveCall([call(500, '/a'), call(503, '/b'), call(404, '/c')])?.path, '/b');
  assert.equal(decisiveCall([call(500, '/a'), call(503, '/telemetry')], (c) => c.path === '/telemetry')?.path, '/a');
  assert.equal(diagnose(attempt(TEXT.missing(), { calls: [call(500)] }), () => true).rule, 'element-missing');
});

test('reasons say what is known, and about API calls only what was seen', () => {
  const reason = (...args: Parameters<typeof attempt>) => diagnose(attempt(...args)).reason;
  assert.equal(reason(TEXT.missing(), { calls: [call(500)] }), 'GET /api/cart answered 500 during the test.');
  assert.equal(reason(TEXT.missing()), "getByRole('button', { name: 'Pay now' }) never appeared, and no API call of the page failed.");
  assert.equal(reason(TEXT.missing(), { calls: null }), "getByRole('button', { name: 'Pay now' }) never appeared. API calls were not recorded for this test.");
  assert.equal(reason(TEXT.missing(), { calls: [call(404)] }), "getByRole('button', { name: 'Pay now' }) never appeared.");
  assert.equal(reason(TEXT.mismatch()), 'The page showed "$0" but the test expected "$20", and no API call of the page failed.');
  assert.equal(reason(TEXT.value(), { calls: null }), 'The test got 2 but expected 1. API calls were not recorded for this test.');
  assert.equal(reason(TEXT.notReady()), "getByRole('button', { name: 'Go' }) was found, but the click did not finish. It may be disabled, hidden, covered, or waiting for something.");
});

for (const { version, samples } of VERSIONS) {
  test(`every sample of Playwright ${version} gives the expected rule, also without values`, () => {
    for (const sample of samples) {
      for (const storeValues of [true, false]) {
        const error = parseError(sample.errors[primaryIndex(sample.errors)]!, null, SAMPLE_MASK, storeValues);
        const result = diagnose({ ...attempt('x'), error, calls: null });
        assert.equal(result.rule, EXPECTED[sample.name]!.rule, `${sample.name}, storeValues ${storeValues}`);
      }
    }
  });
}

test('text that a test looked for never names a cause', () => {
  const rule = (message: string) => diagnose(attempt(message, { calls: [] })).rule;
  for (const words of ['Request failed with status code 500', 'ETIMEDOUT', 'net::ERR_CONNECTION_REFUSED', 'strict mode violation: a resolved to 2 elements', "Executable doesn't exist at /x"]) {
    const locator = `getByText('${words}')`;
    assert.equal(rule(TEXT.missing(locator)), 'element-missing', words);
    assert.equal(rule(TEXT.notFound(locator)), 'element-missing', words);
    assert.equal(rule(TEXT.mismatch(undefined, `"${words}"`)), 'value-mismatch', words);
  }
});
