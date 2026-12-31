import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseError, parseHeadline, primaryIndex } from '../src/core/parse.ts';
import { NO_MASK_OPTIONS } from '../src/core/text.ts';
import { EXPECTED } from './samples/expected.ts';
import { SAMPLE_MASK, VERSIONS } from './samples/load.ts';

const parse = (message: string, storeValues = true) => parseError({ message }, null, NO_MASK_OPTIONS, storeValues);

for (const { version, samples } of VERSIONS) {
  test(`every sample of Playwright ${version} gives the expected fields`, () => {
    assert.deepEqual(samples.map((sample) => sample.name).sort(), Object.keys(EXPECTED).sort());
    for (const sample of samples) {
      const { text, location, ...fields } = parseError(sample.errors[primaryIndex(sample.errors)]!, null, SAMPLE_MASK);
      // The browser folder has its version in its name.
      fields.headline = fields.headline.replace(/webkit-.*/, 'webkit');
      const { rule, ...expected } = EXPECTED[sample.name]!;
      assert.deepEqual(fields, {
        locator: null, matcher: null, action: null, expected: null, received: null,
        netCode: null, netTarget: null, httpStatus: null, elementFound: false, signals: [], ...expected,
      }, `${version} ${sample.name}`);
      assert.ok(text.length > 0 && text.length <= 2000);
    }
  });

  test(`nothing private from the samples of Playwright ${version} is stored`, () => {
    for (const sample of samples) {
      const stored = JSON.stringify(sample.errors.map((error) => [parseError(error, null, SAMPLE_MASK), parseHeadline(error, SAMPLE_MASK)]));
      assert.doesNotMatch(stored, /-secret|user-agent|content-type|\/repo|\\u001b|DOCTYPE|"card"[^}]*body/i, sample.name);
      assert.doesNotMatch(stored, /Call log|locator resolved to/i, sample.name);
    }
  });

  test(`storeValues: false leaves no value of Playwright ${version} behind`, () => {
    const byName = (name: string) => {
      const sample = samples.find((s) => s.name === name)!;
      return JSON.stringify(parseError(sample.errors[primaryIndex(sample.errors)]!, null, SAMPLE_MASK, false));
    };
    assert.doesNotMatch(byName('to-equal-diff'), /4111|4222|card/);
    assert.doesNotMatch(byName('click-strict'), /<button>|nth\(1\)/);
    assert.doesNotMatch(byName('to-have-text'), /\$0|\$20/);
    // The custom message can hold values too, so the expect( line is kept instead.
    assert.doesNotMatch(byName('custom-message'), /cart total/);
    assert.match(byName('to-have-text'), /"text":"Error: expect\(locator\)\.toHaveText\(expected\) failed"/);
  });
}

test('toBeOK keeps the request and status lines, without the query', () => {
  const sample = VERSIONS[0]!.samples.find((s) => s.name === 'api-to-be-ok')!;
  const { text } = parseError(sample.errors[0]!, null, SAMPLE_MASK);
  assert.deepEqual(text.split('\n').filter(Boolean), [
    'Error: expect(response).toBeOK() failed',
    '→ GET http://localhost:4555/api/cart',
    '← 500 Internal Server Error',
  ]);
});

test('the primary error is the first one that is not only a timeout', () => {
  const timeout = { message: '\u001b[31mTest timeout of 900ms exceeded.\u001b[39m' };
  assert.equal(primaryIndex([timeout, { message: 'Error: real' }]), 1);
  assert.equal(primaryIndex([timeout, timeout]), 0);
  assert.equal(primaryIndex([{ message: 'Error: real' }, timeout]), 0);
});

test('the cleaned text drops stack lines and is cut to 2000 characters', () => {
  assert.equal(parse('Error: boom\n    at run (/x/y.ts:1:2)\nmore').text, 'Error: boom\nmore');
  assert.equal(parse('x'.repeat(5000)).text.length, 2000);
  assert.equal(parse('x'.repeat(5000)).headline.length, 200);
});

test('a status is only read as a number, and only when success was expected', () => {
  const check = (expected: string, received: string, matcher = 'toBe') =>
    parse(`Error: expect(received).${matcher}(expected)\n\nExpected: ${expected}\nReceived: ${received}`).httpStatus;
  assert.equal(check('200', '500'), 500);
  assert.equal(check('204', '503', 'toStrictEqual'), 503);
  assert.equal(check('200', '404'), null);
  assert.equal(check('404', '500'), null);
  assert.equal(check('"200"', '"500"'), null);
  assert.equal(check('200', '500', 'toBeGreaterThan'), null);
  assert.equal(parse('AxiosError: Request failed with status code 502').httpStatus, 502);
  assert.equal(parse('AxiosError: Request failed with status code 404').httpStatus, null);
});

test('the network target is the first origin, or else host and port', () => {
  assert.equal(parse('Error: connect ECONNREFUSED 127.0.0.1:4998').netTarget, '127.0.0.1:4998');
  assert.equal(parse('Error: connect ECONNREFUSED ::1:4998').netTarget, '::1:4998');
  assert.equal(parse('Error: getaddrinfo ENOTFOUND shop.test').netTarget, null);
  assert.equal(parse('Error: page.goto: net::ERR_NAME_NOT_RESOLVED at https://shop.test/a').netTarget, 'https://shop.test');
});

test('an empty error does not break the parser', () => {
  assert.equal(parseError({}, null, NO_MASK_OPTIONS).headline, '');
});
