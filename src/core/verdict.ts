import type { AnalysedRun, FailureGroup, RunInfo, Verdict } from '../types.ts';

/** 1 test, 2 tests */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** The one line in the terminal, for example "7 failed tests in 3 groups (2 named, 1 to investigate)." */
export function resultLine({ verdict, verdictReasons, counts, groups }: Pick<AnalysedRun, 'verdict' | 'verdictReasons' | 'counts' | 'groups'>): string {
  const named = groups.filter((group) => group.diagnosis.cause !== 'unknown').length;
  const sentences = [
    groups.length === 0
      ? `No failed tests in ${plural(counts.total, 'test')}.`
      : `${plural(counts.failed, 'failed test')} in ${plural(groups.length, 'group')} (${named} named, ${groups.length - named} to investigate).`,
  ];
  if (counts.flaky > 0) sentences.push(`${plural(counts.flaky, 'flaky test')}.`);
  if (verdict === 'incomplete') sentences.push(`Incomplete: ${verdictReasons[0]}.`);
  return sentences.join(' ');
}

export interface VerdictInput {
  run: RunInfo;
  counts: AnalysedRun['counts'];
  groups: FailureGroup[];
  globalErrors: string[];
  minTests: number;
}

/** The result of the whole run, with every reason in plain words (7.5). */
export function runVerdict({ run, counts, groups, globalErrors, minTests }: VerdictInput): { verdict: Verdict; reasons: string[] } {
  // Nothing else can be said about such a run.
  if (run.runnerStatus === 'missing') return { verdict: 'incomplete', reasons: ['No results were produced'] };
  const incomplete: string[] = [];
  if (run.runnerStatus === 'timedout') incomplete.push('The run hit its global timeout');
  if (run.runnerStatus === 'interrupted') incomplete.push('The run was interrupted');
  if (globalErrors.length > 0) incomplete.push(`${plural(globalErrors.length, 'error')} outside the tests`);
  for (const shard of run.missingShards) incomplete.push(`Shard ${shard}${run.shard ? ` of ${run.shard.total}` : ''} is missing`);
  if (counts['not-run'] > 0) incomplete.push(`${plural(counts['not-run'], 'test')} did not run`);
  if (counts.interrupted > 0) incomplete.push(`${plural(counts.interrupted, 'test')} ${counts.interrupted === 1 ? 'was' : 'were'} interrupted`);
  if (counts.total < minTests) incomplete.push(`Only ${plural(counts.total, 'test')} found, at least ${minTests} expected`);
  if (run.runnerStatus === 'failed' && counts.failed === 0 && counts.flaky === 0 && globalErrors.length === 0) {
    incomplete.push('Playwright reported a failure, but no test failed');
  }

  const newGroups = groups.filter((group) => !group.knownIssue);
  const newTests = newGroups.reduce((sum, group) => sum + group.testIds.length, 0);
  const attention: string[] = [];
  if (newTests > 0) attention.push(`${plural(newTests, 'failed test')} in ${plural(newGroups.length, 'group')} without a known issue`);
  if (run.runnerStatus === 'failed' && counts.failed === 0 && counts.flaky > 0) attention.push('Playwright failed the run because of flaky tests');

  if (incomplete.length > 0) return { verdict: 'incomplete', reasons: [...incomplete, ...attention] };
  if (attention.length > 0) return { verdict: 'needs-attention', reasons: attention };
  if (counts.failed > 0) return { verdict: 'known-only', reasons: [counts.failed === 1 ? 'The 1 failed test matches a known issue' : `All ${counts.failed} failed tests match known issues`] };
  return { verdict: 'passed', reasons: [] };
}
