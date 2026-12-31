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
/** At the start of a line, after `Error: locator.click: Error: ` or `Error: `. Elsewhere it is a text that the test looked for. */
const STRICT_MODE = /^(?:[\w.]+: )*strict mode violation: (.+?) resolved to \d+ elements/m;
const LOG_START = /^(Call log|Call Log|=+ logs =+):?/;

/** A line of the user's source code: `> 12 |   expect(…)`, or the marker below it. */
const CODE_FRAME = /^\s*(?:>\s*)?\d+ \||^\s+\|/;

/**
 * The text without the parts that are not Playwright's own words. An answer of the app and source
 * code can hold anything, also text that looks like an error, so no field may be read from them.
 */
function rawText(error: RawError): string {
  const raw = error.message ?? error.value ?? '';
  let lines = stripAnsi(raw.slice(0, MAX_RAW)).split('\n');
  const body = lines.findIndex((line) => /^Response text:/.test(line));
  if (body !== -1) {
    const own = lines.slice(0, body);
    // `failOnStatusCode` prints its call log after the body. The body can imitate one, but the last one is real,
    // unless the text was cut or the log came first.
    const log = raw.length > MAX_RAW || own.some((line) => LOG_START.test(line)) ? -1 : lines.findLastIndex((line) => line === 'Call log:');
    lines = log === -1 ? own : [...own, ...lines.slice(log)];
  }
  return lines.filter((line) => !CODE_FRAME.test(line)).join('\n');
}

/** The first error that is not just the test's timeout (7.2, step 2). */
export function primaryIndex(errors: RawError[]): number {
  return Math.max(0, errors.findIndex((error) => !TIMEOUT_ONLY.test(rawText(error))));
}

/** Drops call logs, headers and stack lines. */
function clean(text: string): string {
  const lines = text.split('\n');
  const kept: string[] = [];
  const isOkCheck = /\.toBeOK\(/.test(text);
  let cut = false;
  for (const line of lines) {
    if (LOG_START.test(line)) cut = true;
    if (cut ? isOkCheck && /^[→←]/.test(line) : !/^\s+at /.test(line)) kept.push(line);
  }
  return kept.join('\n').trim();
}

const EXPECT_LINE = /expect\((?:locator|page|received|response)\)\./;

function headlineOf(cleaned: string): string {
  const lines = cleaned.split('\n').map((line) => line.trim()).filter(Boolean);
  // Playwright's own line first: the user's message can contain "expect(" too.
  const check = lines.find((line) => EXPECT_LINE.test(line)) ?? lines.find((line) => line.includes('expect('));
  return truncate(check ?? lines[0] ?? '', MAX_HEADLINE);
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
    first(STRICT_MODE) ??
    first(/waiting for ((?:getBy|locator|frameLocator)\S.*?)(?: to be .*)?$/m);
  const signals: ParsedError['signals'] = [];
  if (STRICT_MODE.test(full)) signals.push('strict-mode');
  if (/^(?:Error: )?element\(s\) not found/m.test(full)) signals.push('not-found');
  // What a test looked for is not what happened, so a locator or a check says nothing about the network.
  const thrown = matcher === null && locator === null ? cleaned : '';
  return {
    text: storeValues ? truncate(cleaned, MAX_TEXT) : headline,
    headline,
    location,
    locator,
    matcher,
    action: first(/^\w*Error: (?:locator|page|frame|apiRequestContext)\.(\w+):/),
    expected: storeValues ? expected : null,
    received: storeValues ? received : null,
    netCode: happened(thrown, /net::(ERR_\w+)/g) ?? happened(thrown, /\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN)\b/g),
    netTarget:
      originOf(first(/\b((?:https?|wss?):\/\/[^\s'"`<>]+)/i)) ??
      first(/(?<![\w.:-])((?:[\w-]+(?:\.[\w-]+)*|\[?[0-9a-f]*::[0-9a-f:]*\]?):\d{2,5})(?![\w.:-])/i),
    httpStatus: httpStatusOf(full, thrown, matcher, expected, received),
    // Newer versions log "locator resolved to <html>" for checks on the page, where there is no locator.
    elementFound: locator !== null && /^[\s-]*(?:\d+ × )?locator resolved to /m.test(full),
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

/** What a test wanted, up to the end of the text before a code. Greedy, so the last such word counts. */
const WANTED = /^.*\b(?:expect\w*|should|wants?|wanted|must|instead of)\b(.*)$/i;
const ANSWER = /\b(?:got|but|was|received|returned|answered)\b/i;
/** Words that come before something that did happen, without "not" in front. */
const HAPPENED = /^.*(?<!\b(?:not|never|no|n't)\s+)\b(?:failed|got|but|was|received|returned|responded|rejected|answered|connect|getaddrinfo|read|write)\b(.*)$/i;
const NOT = /\b(?:not|no|never|without|waiting|instead)\b|n't\b/i;

/**
 * The first match that says what happened, not what should have happened: "Expected status code 500
 * but got 200" is no 500. With `strict`, a word such as "failed" or "got" must say that it happened.
 */
function happened(text: string, pattern: RegExp, strict = false): string | null {
  const lines = text.split('\n');
  for (const [i, line] of lines.entries()) {
    if (/\bexpected\b[^:]*:\s*$/i.test(lines[i - 1] ?? '')) continue;
    for (const match of line.matchAll(pattern)) {
      // The words next to the code decide, and a long line stays fast.
      const before = line.slice(Math.max(0, match.index - 300), match.index);
      const wanted = WANTED.exec(before);
      if (wanted && !ANSWER.test(wanted[1]!)) continue;
      if (/^\s*(?:(?:is|was|were) )?(?:expected|not|never)\b/i.test(line.slice(match.index + match[0].length, match.index + match[0].length + 50))) continue;
      // A message that starts with the code, such as "Error: status code 500", says it plainly.
      if (match.index < 100 && /^(?:\w*Error: )+$/.test(before)) return match[1]!;
      const words = HAPPENED.exec(before);
      if (words ? !NOT.test(words[1]!) : !strict && !NOT.test(before)) return match[1]!;
    }
  }
  return null;
}

/** The 5xx that a check or a request received. The first way that applies wins. */
function httpStatusOf(full: string, thrown: string, matcher: string | null, expected: string | null, received: string | null): number | null {
  if (matcher && ['toBe', 'toEqual', 'toStrictEqual'].includes(matcher)) {
    if (/^(500|502|503|504)$/.test(received ?? '') && /^(200|201|202|204)$/.test(expected ?? '')) return Number(received);
  }
  const found =
    (matcher === 'toBeOK' ? /^← (5\d\d)\b/m.exec(full) : null) ??
    // `failOnStatusCode`: "Error: apiRequestContext.get: 500 Internal Server Error"
    /^\w*Error: apiRequestContext\.\w+: (5\d\d) /.exec(full) ??
    null;
  if (found) return Number(found[1]);
  // `not.toThrow()` and `resolves` quote the error that the code threw.
  const quoted = full.split('\n').filter((line) => /^(?:Error message|Rejected to value): /.test(line));
  const status = happened([thrown, ...quoted].join('\n'), /status code (5\d\d)/g, true);
  return status === null ? null : Number(status);
}
