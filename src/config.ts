/** Reads triageline.config.json and the reporter options (docs/PLAN.md 7.6). */
import { existsSync, readFileSync } from 'node:fs';
import { type AnalyseSettings, DEFAULT_SETTINGS } from './core/analyse.ts';
import { BUILT_IN_RULES } from './core/cause.ts';
import type { KnownIssue } from './core/known.ts';
import { compilePattern, type CustomRule, type Match } from './core/match.ts';
import type { Cause, RunFile } from './types.ts';

export const CONFIG_FILE = 'triageline.config.json';

export interface Config extends AnalyseSettings {
  suite: string;
  storeValues: boolean;
  pageClues: boolean;
  /** Global regular expressions. */
  redact: RegExp[];
}

export const DEFAULT_CONFIG: Config = { ...DEFAULT_SETTINGS, suite: 'default', storeValues: true, pageClues: true, redact: [] };

export interface LoadedConfig {
  config: Config;
  /** One line for each problem, with the name of the key. */
  errors: string[];
  /** The valid reporter options. */
  options: Partial<Config>;
  /** False when the suite name is only the default. */
  hasSuite: boolean;
}

export interface ConfigSources {
  /** Path of the config file, and whether the user asked for exactly this one. */
  file: string;
  required?: boolean;
  /** Reporter options. They win over everything else. */
  options?: object;
  env?: Record<string, string | undefined>;
}

/** Reads one value and throws the text of the problem. */
type Reader<T> = (value: unknown) => T;

const OPTION_READERS: { [K in 'suite' | 'reportUrl' | 'minTests' | 'storeValues' | 'pageClues']: Reader<Config[K]> } = {
  suite: readSuite,
  reportUrl: readReportUrl,
  minTests: readCount,
  storeValues: readBoolean,
  pageClues: readBoolean,
};
const FILE_READERS = {
  ...OPTION_READERS,
  ignoreEndpoints: (value: unknown) => readList(value, readPattern),
  redact: (value: unknown) => readList(value, readRedaction),
  rules: (value: unknown) => readEntries(value, readRule),
  knownIssues: (value: unknown) => readEntries(value, readKnownIssue),
};
/** Without these, something could be stored that the user wants to hide. */
const PRIVACY_KEYS = ['redact', 'storeValues', 'pageClues'];

/**
 * Reporter options, then TRIAGELINE_SUITE, then the file, then the defaults. A bad value is reported
 * and its default is used. When the bad value was there to hide something, all values are hidden.
 */
export function loadConfig({ file, required = false, options = {}, env = {} }: ConfigSources): LoadedConfig {
  const errors: string[] = [];
  let hide = false;
  const read = (source: string, values: Record<string, unknown>, readers: Record<string, Reader<unknown>>): Partial<Config> => {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(values)) {
      const reader = Object.hasOwn(readers, key) ? readers[key] : undefined;
      try {
        if (!reader) throw new Error('is not a known key');
        result[key] = reader(value);
      } catch (error) {
        errors.push(`${source}: "${key}${pathOf(error)}" ${messageOf(error)}`);
        // An unknown key may be a misspelled "redact".
        if (!reader || PRIVACY_KEYS.includes(key)) hide = true;
      }
    }
    return result as Partial<Config>;
  };

  let fromFile: Partial<Config> = {};
  if (existsSync(file)) {
    try {
      const values: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^\ufeff/, ''));
      if (!isObject(values)) throw new Error('must contain one JSON object');
      fromFile = read(CONFIG_FILE, values, FILE_READERS);
    } catch (error) {
      errors.push(`${CONFIG_FILE}: ${messageOf(error)}`);
      hide = true;
    }
  } else if (required) {
    errors.push(`The config file ${file} does not exist`);
    hide = true;
  }
  const fromEnv: Partial<Config> = {};
  if (env.TRIAGELINE_SUITE) {
    try {
      fromEnv.suite = readSuite(env.TRIAGELINE_SUITE);
    } catch (error) {
      errors.push(`TRIAGELINE_SUITE ${messageOf(error)}`);
    }
  }
  // Playwright adds `configDir` and keys that start with `_`. The reporter reads the two paths itself.
  const own = Object.entries(options).filter(([key, value]) => value !== undefined && !key.startsWith('_') && !['configDir', 'outputDir', 'configFile'].includes(key));
  const fromOptions = read('Reporter options', Object.fromEntries(own), OPTION_READERS);

  const config: Config = { ...DEFAULT_CONFIG, ...fromFile, ...fromEnv, ...fromOptions };
  if (hide) {
    config.storeValues = false;
    config.pageClues = false;
    errors.push('Values and page clues are hidden until this is fixed');
  }
  return { config, errors, options: fromOptions, hasSuite: [fromFile, fromEnv, fromOptions].some((source) => source.suite !== undefined) };
}

/** A problem deeper inside a value, for example at `rules[0].cause`. */
class ProblemAt extends Error {
  readonly path: string;
  constructor(path: string, cause: unknown) {
    super(messageOf(cause));
    this.path = path + pathOf(cause);
  }
}
/** For messages: where the problem is, and what it is. */
export const problemOf = (error: unknown) => `"${pathOf(error)}" ${messageOf(error)}`;
const pathOf = (error: unknown) => (error instanceof ProblemAt ? error.path : '');
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function at<T>(path: string, action: () => T): T {
  try {
    return action();
  } catch (error) {
    throw new ProblemAt(path, error);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('must be true or false');
  return value;
}

function readText(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error('must be a text');
  return value;
}

function readCount(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) < 0) throw new Error('must be a whole number, 0 or higher');
  return value as number;
}

/** Checks the parts of a run file that become file names, links or numbers of shards. Throws the text of the problem. */
export function checkRun({ run, options }: Partial<RunFile>): void {
  const { suite, startedAt, ci, shard } = run!;
  at('suite', () => readSuite(suite));
  at('startedAt', () => {
    if (typeof startedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(startedAt) || Number.isNaN(Date.parse(startedAt))) throw new Error('must be a time like 2027-03-31T01:02:03.000Z');
  });
  if (ci) {
    at('ci.runId', () => readId(ci.runId));
    at('ci.attempt', () => readCount(ci.attempt));
  }
  if (shard) {
    at('shard.current', () => readCount(shard.current));
    at('shard.total', () => readCount(shard.total));
  }
  if (options?.minTests !== undefined) at('options.minTests', () => readCount(options.minTests));
  if (options?.reportUrl !== undefined) at('options.reportUrl', () => readReportUrl(options.reportUrl));
}

/** It becomes a file name on the published pages. */
export function readSuite(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{1,60}$/.test(value) || /^(?:\.+|\.git)$/i.test(value)) {
    throw new Error('must be 1 to 60 letters, digits, dots, hyphens or underscores, and not .git');
  }
  return value;
}

function readReportUrl(value: unknown): string {
  const address = readAddress(value);
  const unknown = address.match(/\{[^}]*\}/g)?.find((name) => !['{runId}', '{runNumber}', '{attempt}', '{suite}'].includes(name));
  if (unknown) throw new Error(`has the unknown placeholder ${unknown}`);
  return address;
}

function readList<T>(value: unknown, reader: Reader<T>): T[] {
  if (!Array.isArray(value)) throw new Error('must be a list');
  return value.map((item, index) => at(`[${index}]`, () => reader(item)));
}

function readPattern(value: unknown): RegExp {
  if (typeof value !== 'string') throw new Error('must be a text');
  return compilePattern(value);
}

function readRedaction(value: unknown): RegExp {
  const pattern = readPattern(value);
  if (pattern.test('')) throw new Error('matches empty text, so it would hide everything');
  return new RegExp(pattern.source, `${pattern.flags}g`);
}

/** A list whose entries have an id of their own. */
function readEntries<T extends { id: string }>(value: unknown, reader: Reader<T>): T[] {
  const entries = readList(value, reader);
  entries.forEach(({ id }, index) => {
    if (entries.findIndex((entry) => entry.id === id) !== index) throw new ProblemAt(`[${index}].id`, new Error(`is used twice: ${id}`));
  });
  return entries;
}

const CAUSES: Cause[] = ['product', 'environment', 'test-code', 'test-data', 'unknown'];

function readRule(value: unknown): CustomRule {
  const { id, match, cause, reason, nextStep } = readObject(value, ['id', 'match', 'cause', 'reason', 'nextStep']);
  const name = at('.id', () => {
    const text = readId(id);
    if (BUILT_IN_RULES.includes(text)) throw new Error(`is the id of a built-in rule: ${text}`);
    return text;
  });
  return {
    id: name,
    match: at('.match', () => readMatch(match)),
    cause: at('.cause', () => {
      if (!CAUSES.includes(cause as Cause)) throw new Error(`must be one of ${CAUSES.join(', ')}`);
      return cause as Cause;
    }),
    reason: reason === undefined ? `Matched your rule ${name}.` : at('.reason', () => readText(reason)),
    nextStep: nextStep === undefined ? `See your rule ${name}.` : at('.nextStep', () => readText(nextStep)),
  };
}

function readKnownIssue(value: unknown): KnownIssue {
  const { id, title, url, match, expires } = readObject(value, ['id', 'title', 'url', 'match', 'expires']);
  const issue = {
    id: at('.id', () => readId(id)),
    title: at('.title', () => readText(title)),
    url: url === undefined ? null : at('.url', () => readAddress(url)),
    match: at('.match', () => readMatch(match)),
    expires: at('.expires', () => readDate(expires)),
  };
  const { file, title: testTitle } = match as Record<string, string | undefined>;
  return { ...issue, file: file ?? null, testTitle: testTitle ?? null };
}

function readObject(value: unknown, keys: string[]): Record<string, unknown> {
  if (!isObject(value)) throw new Error('must be an object');
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) throw new ProblemAt(`.${unknown}`, new Error('is not a known key'));
  return value;
}

function readId(value: unknown): string {
  if (typeof value !== 'string' || !/^[\w.-]{1,60}$/.test(value)) throw new Error('must be 1 to 60 letters, digits, dots, hyphens or underscores');
  return value;
}

/** A day that exists, for example 2027-03-31. */
function readDate(value: unknown): string {
  const time = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new Error('must be a date like 2027-03-31');
  return value as string;
}

function readAddress(value: unknown): string {
  if (typeof value !== 'string' || !/^https?:\/\//.test(value)) throw new Error('must be an address that starts with https:// or http://');
  return value;
}

function readMatch(value: unknown): Match {
  if (!isObject(value)) throw new Error('must be an object with error, endpoint, file or title');
  const entries = Object.entries(value);
  if (entries.length === 0) throw new Error('needs at least one of error, endpoint, file and title');
  return Object.fromEntries(entries.map(([key, pattern]) => at(`.${key}`, () => {
    if (!['error', 'endpoint', 'file', 'title'].includes(key)) throw new Error('is not a known key');
    return [key, readPattern(pattern)];
  })));
}
