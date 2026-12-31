import type { FailedAttempt, RunFile } from '../types.ts';
import { parseHeadline } from './parse.ts';
import { mask, NO_MASK_OPTIONS } from './text.ts';

export interface PrivacySettings {
  redact: RegExp[];
  storeValues: boolean;
  pageClues: boolean;
}

/** Applies the settings to a run file that exists already, for example after a config change. */
export function applyPrivacy(file: RunFile, { redact, storeValues, pageClues }: PrivacySettings): RunFile {
  const options = { ...NO_MASK_OPTIONS, patterns: redact };
  const hide = <T>(value: T): T => {
    if (typeof value === 'string') return mask(value, options) as T;
    if (Array.isArray(value)) return value.map(hide) as T;
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hide(item)])) as T;
    return value;
  };
  const attempt = (failure: FailedAttempt): FailedAttempt => ({
    ...hide(failure),
    // Not text of the user, and the rules need them as they are.
    status: failure.status,
    page: pageClues && storeValues ? hide(failure.page) : null,
    error: failure.error && {
      ...hide(failure.error),
      location: failure.error.location,
      matcher: failure.error.matcher,
      action: failure.error.action,
      signals: failure.error.signals,
      ...(storeValues ? {} : { text: mask(failure.error.headline, options), expected: null, received: null }),
    },
  });
  return {
    ...file,
    globalErrors: file.globalErrors.map((text) => (storeValues ? hide(text) : parseHeadline({ message: text }, options))),
    tests: file.tests.map((test) => ({ ...test, title: hide(test.title), failure: test.failure && attempt(test.failure) })),
  };
}
