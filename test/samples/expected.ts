import type { ParsedError } from '../../src/types.ts';

export interface ExpectedSample extends Partial<Omit<ParsedError, 'text' | 'location'>> {
  /** The cause rule, when no API call was recorded. */
  rule: string;
}

const total = "getByTestId('total')";
const buy = "getByRole('button', { name: 'Buy' })";
const payNow = "getByRole('button', { name: 'Pay now' })";
const timeout = 'TimeoutError: locator.click: Timeout 500ms exceeded.';

/** Fields that are not listed must be null, false or empty. The headline is always listed. */
export const EXPECTED: Record<string, ExpectedSample> = {
  'to-have-text': { rule: 'value-mismatch', headline: 'Error: expect(locator).toHaveText(expected) failed', matcher: 'toHaveText', locator: total, expected: '"$20"', received: '"$0"', elementFound: true },
  'not-to-have-text': { rule: 'value-mismatch', headline: 'Error: expect(locator).not.toHaveText(expected) failed', matcher: 'toHaveText', locator: total, expected: 'not "$0"', received: '"$0"', elementFound: true },
  'soft-to-have-text': { rule: 'value-mismatch', headline: 'Error: expect(locator).toHaveText(expected) failed', matcher: 'toHaveText', locator: total, expected: '"$20"', received: '"$0"', elementFound: true },
  'to-contain-text': { rule: 'value-mismatch', headline: 'Error: expect(locator).toContainText(expected) failed', matcher: 'toContainText', locator: total, expected: '"20"', received: '"$0"', elementFound: true },
  'to-have-text-missing': { rule: 'element-missing', headline: 'Error: expect(locator).toHaveText(expected) failed', matcher: 'toHaveText', locator: "getByTestId('gone')", expected: '"$20"', signals: ['not-found'] },
  'to-have-count': { rule: 'value-mismatch', headline: 'Error: expect(locator).toHaveCount(expected) failed', matcher: 'toHaveCount', locator: buy, expected: '3', received: '2', elementFound: true },
  'to-have-value': { rule: 'value-mismatch', headline: 'Error: expect(locator).toHaveValue(expected) failed', matcher: 'toHaveValue', locator: "getByLabel('Name')", expected: '"Bob"', received: '"Ann"', elementFound: true },
  'to-be-visible-missing': { rule: 'element-missing', headline: 'Error: expect(locator).toBeVisible() failed', matcher: 'toBeVisible', locator: "getByRole('link', { name: 'Gone' })", expected: 'visible', signals: ['not-found'] },
  'to-be-enabled': { rule: 'value-mismatch', headline: 'Error: expect(locator).toBeEnabled() failed', matcher: 'toBeEnabled', locator: "getByRole('button', { name: 'Go' })", expected: 'enabled', received: 'disabled', elementFound: true },
  'custom-message': { rule: 'value-mismatch', headline: 'expect(locator).toHaveText(expected) failed', matcher: 'toHaveText', locator: total, expected: '"$9"', received: '"$0"', elementFound: true },
  'click-missing': { rule: 'element-missing', headline: timeout, action: 'click', locator: payNow },
  'click-missing-chained': { rule: 'element-missing', headline: timeout, action: 'click', locator: `locator('#cart').${payNow}.first()` },
  'click-missing-in-frame': { rule: 'element-missing', headline: timeout, action: 'click', locator: `locator('iframe').contentFrame().${payNow}` },
  'fill-missing': { rule: 'element-missing', headline: 'TimeoutError: locator.fill: Timeout 500ms exceeded.', action: 'fill', locator: "getByLabel('Card')" },
  'page-click-missing': { rule: 'element-missing', headline: 'TimeoutError: page.click: Timeout 500ms exceeded.', action: 'click', locator: "locator('#gone')" },
  'wait-for-missing': { rule: 'element-missing', headline: 'TimeoutError: locator.waitFor: Timeout 500ms exceeded.', action: 'waitFor', locator: "locator('#gone')" },
  'click-test-timeout': { rule: 'element-missing', headline: 'Error: locator.click: Test timeout of 1500ms exceeded.', action: 'click', locator: "getByText('never')" },
  'expect-test-timeout': { rule: 'element-missing', headline: 'Error: expect(locator).toBeVisible() failed', matcher: 'toBeVisible', locator: "getByText('never')", expected: 'visible', signals: ['not-found'] },
  'click-strict': { rule: 'strict-mode', headline: `Error: locator.click: Error: strict mode violation: ${buy} resolved to 2 elements:`, action: 'click', locator: buy, signals: ['strict-mode'] },
  'expect-strict': { rule: 'strict-mode', headline: 'Error: expect(locator).toHaveText(expected) failed', matcher: 'toHaveText', locator: buy, expected: '"Buy"', signals: ['strict-mode'] },
  'click-disabled': { rule: 'element-not-ready', headline: timeout, action: 'click', locator: "getByRole('button', { name: 'Go' })", elementFound: true },
  'click-covered': { rule: 'element-not-ready', headline: timeout, action: 'click', locator: "getByRole('button', { name: 'Covered' })", elementFound: true },
  'to-have-url': { rule: 'value-mismatch', headline: 'Error: expect(page).toHaveURL(expected) failed', matcher: 'toHaveURL', expected: '/done/', received: '"http://localhost:4555/"', netTarget: 'http://localhost:4555' },
  'to-have-title': { rule: 'value-mismatch', headline: 'Error: expect(page).toHaveTitle(expected) failed', matcher: 'toHaveTitle', expected: '"Done"', received: '"Shop"' },
  'wait-for-response': { rule: 'unrecognised', headline: 'TimeoutError: page.waitForResponse: Timeout 500ms exceeded while waiting for event "response"', action: 'waitForResponse' },
  'wait-for-url': { rule: 'unrecognised', headline: 'TimeoutError: page.waitForURL: Timeout 500ms exceeded.', action: 'waitForURL' },
  'evaluate-error': { rule: 'unrecognised', headline: "Error: page.evaluate: TypeError: Cannot read properties of undefined (reading 'foo')", action: 'evaluate' },
  'snapshot-missing': { rule: 'visual', headline: "Error: A snapshot doesn't exist at shots/missing.png, writing actual." },
  'screenshot-differs': { rule: 'visual', headline: 'Error: expect(page).toHaveScreenshot(expected) failed', matcher: 'toHaveScreenshot' },
  'goto-refused': { rule: 'app-unreachable', headline: 'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:4998/', action: 'goto', netCode: 'ERR_CONNECTION_REFUSED', netTarget: 'http://localhost:4998' },
  'api-refused': { rule: 'app-unreachable', headline: 'Error: apiRequestContext.get: connect ECONNREFUSED 127.0.0.1:4998', action: 'get', netCode: 'ECONNREFUSED', netTarget: 'http://localhost:4998' },
  'api-to-be-ok': { rule: 'status-5xx', headline: 'Error: expect(response).toBeOK() failed', matcher: 'toBeOK', netTarget: 'http://localhost:4555', httpStatus: 500 },
  'api-to-be-ok-503': { rule: 'status-5xx', headline: 'Error: expect(response).toBeOK() failed', matcher: 'toBeOK', netTarget: 'http://localhost:4555', httpStatus: 503 },
  'api-to-be-200': { rule: 'status-5xx', headline: 'Error: expect(received).toBe(expected) // Object.is equality', matcher: 'toBe', expected: '200', received: '500', httpStatus: 500 },
  'api-fail-on-status': { rule: 'status-5xx', headline: 'Error: apiRequestContext.get: 500 Internal Server Error', action: 'get', netTarget: 'http://localhost:4555', httpStatus: 500 },
  'api-json-of-html': { rule: 'script-error', headline: "SyntaxError: Unexpected token '<', (content hidden) is not valid JSON" },
  'api-timeout': { rule: 'unrecognised', headline: 'TimeoutError: apiRequestContext.get: Timeout 1ms exceeded.', action: 'get', netTarget: 'http://localhost:4555' },
  'fetch-refused': { rule: 'script-error', headline: 'TypeError: fetch failed' },
  'to-be': { rule: 'value-mismatch', headline: 'Error: expect(received).toBe(expected) // Object.is equality', matcher: 'toBe', expected: '"Total: 25"', received: '"Total: 20"' },
  'to-equal-diff': { rule: 'value-mismatch', headline: 'Error: expect(received).toEqual(expected) // deep equality', matcher: 'toEqual' },
  'to-be-truthy': { rule: 'value-mismatch', headline: 'Error: expect(received).toBeTruthy()', matcher: 'toBeTruthy', received: 'false' },
  poll: { rule: 'value-mismatch', headline: 'Error: expect(received).toBe(expected) // Object.is equality', matcher: 'toBe', expected: '2', received: '1' },
  'type-error': { rule: 'script-error', headline: "TypeError: Cannot read properties of undefined (reading 'foo')" },
  'reference-error': { rule: 'undefined-name', headline: 'ReferenceError: missingName is not defined' },
  'json-parse': { rule: 'script-error', headline: 'SyntaxError: Expected double-quoted property name in JSON at position 25 (line 2 column 2)' },
  'throw-error': { rule: 'unrecognised', headline: 'Error: Order was not created' },
  'throw-string': { rule: 'unrecognised', headline: "'plain string'" },
  'node-assert': { rule: 'unrecognised', headline: 'AssertionError: Expected values to be strictly equal:' },
  'browser-missing': { rule: 'browser-missing', headline: "Error: browserType.launch: Executable doesn't exist at ~/webkit" },
  'test-timeout-only': { rule: 'unrecognised', headline: 'Test timeout of 400ms exceeded.' },
  'before-each-timeout': { rule: 'element-missing', headline: 'Error: locator.click: Test timeout of 1500ms exceeded.', action: 'click', locator: "getByText('never')" },
};
