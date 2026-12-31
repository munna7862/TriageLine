import type { Location, ParsedError } from '../types.ts';
import { mask, type MaskOptions, stripAnsi, truncate } from './text.ts';

/** The parts of Playwright's TestError that are read. Never `snippet` or `stack`: they hold source code. */
export interface RawError {
  message?: string;
  value?: string;
}

const MAX_RAW = 100_000;
const MAX_TEXT = 2000;
const MAX_HEADLINE = 200;
const MAX_FIELD = 500;

const TIMEOUT_ONLY = /^Test timeout of \d+ms exceeded/;
const LOG_START = /^(Call log|Call Log|=+ logs =+):?/;

function rawText(error: RawError): string {
  return stripAnsi((error.message ?? error.value ?? '').slice(0, MAX_RAW));
}

/** The first error that is not just the test's timeout (7.2, step 2). */
export function primaryIndex(errors: RawError[]): number {
  return Math.max(0, errors.findIndex((error) => !TIMEOUT_ONLY.test(rawText(error))));
}

/** Drops call logs, headers, bodies and stack lines. */
function clean(text: string): string {
  const lines = text.split('\n');
  const kept: string[] = [];
  const isOkCheck = /\.toBeOK\(/.test(text);
  let cut = false;
  for (const line of lines) {
    // With `failOnStatusCode`, Playwright prints the response body before the call log.
    if (LOG_START.test(line) || /^Response text:/.test(line)) cut = true;
    if (cut ? isOkCheck && /^[→←]/.test(line) : !/^\s+at /.test(line)) kept.push(line);
  }
  return kept.join('\n').trim();
}

function headlineOf(cleaned: string): string {
  const lines = cleaned.split('\n').map((line) => line.trim()).filter(Boolean);
  return truncate(lines.find((line) => line.includes('expect(')) ?? lines[0] ?? '', MAX_HEADLINE);
}

export function parseHeadline(error: RawError, options: MaskOptions): string {
  return headlineOf(clean(mask(rawText(error), options)));
}

/**
 * Error text → parsed error (7.2). The whole text is masked first, so every field that is
 * read from it is masked too, and nothing can be cut in the middle of a secret.
 */
export function parseError(error: RawError, location: Location | null, options: MaskOptions, storeValues = true): ParsedError {
  const full = mask(rawText(error), options);
  const first = (pattern: RegExp): string | null => {
    const found = pattern.exec(full)?.[1]?.trim();
    return found ? truncate(found, MAX_FIELD) : null;
  };
  const cleaned = clean(full);
  const headline = headlineOf(cleaned);
  const matcher = first(/expect\((?:locator|page|received|response)\)\.(?:not\.)?(\w+)/);
  const expected = first(/^Expected[^:\n]*:[ \t]*(.+)$/m);
  const received = first(/^Received[^:\n]*:[ \t]*(.+)$/m);
  const locator =
    first(/^Locator:\s+(.+)$/m) ??
    first(/strict mode violation: (.+?) resolved to/) ??
    first(/waiting for ((?:getBy|locator|frameLocator)\S.*?)(?: to be .*)?$/m);
  const signals: ParsedError['signals'] = [];
  if (full.includes('strict mode violation')) signals.push('strict-mode');
  if (full.includes('element(s) not found')) signals.push('not-found');
  return {
    text: storeValues ? truncate(cleaned, MAX_TEXT) : headline,
    headline,
    location,
    locator,
    matcher,
    action: first(/^\w*Error: (?:locator|page|frame|apiRequestContext)\.(\w+):/),
    expected: storeValues ? expected : null,
    received: storeValues ? received : null,
    netCode: first(/net::(ERR_\w+)/) ?? first(/\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN)\b/),
    netTarget:
      originOf(first(/\b((?:https?|wss?):\/\/[^\s'"`<>]+)/i)) ??
      first(/(?<![\w.:-])((?:[\w-]+(?:\.[\w-]+)*|\[?[0-9a-f]*::[0-9a-f:]*\]?):\d{2,5})(?![\w.:-])/i),
    httpStatus: httpStatusOf(full, matcher, expected, received),
    // Newer versions log "locator resolved to <html>" for checks on the page, where there is no locator.
    elementFound: locator !== null && full.includes('locator resolved to'),
    signals,
  };
}

function originOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** The 5xx that a check or a request received. The first way that applies wins. */
function httpStatusOf(full: string, matcher: string | null, expected: string | null, received: string | null): number | null {
  if (matcher && ['toBe', 'toEqual', 'toStrictEqual'].includes(matcher)) {
    if (/^(500|502|503|504)$/.test(received ?? '') && /^(200|201|202|204)$/.test(expected ?? '')) return Number(received);
  }
  const found =
    (matcher === 'toBeOK' ? /^← (5\d\d)\b/m.exec(full) : null) ??
    // `failOnStatusCode`: "Error: apiRequestContext.get: 500 Internal Server Error"
    /^\w*Error: apiRequestContext\.\w+: (5\d\d) /.exec(full) ??
    /status code (5\d\d)/.exec(full);
  return found ? Number(found[1]) : null;
}
