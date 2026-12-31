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
      assert.doesNotMatch(stored, /-secret|user-agent|content-type|\/repo|\\u001b|DOCTYPE|"boom"|\\"boom|4111-body|\"body\"/i, sample.name);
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

const BODY = [
  '{"error":"connect ECONNREFUSED 10.1.2.3:5432"}', '', 'Call log:', '  - imitation', 'Error: strict mode violation: body-secret resolved to 3 elements',
  'Error: element(s) not found', 'Expected: 200', 'Received: 500', '← 503 Back to body-secret', 'upstream failed with status code 503',
].join('\n');

test('nothing is read from a response body', () => {
  const nothing = { locator: null, expected: null, received: null, netCode: null, netTarget: null, elementFound: false, signals: [] };
  const request = (status: string) => parse(`Error: apiRequestContext.get: ${status}\nResponse text:\n${BODY}\nCall log:\n  - → GET http://localhost:1/\n    - x-a: b\n  - ← ${status}\n`);
  const missing = request('404 Not Found');
  const { text, headline, ...fields } = missing;
  assert.deepEqual([text, headline], ['Error: apiRequestContext.get: 404 Not Found', 'Error: apiRequestContext.get: 404 Not Found']);
  assert.deepEqual(fields, { ...nothing, netTarget: 'http://localhost:1', location: null, matcher: null, action: 'get', httpStatus: null });
  assert.deepEqual(request('500 Internal Server Error'), { ...missing, text: 'Error: apiRequestContext.get: 500 Internal Server Error', headline: 'Error: apiRequestContext.get: 500 Internal Server Error', httpStatus: 500 });

  const okCheck = (status: string) => parse(`Error: expect(response).toBeOK() failed\n\n\nCall log:\n→ GET http://localhost:1/\n  a: b\n← ${status}\n  c: d\n\nResponse text:\n${BODY}`);
  assert.deepEqual(okCheck('404 Not Found'), {
    ...nothing, text: 'Error: expect(response).toBeOK() failed\n\n\n→ GET http://localhost:1/\n← 404 Not Found', netTarget: 'http://localhost:1',
    headline: 'Error: expect(response).toBeOK() failed', location: null, matcher: 'toBeOK', action: null, httpStatus: null,
  });
  assert.equal(okCheck('503 Service Unavailable').httpStatus, 503);

  const long = parse(`Error: apiRequestContext.get: 404 Not Found\nResponse text:\nCall log:\nError: strict mode violation: a resolved to 2 elements\n${'x'.repeat(100_000)}\nCall log:\n  - → GET http://localhost:1/`);
  assert.deepEqual([long.text, long.signals], ['Error: apiRequestContext.get: 404 Not Found', []], 'the end is cut off, so the only log left is an imitation');
});

test('source code in a message is not read or stored', () => {
  const parsed = parse(`Error: expect(received).not.toThrow()

Error name:    "Error"
Error message: "Request failed with status code 500"

       9 | test('a', async () => {
      10 |   const adminPin = 'src-leak-1'; const url = 'http://src.test/';
    > 11 |   expect(() => { throw new Error('x'); }).not.toThrow();
         |                        ^
      12 | });

      at tests/a.spec.ts:11:24`);
  assert.equal(parsed.text, 'Error: expect(received).not.toThrow()\n\nError name:    "Error"\nError message: "Request failed with status code 500"');
  assert.equal(parsed.netTarget, null);
  assert.equal(parsed.httpStatus, 500, 'the error that the code threw is evidence');
});

test('what a test looked for is not what happened', () => {
  const words = 'ETIMEDOUT net::ERR_CONNECTION_REFUSED http://x.test Request failed with status code 500, strict mode violation: a resolved to 2 elements, element(s) not found, locator resolved to';
  const locator = `getByText('${words}')`;
  for (const [message, signals] of [
    [`TimeoutError: locator.click: Timeout 300ms exceeded.\nCall log:\n  - waiting for ${locator}\n`, []],
    [`Error: expect(locator).toBeVisible() failed\n\nLocator: ${locator}\nExpected: visible\nTimeout: 300ms\nError: element(s) not found\n\nCall log:\n  - waiting for ${locator}`, ['not-found']],
    [`Error: ${words}\n\nexpect(received).toBe(expected)\n\nExpected: "${words}"\nReceived: "ok"`, []],
    [`Error: expect(received).toThrow(expected)\n\nExpected substring: "${words}"\nReceived message:   "no"`, []],
  ] as const) {
    const parsed = parse(message);
    assert.deepEqual([parsed.netCode, parsed.httpStatus, parsed.elementFound, parsed.signals], [null, null, false, signals], message);
  }
});

test('a thrown text says what was expected and what happened', () => {
  const status = (text: string) => parse(`Error: ${text}`).httpStatus;
  for (const text of ['Expected status code 500 but got 200', 'expected 200, but expected status code 503', 'It should answer with status code 500', 'Got 200 instead of status code 500', 'status code 500 was expected, got 200',
    'API did not return status code 500', 'The call was not answered with status code 500', 'Timed out waiting for status code 503', 'Received 200 while waiting for status code 503',
    'Wrong answer\nExpected:\nstatus code 500\nReceived:\nstatus code 200', 'It never failed with status code 500', 'status code 500 was not returned', "It wasn't rejected, but no status code 500 came"]) {
    assert.equal(status(text), null, text);
  }
  for (const text of ['Request failed with status code 500', 'Expected status code 200, got status code 500', 'status code 500', 'expected 200 but the answer was status code 500', 'Expected status code 501 but received status code 500', 'Expected: 200\nReceived: status code 500', 'Could not load the cart: Request failed with status code 500', 'The service answered with status code 500']) {
    assert.equal(status(text), 500, text);
  }
  assert.equal(parse('Error: Expected ETIMEDOUT but the call worked').netCode, null);
  for (const text of ['No ECONNREFUSED error was thrown', 'It never got ETIMEDOUT', 'Expected:\nETIMEDOUT']) assert.equal(parse(`Error: ${text}`).netCode, null, text);
  assert.equal(parse('Error: Could not reach the shop: connect ECONNREFUSED 127.0.0.1:1').netCode, 'ECONNREFUSED');
  assert.equal(parse('Error: Expected 200 but got connect ECONNREFUSED 127.0.0.1:1').netCode, 'ECONNREFUSED');
});

test('a label with a colon keeps its locator', () => {
  for (const label of ['Password:', 'API token:', 'Name, password:']) {
    const parsed = parse(`Error: locator.fill: Error: strict mode violation: getByLabel('${label}') resolved to 2 elements:\n    1) <input/> aka getByLabel('${label}').first()\n`);
    assert.deepEqual([parsed.locator, parsed.signals], [`getByLabel('${label}')`, ['strict-mode']]);
  }
});

test('storeValues: false never keeps the user\'s message', () => {
  const { text } = parse('Error: I call expect(val-custom) here\n\nexpect(received).toBe(expected) // Object.is equality\n\nExpected: 1\nReceived: 2', false);
  assert.equal(text, 'expect(received).toBe(expected) // Object.is equality');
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
