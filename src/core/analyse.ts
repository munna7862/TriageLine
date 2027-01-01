import type { AnalysedRun, RunFile, RunInfo, TestRecord } from '../types.ts';
import { decisiveCall, diagnose } from './cause.ts';
import { type Diagnosed, groupFailures } from './group.ts';
import { expiredText, type KnownIssue, splitExpired } from './known.ts';
import { type CustomRule, isIgnored, matches } from './match.ts';
import { runVerdict } from './verdict.ts';

/** The part of the configuration that changes how a run is read. */
export interface AnalyseSettings {
  minTests: number;
  ignoreEndpoints: RegExp[];
  rules: CustomRule[];
  knownIssues: KnownIssue[];
  /** With placeholders: {runId}, {runNumber}, {attempt}, {suite}. */
  reportUrl: string | null;
}

export const DEFAULT_SETTINGS: AnalyseSettings = { minTests: 0, ignoreEndpoints: [], rules: [], knownIssues: [], reportUrl: null };

/** status → cause → group → verdict. The run file already has the parsed errors. */
export function analyse(file: RunFile, settings: AnalyseSettings = DEFAULT_SETTINGS): AnalysedRun {
  const diagnosed = new Map<string, Diagnosed>();
  const tests = file.tests.map((test): TestRecord => {
    const found = test.failure ? classify(test, settings) : null;
    const analysed = { ...test, diagnosis: found?.diagnosis ?? null };
    if (found) diagnosed.set(test.id, { ...found, test: analysed });
    return analysed;
  });
  const failures = tests.filter((test) => test.status === 'failed').flatMap((test) => diagnosed.get(test.id) ?? []);
  const counts: AnalysedRun['counts'] = { passed: 0, failed: 0, flaky: 0, skipped: 0, blocked: 0, 'not-run': 0, interrupted: 0, total: tests.length };
  for (const test of tests) counts[test.status] += 1;
  const { active, expired } = splitExpired(settings.knownIssues, file.run);
  const groups = groupFailures(failures, active);
  const { verdict, reasons } = runVerdict({ run: file.run, counts, groups, globalErrors: file.globalErrors, minTests: settings.minTests });
  return {
    schemaVersion: 1,
    tool: file.tool,
    run: file.run,
    verdict,
    verdictReasons: reasons,
    counts,
    groups,
    globalErrors: file.globalErrors,
    tests,
    expiredKnownIssues: expired.map(expiredText),
    knownIssues: active.map(({ match: _, ...issue }) => issue),
    reportUrl: fillReportUrl(settings.reportUrl, file.run),
  };
}

function classify(test: TestRecord, settings: AnalyseSettings): Diagnosed {
  const attempt = test.failure!;
  const ignore = (call: Parameters<typeof isIgnored>[0]) => isIgnored(call, settings.ignoreEndpoints);
  const call = decisiveCall(attempt.calls, ignore);
  const rule = settings.rules.find((candidate) => matches(candidate.match, test, call));
  if (rule) {
    const { id, cause, reason, nextStep } = rule;
    return { test, call, custom: true, diagnosis: { cause, lean: null, rule: id, reason, nextStep } };
  }
  return { test, call, custom: false, diagnosis: diagnose(attempt, ignore) };
}

/** Null when a placeholder has no value, for example outside CI. */
function fillReportUrl(template: string | null, run: RunInfo): string | null {
  if (!template) return null;
  const values: Record<string, string | undefined> = { suite: run.suite };
  if (run.ci) Object.assign(values, { runId: run.ci.runId, runNumber: String(run.ci.runNumber), attempt: String(run.ci.attempt) });
  let complete = true;
  const url = template.replace(/\{(runId|runNumber|attempt|suite)\}/g, (_, name: string) => {
    const value = values[name];
    if (!value) complete = false;
    return encodeURIComponent(value ?? '');
  });
  return complete ? url : null;
}
