/** What the page looked like when an element was missing (docs/PLAN.md 7.11). A hint only: it never changes a cause or a group. */
import type { PageClue, TestRecord } from '../types.ts';
import { mask, type MaskOptions, NO_MASK_OPTIONS, normalisePath, truncate } from './text.ts';

const MAX_NAME = 80;

export interface Wanted {
  /** null when any element would do: getByText, getByLabel, getByPlaceholder. */
  role: string | null;
  name: string;
}

/** Splits `a('x').b({ … })` into its calls. Quotes and regular expressions can hold dots and brackets. */
function locatorSteps(locator: string): { method: string; args: string }[] | null {
  const steps: { method: string; args: string }[] = [];
  let at = 0;
  while (at < locator.length) {
    const head = /^\.?(\w+)\(/.exec(locator.slice(at));
    if (!head) return null;
    const start = at + head[0].length;
    let depth = 1;
    let end = start;
    for (; end < locator.length && depth > 0; end++) {
      const char = locator[end]!;
      // A slash in a locator text only occurs in quotes or as the start of a regular expression.
      if (char === "'" || char === '"' || char === '`' || char === '/') {
        end = closing(locator, end);
        if (end === -1) return null;
      } else if (char === '(') depth += 1;
      else if (char === ')') depth -= 1;
    }
    if (depth > 0) return null;
    steps.push({ method: head[1]!, args: locator.slice(start, end - 1) });
    at = end;
  }
  return steps;
}

/** Position of the character that closes the quote or regular expression at `start`. */
function closing(text: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i += 1;
    else if (text[start] === '/' && text[i] === '[') inClass = true;
    else if (text[start] === '/' && text[i] === ']') inClass = false;
    else if (text[i] === text[start] && !inClass) return i;
  }
  return -1;
}

const QUOTED = `'((?:[^'\\\\]|\\\\.)*)'`;
const unescape = (text: string) => text.replace(/\\(.)/g, (_, char: string) => (char === 'n' ? '\n' : char));

/** The element that the last step of the locator asks for. Earlier steps are only containers. */
export function wantedElement(locator: string | null): Wanted | null {
  const steps = locator === null ? null : locatorSteps(locator);
  const last = steps?.findLast((step) => !['first', 'last', 'nth', 'filter'].includes(step.method));
  if (!last) return null;
  if (last.method === 'getByRole') {
    const found = new RegExp(`^${QUOTED}, \\{ (?:.*, )?name: ${QUOTED}`).exec(last.args);
    return found ? { role: unescape(found[1]!), name: unescape(found[2]!) } : null;
  }
  if (!['getByText', 'getByLabel', 'getByPlaceholder'].includes(last.method)) return null;
  const found = new RegExp(`^${QUOTED}(?:, |$)`).exec(last.args);
  return found ? { role: null, name: unescape(found[1]!) } : null;
}

interface Element { role: string; name: string; level: number | null }

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
/** Fields that a person or a test types into. */
const TYPED = new Set(['textbox', 'searchbox', 'spinbutton', 'combobox']);

/** Named elements of a page, and everything typed into its fields. */
export function readSnapshot(snapshot: string): { elements: Element[]; typed: string[] } {
  const elements: Element[] = [];
  const typed: string[] = [];
  /** Indentation of the field that the current line may belong to. */
  let field: number | null = null;
  for (const line of snapshot.split('\n')) {
    const item = /^(\s*)- (?:'((?:[^']|'')*)'|(.*))(.*)$/.exec(line);
    if (!item) continue;
    const indent = item[1]!.length;
    const content = item[2] === undefined ? item[3]! : item[2].replaceAll("''", "'") + item[4]!;
    if (field !== null && indent <= field) field = null;
    const parts = /^([a-z]+)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)(?:: ?(.*))?$/.exec(content);
    if (!parts) continue;
    const [, role = '', name, attributes = '', text = ''] = parts;
    if (role === 'text') {
      // With a placeholder, the typed text is a line of its own below the field.
      if (field !== null) typed.push(plainText(text));
      continue;
    }
    if (TYPED.has(role)) {
      field = indent;
      typed.push(plainText(text));
    }
    if (name) elements.push({ role, name: oneLine(plainText(name)), level: Number(/\[level=(\d)\]/.exec(attributes)?.[1]) || null });
  }
  return { elements, typed: [...new Set(typed.map(oneLine))].filter(Boolean) };
}

/** YAML text, with or without quotes. */
function plainText(text: string): string {
  if (/^".*"$/s.test(text)) {
    try {
      return String(JSON.parse(text));
    } catch {
      return unescape(text.slice(1, -1));
    }
  }
  return /^'.*'$/s.test(text) ? text.slice(1, -1).replaceAll("''", "'") : text;
}

const OPPOSITES = [
  ['accept', 'reject'], ['approve', 'reject'], ['add', 'delete'], ['add', 'remove'], ['edit', 'delete'], ['enable', 'disable'],
  ['show', 'hide'], ['open', 'close'], ['in', 'out'], ['next', 'previous'], ['save', 'cancel'],
];

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

const plainName = (name: string) => oneLine(name.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ''));

/** How alike two names are, and whether they are alike enough to suggest a renamed element. */
export function similarity(first: string, second: string): { score: number; similar: boolean } {
  const [a, b] = [plainName(first), plainName(second)];
  const longer = Math.max(a.length, b.length);
  if (longer === 0) return { score: 0, similar: false };
  const edit = 1 - editDistance(a, b) / longer;
  const [wordsA, wordsB] = [a.split(' '), b.split(' ')];
  const left = [...wordsB];
  const shared = wordsA.filter((word) => {
    const index = left.indexOf(word);
    if (index !== -1) left.splice(index, 1);
    return index !== -1;
  });
  const hasRealWord = shared.some((word) => /\p{L}.*\p{L}.*\p{L}/u.test(word));
  const share = (2 * shared.length) / (wordsA.length + wordsB.length);
  const score = edit >= 0.8 || !hasRealWord ? edit : Math.max(edit, share);
  const onlyDigitsDiffer = a !== b && a.replace(/\d+/g, '#') === b.replace(/\d+/g, '#');
  const opposite = OPPOSITES.some(([x, y]) => (wordsA.includes(x!) && wordsB.includes(y!)) || (wordsA.includes(y!) && wordsB.includes(x!)));
  return { score, similar: !onlyDigitsDiffer && !opposite && (edit >= 0.8 || (hasRealWord && score > 0.5)) };
}

/** The element that was probably meant: one with the same name, or the only one with a similar name. */
function nearest(wanted: Wanted, elements: Element[]): PageClue['near'] {
  const same = (name: string) => oneLine(name).toLowerCase();
  const candidates = elements.filter((element) => wanted.role === null || element.role === wanted.role);
  const present = candidates.find((element) => same(element.name) === same(wanted.name));
  if (present) return { kind: 'present', role: present.role, name: present.name };
  const scored = [...new Map(candidates.map((element) => [same(element.name), element])).values()]
    .map((element) => ({ element, ...similarity(wanted.name, element.name) }))
    .sort((a, b) => b.score - a.score);
  const best = scored.find((candidate) => candidate.similar);
  if (!best) return null;
  // Another name that fits about as well means that nobody can tell. The small part is for rounding.
  if (scored.some((other) => other !== best && best.score - other.score < 0.1 - 1e-9)) return null;
  return { kind: 'similar', role: best.element.role, name: best.element.name };
}

export interface OpenPage {
  url: string;
  /** '' when the page did not answer in time. */
  snapshot: string;
}

/** The snapshots stay in memory: only the clue is stored. */
export function pageClue(pages: OpenPage[], wanted: Wanted | null, options: MaskOptions = NO_MASK_OPTIONS): PageClue | null {
  if (pages.length === 0) return null;
  const read = pages.map((page) => readSnapshot(page.snapshot));
  const typed = read.flatMap((page) => page.typed).map((text) => text.toLowerCase());
  const elements = read.flatMap((page) => page.elements)
    .filter((element) => !typed.some((text) => element.name.toLowerCase().includes(text)))
    .map((element) => ({ ...element, name: mask(element.name, options) }))
    .filter((element) => element.name !== '');
  const near = wanted && nearest({ ...wanted, name: mask(wanted.name, options) }, elements);
  // Two hidden texts look the same, but say nothing about the names behind them.
  const clear = near && !/\[(?:hidden|email)\]/.test(near.name) ? { ...near, name: truncate(near.name, MAX_NAME) } : null;
  if (pages.length > 1) return { path: null, heading: null, near: clear };
  const headings = elements.filter((element) => element.role === 'heading');
  const heading = headings.find((element) => element.level === 1) ?? headings[0];
  return { path: pathOf(pages[0]!.url, options), heading: heading ? truncate(heading.name, MAX_NAME) : null, near: clear };
}

function pathOf(address: string, options: MaskOptions): string | null {
  if (!/^https?:/i.test(address)) return null;
  try {
    return mask(normalisePath(new URL(address).pathname), options);
  } catch {
    return null;
  }
}

/** One sentence for the first of these tests that has a clue. Only for elements that never appeared. */
export function clueText(tests: TestRecord[]): string | null {
  for (const { diagnosis, failure } of tests) {
    if (diagnosis?.rule !== 'element-missing' || !failure?.page) continue;
    const text = sentence(failure.page, wantedElement(failure.error?.locator ?? null));
    if (text) return text;
  }
  return null;
}

function sentence({ path, heading, near }: PageClue, wanted: Wanted | null): string | null {
  const place = heading !== null ? `"${heading}"${path === null ? '' : ` (${path})`}` : path;
  if (!near) return place === null ? null : `The test was on ${place}.`;
  const article = /^[aeiou]/.test(near.role) ? 'an' : 'a';
  const element = `${near.role} named "${near.name}"`;
  // Path and heading are only left out when several pages were open.
  const several = place === null;
  if (near.kind === 'similar') {
    return `${several ? 'One of the open pages' : 'The page'} has ${article} ${element}.${wanted ? ` Was "${wanted.name}" renamed?` : ''}`;
  }
  const advice = 'It may have appeared too late, or the locator looks in the wrong place.';
  return several
    ? `One of the open pages has ${article} ${element}. ${advice}`
    : `${article === 'an' ? 'An' : 'A'} ${element} was on the page when the test ended. ${advice}`;
}
