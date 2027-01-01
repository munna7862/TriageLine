import { stripVTControlCharacters } from 'node:util';

/** What to remove from every stored text, on top of the built-in rules (7.2, step 5). */
export interface MaskOptions {
  /** Repository root. Paths below it become relative. */
  root: string | null;
  /** Home folder of the user, replaced with ~. */
  home: string | null;
  /** The user's own `redact` patterns. */
  patterns: RegExp[];
}

export const NO_MASK_OPTIONS: MaskOptions = { root: null, home: null, patterns: [] };

/** Playwright colours its error messages, so this runs before any other text rule (7.2, step 1). */
export function stripAnsi(text: string): string {
  // Node leaves a part of colour codes that use colons (38:2::255:0:0), so remove those first.
  return stripVTControlCharacters(text.replace(/\u001b\[[\d:;]*m/g, ''));
}

/** Cuts to at most `max` characters. Mask first: half a secret no longer looks like one. */
export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

const SECRET_NAME =
  '[\\w-]*(?:password|passwd|pwd|passphrase|passcode|secret[-_ ]?key|secret|token|api[-_ ]?key|access[-_]?key|private[-_]?key|cvv|cvc|card[-_ ]?number|session[-_]?id|credentials?|authorization|(?:set-)?cookie)';
const HIDDEN = '[hidden]';
/**
 * A value in quotes. The quotes can have backslashes in front, when Playwright prints JSON text as a string.
 * The end is the same quote with the same number of backslashes, or the end of the line when it was cut.
 */
const quoted = (group: number) => `(\\\\*["'])[^\\n]*?(?<!\\\\)\\${group}|\\\\*["'][^\\n]*`;
/** A list or an object, also as Playwright prints it in a diff, with one more level inside. */
const NESTED = '(?:Array |Object )?[{[](?:[^{}[\\]]+|[{[][^{}[\\]]*[}\\]])*[}\\]]?';

/** Built on `redactString` in munna7862/automation-frameworks, packages/playwright-utils/src/security/redact.ts. */
const SECRETS: [RegExp, string][] = [
  // The text that a JSON parse error quotes is a part of a response body. It can hold line breaks.
  [/(Unexpected (?:token [\s\S]{1,8}?|end of JSON input), )(?:\.\.\.)?"[\s\S]*?"(?:\.\.\.)? is not valid JSON/g, '$1(content hidden) is not valid JSON'],
  [/(?:\.\.\.)?"[^"\n]*"(?:\.\.\.)? is not valid JSON/g, '(content hidden) is not valid JSON'],
  // Whole header lines.
  [/^([ \t]*(?:- )?(?:proxy-)?(?:authorization|cookie|set-cookie|x-api-key|x-csrf-token)[ \t]*:[ \t]*).+$/gim, `$1${HIDDEN}`],
  // Query string of a URL, and the query string of a path without a host.
  // The query is optional here, so that a long URL is read once and not again from every point inside it.
  [/\b((?:https?|wss?|ftp):\/\/[^\s'"`<>?]+)(?:\?[^\s'"`<>]*)?/gi, '$1'],
  [/(?<![\w.~%@:+/-])(\/[\w.~%@:+/-]*)\?[\w.~%+[\]-]+=[^\s'"`<>)]*/g, '$1'],
  [/\b(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, `$1${HIDDEN}`],
  [/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)*/g, HIDDEN],
  [/\b(authorization\s*[:=]\s*)(?:[a-z]+\s+)?[^\s'"`,;]+/gi, `$1${HIDDEN}`],
  [new RegExp(`(?<!\\\\)(\\\\+["'])(${SECRET_NAME})\\1(\\s*:\\s*)(?:${quoted(4)}|${NESTED}|[^\\s,}\\]]+)`, 'gi'), `$1$2$1$3$1${HIDDEN}$1`],
  [new RegExp(`(["'])(${SECRET_NAME})\\1(\\s*:\\s*)(?:${quoted(4)}|${NESTED}|[^\\s,}\\]]+)`, 'gi'), `$1$2$1$3"${HIDDEN}"`],
  // An object as Node prints it: { password: 'x' }. Not a label in a locator: getByLabel('Password:').
  [new RegExp(`(?<![\\w-])(?<=[{,]\\s{0,40})(${SECRET_NAME}:\\s+)(?:"[^"\\n]*"|'(?:[^'\\\\\\n]|\\\\.)*')`, 'gi'), `$1"${HIDDEN}"`],
  [new RegExp(`(?<![\\w-])(${SECRET_NAME}\\s?=\\s?)("[^"\\n]*"|'[^'\\n]*'|\\[hidden\\]|[^\\s&;,"'<>)\\]]+)`, 'gi'), `$1${HIDDEN}`],
  [/(?<![\p{L}\p{N}._+-])[\p{L}\p{N}._+-]+(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, '[email]'],
];

/** A secret name in a sentence, with its colon. Steps are often named like this: Entering password: hunter2 */
const SENTENCE = new RegExp(`(?<![\\w-])${SECRET_NAME}s?[ \\t]?[:\uff1a][ \\t]*`, 'gi');
/** In the name of a step, a few words may come before the colon: Entering password for ann: hunter2 */
const SENTENCE_IN_STEP = new RegExp(`(?<![\\w-])${SECRET_NAME}s?(?: [^\\s:]+){0,3}[ \\t]?[:：](?!\\/\\/)[ \\t]*`, 'gi');
/** No secret: nothing, a value that is hidden already, the first line of an object or list, or a network error that a cause rule needs. */
const NO_SECRET = /^(?:\s|$|\\*["'`]?\[hidden\]|[{[]\s*$|>>\s|net::ERR_[A-Z_]+(?![\w-])|E(?:CONN[A-Z]+|NOTFOUND|TIMEDOUT|AI_[A-Z]+)(?![\w-]))/;
/** The name of a step explains nothing to the cause rules. */
const NO_SECRET_IN_STEP = /^(?:$|\[hidden\]$)/;
/** my-token:visible and #password::before are selectors. */
const PSEUDO_CLASS = /^(?::[a-z]|(?:visible|hidden|hover|active|focus(?:-\w+)*|checked|disabled|enabled|empty|required|optional|valid|invalid|read-only|root|(?:first|last|only)-[a-z-]+)(?![\w-])|(?:not|is|has|where|near|right-of|left-of|above|below|has-text|text|text-is|nth-[a-z-]+)\()/;
/** A name right before the colon that is a host with a port. */
const HOST = /(?:\/\/|\b(?:ECONN[A-Z]+|ENOTFOUND|ETIMEDOUT|EAI_[A-Z]+) )$/;
/** A path or address up to the name: POST /v1/token:refresh */
const PATH = /(?:^|[\s"'`(])(?:\w+:\/)?\/(?:\S*\/)?$/;
/** The id of an element is no sentence. */
const TEST_ID = /(?:getByTestId\(|\[data-[\w-]+[*^$|~]?=)\\*["'`]?[^"'`\])]*$/;
/** An open text inside a selector or call, such as label:has-text("Your or contains(text(), "Your , or an open regular expression, such as getByText(/Your */
const OPEN_TEXT = /[(=,]\s*(\\*["'`])[^"'`]*$/;
const OPEN_PATTERN = /(?:\(|\btext=|\b(?:name|hasText|hasNotText|description): )\/(?![/*])(?:[^/\\]|\\.)*$/;
const CARD_NUMBER = /^\d[\d -]{9,}\d/;
const OBJECT = new RegExp(`^${NESTED}`);

/** The quotes of a line, read once from left to right. Ask only for growing positions. */
function quotesOf(line: string): (position: number) => { quote: string; end: number } | null {
  let at = 0;
  let open: { quote: string; end: number } | null = null;
  return (position) => {
    if (open && open.end >= position) return open;
    for (open = null; at < position; at++) {
      const char = line[at]!;
      if (char === '\\') at++;
      // An apostrophe inside a word opens nothing.
      else if ((char === '"' || char === "'" || char === '`') && !/[\p{L}\p{N}]/u.test(line[at - 1] ?? '')) {
        let end = at + 1;
        while (end < line.length && line[end] !== char) end += line[end] === '\\' ? 2 : 1;
        end = Math.min(end, line.length);
        at = end;
        if (end >= position) {
          at++;
          open = { quote: char, end };
          return open;
        }
      }
    }
    return null;
  };
}

/** Hides what follows a secret name in a sentence: one word, one quoted text or one object, or the whole rest in the name of a step. */
function hideInSentence(line: string, wholeRest: boolean): string {
  const quoteAt = quotesOf(line);
  let result = '';
  let done = 0;
  for (const match of line.matchAll(wholeRest ? SENTENCE_IN_STEP : SENTENCE)) {
    if (match.index < done) continue;
    const start = match.index + match[0].length;
    const next = line.slice(start, start + 40);
    const before = line.slice(Math.max(0, match.index - 200), match.index);
    if (wholeRest && start + next.length === line.length ? NO_SECRET_IN_STEP.test(next) : !wholeRest && NO_SECRET.test(next)) continue;
    // Without a space, the colon may belong to a selector, a path or an address.
    if (/[:\uff1a]$/.test(match[0]) && ((!wholeRest || /[#.]$/.test(before)) && PSEUDO_CLASS.test(next) || PATH.test(before) || (/^\d{1,5}(?!\w)/.test(next) && HOST.test(before)))) continue;

    if (TEST_ID.test(before)) continue;

    const around = quoteAt(match.index);
    const inner = OPEN_TEXT.exec(before)?.[1];
    const inPattern = OPEN_PATTERN.test(before);
    // The colon ends a label: getByLabel('Password:')
    const ending = [inner, around && line[around.end], inPattern && '/'].find((end) => end && next.startsWith(end));
    if (ending && !/^[\p{L}\p{N}]/u.test(next.slice(ending.length).replace(ending === '/' ? /^[a-z]{1,3}(?=\)|\s|$)/ : '', ''))) continue;
    if (inPattern && /^(?:\\|\$\/)/.test(next)) continue;

    const ends = [inner && line.indexOf(inner, start), inPattern && line.indexOf('/', start)].filter((end): end is number => typeof end === 'number' && end > start);
    const limit = Math.min(around?.end ?? line.length, ...ends);
    const own = /^\\*["'`]/.exec(next)?.[0];
    let end = start;
    if (own) {
      const closing = line.indexOf(own, start + own.length);
      end = closing === -1 || closing >= limit ? limit : closing + own.length;
    } else if (/^[{[]/.test(next)) {
      end += OBJECT.exec(line.slice(start, start + 2000))?.[0].length ?? 0;
    } else {
      end += CARD_NUMBER.exec(next)?.[0].length ?? 0;
    }
    // After a quote comes the rest of the word, because the value itself may hold a quote.
    while (end < limit && !/\s/.test(line[end]!)) end++;
    if (wholeRest) end = line.length;
    result += line.slice(done, start) + HIDDEN;
    done = end;
  }
  return result + line.slice(done);
}

/** `user:password@` of a URL. With a slash in the password, `host:3000/a@b` looks the same, so a port is no password. */
const LOGIN = /\b([a-z][a-z0-9+.-]{0,20}:\/\/)(?:[^\s/?#'"`<>]+@|[^\s/?#@:[\]'"`<>]*:(?!\d+[/?#])[^\s'"`<>]{1,200}?@)/gi;

/** Matches a folder in text with either kind of slash, but not a longer name or the tail of another path. */
function folderPattern(folder: string | null): RegExp | null {
  const parts = (folder ?? '').split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const windows = /^[A-Za-z]:$/.test(parts[0]!);
  const body = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+');
  // Not after `scheme:/`, where it is the host or login of a URL.
  return new RegExp(`(?<![\\w.~-]|\\w:\\/)${windows ? '' : '[\\\\/]'}${body}(?![\\w.-])`, windows ? 'gi' : 'g');
}

const REST_OF_PATH = `([^\\s'"\`<>|?*:]*)`;
const forward = (path: string) => path.replace(/\\+/g, '/');

/** Removes secrets, e-mail addresses, query strings and local folders. Safe to run twice. */
export function mask(text: string, options: MaskOptions): string {
  // The login of a URL goes first: a name such as root also looks like a folder.
  let result = text.replace(LOGIN, '$1');
  const root = folderPattern(options.root);
  // With the slash after it, so that a path below the root becomes relative.
  if (root) result = result.replace(new RegExp(`${root.source}[\\\\/]*${REST_OF_PATH}`, root.flags), (_, rest: string) => forward(rest));
  const home = folderPattern(options.home);
  if (home) result = result.replace(new RegExp(home.source + REST_OF_PATH, home.flags), (_, rest: string) => `~${forward(rest)}`);
  for (const [pattern, replacement] of SECRETS) result = result.replace(pattern, replacement);
  // Most texts have no secret name with a colon, and need no look at every line.
  if (result.search(SENTENCE) !== -1) result = result.split('\n').map((line) => hideInSentence(line, false)).join('\n');
  for (const pattern of options.patterns) result = result.replace(pattern, HIDDEN);
  return result;
}

/** One stored line: masked, without colours, and cut. */
export function maskLine(text: string, options: MaskOptions, max = 200): string {
  return truncate(mask(stripAnsi(text), options).replace(/\s+/g, ' ').trim(), max);
}

const AFTER_EQUALS = new RegExp(`(?<![\\w-])(${SECRET_NAME}[ \\t]?=[ \\t]?)(?=\\S).+`, 'i');

/** The name of a test.step. It is free text, so everything after a secret name is hidden: password: correct horse battery */
export function maskStep(title: string, options: MaskOptions): string {
  const line = stripAnsi(title).replace(/\s+/g, ' ').trim();
  return maskLine(hideInSentence(line, true).replace(AFTER_EQUALS, `$1${HIDDEN}`), options);
}

/** Replaces the parts of a headline that change from run to run, for grouping (7.4). */
export function normaliseHeadline(headline: string): string {
  return headline
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"`<>)]+/gi, '<url>')
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/\b(?=[a-f]*\d)[0-9a-f]{12,}\b/gi, '<hex>')
    .replace(/\d+(?:[.,]\d+)*/g, '<n>');
}

/**
 * /orders/123 becomes /orders/:id. From `normalizePath` in munna7862/proofline, src/util/normalize.ts:
 * numbers, UUIDs, long hex strings, and other generated ids of 20 or more characters.
 */
export function normalisePath(pathname: string): string {
  const parts = pathname.split('/').map((part) => {
    if (/^\d+$/.test(part)) return ':id';
    if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(part)) return ':uuid';
    if (/^[0-9a-f]{16,}$/i.test(part)) return ':hash';
    return isGeneratedId(part) ? ':id' : part;
  });
  const joined = parts.join('/');
  return joined.length > 1 && joined.endsWith('/') ? joined.slice(0, -1) : joined || '/';
}

/** A slug such as how-to-test-in-2024 is not an id: one of its pieces is a plain word. */
function isGeneratedId(part: string): boolean {
  if (!/^(?=.*[A-Za-z])(?=.*\d)[\w-]{20,}$/.test(part)) return false;
  return !part.split(/[-_]/).some((piece, _i, all) => all.length > 1 && /^[a-z]{3,}$/.test(piece));
}
