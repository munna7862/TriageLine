import type { AnalysedRun, RunInfo } from '../types.ts';
import type { Diagnosed } from './group.ts';
import { type Match, matches } from './match.ts';

/** An entry of `knownIssues`. `file` and `testTitle` are those two patterns as they were written. */
export type KnownIssue = AnalysedRun['knownIssues'][number] & { match: Match };

/** An entry applies until the end of its last day in UTC. The start of the run counts, so a report can be built again later. */
export function splitExpired(issues: KnownIssue[], { startedAt }: Pick<RunInfo, 'startedAt'>): { active: KnownIssue[]; expired: KnownIssue[] } {
  const isActive = (issue: KnownIssue) => startedAt.slice(0, 10) <= issue.expires;
  return { active: issues.filter(isActive), expired: issues.filter((issue) => !isActive(issue)) };
}

export function expiredText({ id, title, expires }: KnownIssue): string {
  return `${id}: ${title} (expired on ${expires})`;
}

/**
 * Cuts the failures of one group into parts that are known by one issue, or not at all.
 * An issue that matches every test wins, so that the group stays in one piece.
 */
export function splitByIssue(failures: Diagnosed[], issues: KnownIssue[]): { issue: KnownIssue | null; failures: Diagnosed[] }[] {
  const isMatch = (issue: KnownIssue) => ({ test, call }: Diagnosed) => matches(issue.match, test, call);
  const whole = issues.find((issue) => failures.every(isMatch(issue)));
  if (whole) return [{ issue: whole, failures }];
  const parts = new Map<KnownIssue | null, Diagnosed[]>();
  for (const failure of failures) {
    const issue = issues.find((candidate) => isMatch(candidate)(failure)) ?? null;
    parts.set(issue, [...(parts.get(issue) ?? []), failure]);
  }
  return [...parts].map(([issue, part]) => ({ issue, failures: part }));
}
