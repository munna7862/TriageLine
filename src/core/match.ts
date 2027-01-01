import type { Cause, FailedCall, TestRecord } from '../types.ts';
import { endpointOf } from './cause.ts';

export const MAX_PATTERN = 300;

/**
 * A case-insensitive substring, or a regular expression when written as /…/ or /…/i (7.6).
 * "/api/telemetry" is a path. "/api/us" could be both, so it is an error. Throws on a bad pattern.
 */
export function compilePattern(pattern: string): RegExp {
  if (pattern.length === 0) throw new Error('is empty');
  if (pattern.length > MAX_PATTERN) throw new Error(`is longer than ${MAX_PATTERN} characters`);
  const regex = /^\/(.+)\/([dgimsuvy]*)$/s.exec(pattern);
  if (!regex) return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const [, source = '', flags = ''] = regex;
  // g changes nothing here, and would make test() remember its last position.
  const used = flags.replace('g', '');
  if (used !== '' && used !== 'i') {
    throw new Error(`is unclear: ${pattern} could be a path, or a regular expression with the flags "${flags}". Only the flag i is supported. For a path, leave out the first slash`);
  }
  try {
    return new RegExp(source, used);
  } catch (error) {
    throw new Error(`is not a valid pattern: ${(error as Error).message}`);
  }
}

export interface Match {
  error?: RegExp;
  endpoint?: RegExp;
  file?: RegExp;
  title?: RegExp;
}

export interface CustomRule {
  id: string;
  match: Match;
  cause: Cause;
  reason: string;
  nextStep: string;
}

/** Everything given must match. */
export function matches(match: Match, test: TestRecord, call: FailedCall | null): boolean {
  if (match.error && !match.error.test(test.failure?.error?.text ?? '')) return false;
  if (match.endpoint && !(call && match.endpoint.test(endpointOf(call)))) return false;
  if (match.file && !match.file.test(test.file)) return false;
  return !match.title || match.title.test(test.title);
}

/** `ignoreEndpoints` is matched against "METHOD origin+path". */
export function isIgnored(call: FailedCall, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(`${call.method} ${call.origin}${call.path}`));
}
