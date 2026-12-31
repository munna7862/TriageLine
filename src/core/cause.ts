import type { Diagnosis, FailedAttempt, FailedCall, ParsedError } from '../types.ts';

/** Tests a call against the user's `ignoreEndpoints`. */
export type IgnoreCall = (call: FailedCall) => boolean;

export const BUILT_IN_RULES = [
  'passed-unexpectedly', 'browser-missing', 'app-unreachable', 'strict-mode', 'api-no-response', 'api-gateway', 'api-5xx', 'status-5xx',
  'undefined-name', 'script-error', 'visual', 'element-not-ready', 'element-missing', 'value-mismatch', 'unrecognised',
];

const CONNECTION_CODES = new Set([
  'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_TIMED_OUT', 'ERR_NAME_NOT_RESOLVED',
  'ERR_INTERNET_DISCONNECTED', 'ERR_ADDRESS_UNREACHABLE',
  'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN',
]);
const GATEWAY = new Set([502, 503, 504]);

/**
 * The call that can decide the cause: the last one that answered 500 or higher, or got no answer.
 * A 4xx never decides, because many tests expect one. `net::ERR_ABORTED` is a request that the page
 * cancelled itself. Only Chromium's `net::ERR_` texts count (plan 2.1).
 */
export function decisiveCall(calls: FailedCall[] | null, ignore: IgnoreCall = () => false): FailedCall | null {
  const decides = (call: FailedCall) =>
    call.status !== null ? call.status >= 500 : !!call.failure?.startsWith('net::ERR_') && call.failure !== 'net::ERR_ABORTED';
  return calls?.findLast((call) => decides(call) && !ignore(call)) ?? null;
}

export function endpointOf(call: FailedCall): string {
  return `${call.method} ${call.path}`;
}

/** "GET /api/cart answered 500" */
export function describeCall(call: FailedCall): string {
  return call.status !== null ? `${endpointOf(call)} answered ${call.status}` : `${endpointOf(call)} got no answer (${call.failure})`;
}

/** Only says that no call failed when the fixture was there to see it. It does not see calls of the `request` fixture. */
function withCalls(sentence: string, calls: FailedCall[] | null): string {
  if (calls === null) return `${sentence}. API calls were not recorded for this test.`;
  return calls.length === 0 ? `${sentence}, and no API call of the page failed.` : `${sentence}.`;
}

function diagnosis(rule: string, cause: Diagnosis['cause'], reason: string, nextStep: string, lean: Diagnosis['lean'] = null): Diagnosis {
  return { cause, lean, rule, reason, nextStep };
}

/** What a person calls the thing that failed. */
function target(error: ParsedError): string {
  return error.locator ?? 'The element';
}

function mismatch(error: ParsedError): string {
  const { expected, received, locator, matcher } = error;
  if (expected !== null && received !== null) {
    return locator ? `The page showed ${received} but the test expected ${expected}` : `The test got ${received} but expected ${expected}`;
  }
  if (expected !== null) return `The test expected ${expected}`;
  return `The check ${matcher} failed${locator ? ` for ${locator}` : ''}`;
}

/**
 * Names the cause of a failed attempt (7.3, rules 2 to 16). The first rule that matches wins.
 * Without evidence the cause is `unknown`. Never add a fallback that names a cause.
 */
export function diagnose(attempt: FailedAttempt, ignore: IgnoreCall = () => false): Diagnosis {
  const { error, calls } = attempt;
  if (!error) {
    return attempt.status === 'passed'
      ? diagnosis('passed-unexpectedly', 'unknown', 'The test is marked as expected to fail, but it passed.', 'Check whether the bug was fixed. If so, remove test.fail().')
      : diagnosis('unrecognised', 'unknown', 'The test failed without an error text.', 'Look at the Playwright report of this run.');
  }
  if (!error.matcher && !error.locator && /Executable doesn't exist at/.test(error.text)) {
    return diagnosis('browser-missing', 'environment', 'The browser is not installed on the machine that ran the test.', 'Run npx playwright install before the tests.');
  }
  if (!error.matcher && error.netCode && CONNECTION_CODES.has(error.netCode)) {
    const where = error.netTarget ?? 'The address';
    return diagnosis('app-unreachable', 'environment', `${where} could not be reached (${error.netCode}).`, 'Check that the app is running and that the address is right.');
  }
  if (error.signals.includes('strict-mode')) {
    return diagnosis('strict-mode', 'test-code', `${target(error)} matches more than one element.`, 'Make the locator more specific.');
  }
  const call = decisiveCall(calls, ignore);
  if (call) {
    const endpoint = endpointOf(call);
    if (call.status === null) {
      return diagnosis('api-no-response', 'environment', `${endpoint} got no answer during the test (${call.failure}).`, `Check that the service behind ${endpoint} is running and reachable.`);
    }
    const reason = `${endpoint} answered ${call.status} during the test.`;
    return GATEWAY.has(call.status)
      ? diagnosis('api-gateway', 'environment', reason, `Check whether the service behind ${endpoint} was down or overloaded.`)
      : diagnosis('api-5xx', 'product', reason, `Check the service behind ${endpoint} first.`);
  }
  if (error.httpStatus !== null) {
    const reason = `The test expected a request to succeed, but it answered ${error.httpStatus}.`;
    return GATEWAY.has(error.httpStatus)
      ? diagnosis('status-5xx', 'environment', reason, 'Check whether the service was down or overloaded.')
      : diagnosis('status-5xx', 'product', reason, 'Check the service that answered this request first.');
  }
  if (error.headline.startsWith('ReferenceError:')) {
    return diagnosis('undefined-name', 'test-code', `The test uses a name that does not exist: ${error.headline.slice('ReferenceError:'.length).trim()}.`, 'Fix the name or import it.');
  }
  if (/^(TypeError|SyntaxError|RangeError):/.test(error.headline)) {
    return diagnosis('script-error', 'unknown', withCalls(`The test stopped with "${error.headline}"`, calls), 'Look at the failing line. The mistake can be there, or in an answer that the test did not expect.', 'test-code');
  }
  if (/toHaveScreenshot|toMatchSnapshot|snapshot doesn't exist/.test(error.text)) {
    return diagnosis('visual', 'unknown', 'A screenshot or snapshot is different, or there is none to compare with yet.', 'Compare the images in the Playwright report of this run.');
  }
  if (error.action && error.locator && error.elementFound) {
    return diagnosis('element-not-ready', 'unknown', `${error.locator} was found, but the ${error.action} did not finish. It may be disabled, hidden, covered, or waiting for something.`, 'Look at the page state at that moment.');
  }
  if (error.locator && !error.elementFound && (error.action || error.signals.includes('not-found'))) {
    return diagnosis('element-missing', 'unknown', withCalls(`${error.locator} never appeared`, calls), 'Open the page and check whether the element was renamed or is missing.', 'test-code');
  }
  if (error.matcher) {
    return diagnosis('value-mismatch', 'unknown', withCalls(mismatch(error), calls), 'Check the data first, then the code that shows it.');
  }
  return diagnosis('unrecognised', 'unknown', withCalls('No rule knows this error', calls), 'Read the error text and the steps before it.');
}
