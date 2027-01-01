import type { Cause, Diagnosis, FailedAttempt, RunInfo, TestRecord, TestStatus, Verdict } from '../types.ts';

export const VERDICT_TEXT: Record<Verdict, string> = {
  passed: 'Passed',
  'known-only': 'Known issues only',
  'needs-attention': 'Needs attention',
  incomplete: 'Incomplete',
};

const CAUSE_TEXT: Record<Cause, string> = {
  product: 'Product',
  environment: 'Environment',
  'test-code': 'Test code',
  'test-data': 'Test data',
  unknown: 'To investigate',
};

export const STATUS_TEXT: Record<TestStatus, string> = {
  passed: 'passed', failed: 'failed', flaky: 'flaky', skipped: 'skipped', blocked: 'blocked', 'not-run': 'did not run', interrupted: 'interrupted',
};

/** "Product", or "To investigate, possibly test code" */
export function causeText({ cause, lean }: Diagnosis): string {
  return cause === 'unknown' && lean ? `${CAUSE_TEXT.unknown}, possibly ${CAUSE_TEXT[lean].toLowerCase()}` : CAUSE_TEXT[cause];
}

export function knownText({ id, title }: { id: string; title: string }): string {
  return `${id}: ${title}`;
}

/** 850 ms, 12 s, 3 min 20 s, 1 h 5 min */
export function durationText(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const [big, small, bigUnit, smallUnit] = seconds < 3600
    ? [Math.floor(seconds / 60), seconds % 60, 'min', 's']
    : [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), 'h', 'min'];
  return small === 0 ? `${big} ${bigUnit}` : `${big} ${bigUnit} ${small} ${smallUnit}`;
}

/** "Retries used 3 min 20 s of test time: 2 min on flaky tests, 1 min 20 s on failed tests." */
export function retryText(lost: { total: number; flaky: number; failed: number } | null): string | null {
  if (!lost) return null;
  const parts = [lost.flaky > 0 && `${durationText(lost.flaky)} on flaky tests`, lost.failed > 0 && `${durationText(lost.failed)} on failed tests`];
  return `Retries used ${durationText(lost.total)} of test time: ${parts.filter(Boolean).join(', ')}.`;
}

/** 2027-01-01 05:30 UTC */
export function timeText(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function serverOf(run: RunInfo): string {
  return /^https?:\/\/[^/]+/.exec(run.ci?.url ?? '')?.[0] ?? 'https://github.com';
}

/** The line of a file on the server that ran CI, or on github.com. */
export function sourceUrl(run: RunInfo, file: string, line: number | null): string | null {
  if (!run.repository || !run.sha) return null;
  const path = file.split('/').map(encodeURIComponent).join('/');
  return `${serverOf(run)}/${run.repository}/blob/${run.sha}/${path}${line === null ? '' : `#L${line}`}`;
}

export function placeText(place: { file: string; line: number | null }): string {
  return place.line === null ? place.file : `${place.file}:${place.line}`;
}

/** Where the test failed, or else where it is written. */
export function failurePlace(test: TestRecord): { file: string; line: number | null } {
  return test.failure?.error?.location ?? test;
}

/** What is known about API calls, in one line for each call. */
export function callLines({ calls, callsDropped }: FailedAttempt): string[] {
  if (calls === null) return ['API calls were not recorded for this test.'];
  if (calls.length === 0) return ['No API call failed.'];
  const lines = calls.map((call) => `${call.method} ${call.origin}${call.path} → ${call.status ?? `no answer (${call.failure})`}`);
  return callsDropped > 0 ? [`${callsDropped} earlier failed calls are not listed.`, ...lines] : lines;
}
