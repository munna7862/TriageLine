import { createHash } from 'node:crypto';
import type { Diagnosis, FailedCall, FailureGroup, TestRecord } from '../types.ts';
import { describeCall, endpointOf } from './cause.ts';
import { type KnownIssue, splitByIssue } from './known.ts';
import { normaliseHeadline } from './text.ts';

/** A failed test with its cause and the call that can decide it. */
export interface Diagnosed {
  test: TestRecord;
  diagnosis: Diagnosis;
  call: FailedCall | null;
  /** True when a rule of the user named the cause. */
  custom: boolean;
}

/** 'Order 123' and 'Order 124' are one locator. nth(1) stays, because it is outside quotes. */
export function normaliseLocator(locator: string): string {
  return locator.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, (quoted) => quoted.replace(/\d+/g, '#'));
}

/** What makes two failures the same (7.4). When in doubt, split. */
export function groupKey({ test, diagnosis: { rule }, call, custom }: Diagnosed): string {
  const error = test.failure?.error ?? null;
  const headline = normaliseHeadline(error?.headline ?? '');
  const locator = error?.locator ? normaliseLocator(error.locator) : null;
  if (custom) return ['rule', rule, call ? endpointOf(call) : (locator ?? headline)].join('|');
  if (rule === 'app-unreachable') return ['net', error?.netCode, error?.netTarget].join('|');
  if (rule === 'browser-missing') return 'browser';
  if (rule.startsWith('api-') && call) return ['api', endpointOf(call), call.status ?? call.failure].join('|');
  if (rule === 'passed-unexpectedly') return ['pass', test.id].join('|');

  const file = error?.location?.file ?? test.file;
  if (locator && ['strict-mode', 'element-missing', 'element-not-ready'].includes(rule)) {
    return ['loc', rule, error?.matcher ?? error?.action, locator, file].join('|');
  }
  // In a shared page object, the line joins its tests. In a spec file, every test stands alone.
  // Titles that differ only in a hidden part look the same, so these tests are told apart by their id.
  const title = /\[(?:hidden|email)\]/.test(test.title) ? `${test.title}|${test.id}` : test.title;
  const place = file === test.file ? title : String(error?.location?.line);
  if (locator && rule === 'value-mismatch') return ['val', error?.matcher, locator, file, place].join('|');
  return ['msg', rule, headline, file, place].join('|');
}

export function groupTitle({ test, diagnosis: { rule }, call, custom }: Diagnosed): string {
  const error = test.failure?.error;
  if (!error) return rule === 'passed-unexpectedly' ? `Passed, but was expected to fail: ${test.title}` : test.title;
  if (call && (custom || rule.startsWith('api-'))) return describeCall(call);
  const what = error.matcher ?? error.action;
  return what && error.locator ? `${what} ${error.locator}` : error.headline;
}

export function groupId(key: string): string {
  return createHash('sha1').update(key).digest('hex').slice(0, 10);
}

/** Failed tests with the same cause become one group. Groups without a known issue first, then the largest, then by title. */
export function groupFailures(failures: Diagnosed[], issues: KnownIssue[] = []): FailureGroup[] {
  const byKey = new Map<string, Diagnosed[]>();
  for (const failure of failures) {
    const key = groupKey(failure);
    const same = byKey.get(key);
    if (same) same.push(failure);
    else byKey.set(key, [failure]);
  }
  const groups = [...byKey].flatMap(([baseKey, members]) => {
    const parts = splitByIssue(members, issues);
    return parts.map(({ issue, failures: [first, ...rest] }): FailureGroup => {
      const key = issue && parts.length > 1 ? `${baseKey}|${issue.id}` : baseKey;
      return {
        id: groupId(key), baseId: groupId(baseKey), key, title: groupTitle(first!), diagnosis: first!.diagnosis,
        knownIssue: issue && { id: issue.id, title: issue.title, url: issue.url },
        testIds: [first!, ...rest].map(({ test }) => test.id),
      };
    });
  });
  return groups.sort((a, b) =>
    Number(a.knownIssue !== null) - Number(b.knownIssue !== null) || b.testIds.length - a.testIds.length || compareText(a.title, b.title) || compareText(a.key, b.key));
}

/** Same order on every machine, whatever its language. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
