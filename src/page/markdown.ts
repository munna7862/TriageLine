import type { AnalysedRun, FailureGroup, TestRecord } from '../types.ts';
import { clueText } from '../core/clue.ts';
import { rerunCommand } from '../core/rerun.ts';
import { plural } from '../core/verdict.ts';
import { callLines, causeText, failurePlace, knownText, placeText, VERDICT_TEXT } from './format.ts';

const MAX_TESTS = 10;

/** Text that Markdown shows as it is. An @ followed by a name would notify a person on GitHub. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/[\\`*_{}[\]()#|~>]/g, '\\$&')
    .replace(/@(?=\w)/g, '@\u200b');
}

export function codeSpan(text: string): string {
  const line = text.replace(/\s+/g, ' ');
  const fence = longestRun(line) + '`';
  return line.startsWith('`') || line.endsWith('`') ? `${fence} ${line} ${fence}` : `${fence}${line}${fence}`;
}

export function codeBlock(text: string, language = 'text'): string {
  const run = longestRun(text);
  const fence = run.length >= 3 ? `${run}\`` : '```';
  return `${fence}${language}\n${text}\n${fence}`;
}

function longestRun(text: string): string {
  return (text.match(/`+/g) ?? []).reduce((longest, run) => (run.length > longest.length ? run : longest), '');
}

/** One group for an issue. Pass its tests when they are known: looking them up is slow in a very long run. */
export function groupMarkdown(run: AnalysedRun, group: FailureGroup, tests: TestRecord[] = group.testIds.map((id) => run.tests.find((test) => test.id === id)!)): string {
  const first = tests[0]!;
  const { diagnosis } = group;
  const clue = clueText(tests);
  const rerun = rerunCommand(run.run, tests);
  const lines = [
    `### ${escapeMarkdown(group.title)}`,
    '',
    `**Cause:** ${causeText(diagnosis)}`,
    `**Why:** ${escapeMarkdown(diagnosis.reason)}`,
    ...(group.knownIssue ? [`**Known issue:** ${escapeMarkdown(knownText(group.knownIssue))}${group.knownIssue.url ? ` (${group.knownIssue.url})` : ''}`] : []),
    ...(clue ? [`**Page:** ${escapeMarkdown(clue)}`] : []),
    `**Next step:** ${escapeMarkdown(diagnosis.nextStep)}`,
    '',
    `**${plural(tests.length, 'failed test')}:**`,
    '',
    ...tests.slice(0, MAX_TESTS).map((test) => `- ${testMarkdown(test)}`),
  ];
  if (tests.length > MAX_TESTS) lines.push(`- and ${tests.length - MAX_TESTS} more`);
  if (first.failure?.error) lines.push('', codeBlock(first.failure.error.text));
  if (first.failure && first.failure.calls?.length) lines.push('', codeBlock(callLines(first.failure).join('\n')));
  if (rerun) lines.push('', rerun.workingDir === null ? 'Run again:' : `Run in ${codeSpan(rerun.workingDir)}:`, '', codeBlock(rerun.command, 'bash'));
  if (run.run.ci) lines.push('', `[CI run](${run.run.ci.url})`);
  return `${lines.join('\n')}\n`;
}

function testMarkdown(test: TestRecord): string {
  return `${codeSpan(test.title)}${test.project ? ` (${codeSpan(test.project)})` : ''} at ${codeSpan(placeText(failurePlace(test)))}`;
}

/** The short summary for the page of the CI job. */
export function summaryMarkdown(run: AnalysedRun): string {
  const { counts, groups } = run;
  const lines = [
    `## ${VERDICT_TEXT[run.verdict]}: ${escapeMarkdown(run.run.suite)}`,
    '',
    ...run.verdictReasons.map((reason) => `- ${escapeMarkdown(reason)}`),
    ...(run.verdictReasons.length > 0 ? [''] : []),
    `${plural(counts.total, 'test')}: ${countsText(counts)}`,
  ];
  if (groups.length > 0) {
    lines.push('', '| Failure | Tests | Cause |', '|---|---|---|');
    for (const group of groups.slice(0, MAX_TESTS)) {
      lines.push(`| ${escapeMarkdown(group.title)} | ${group.testIds.length} | ${causeText(group.diagnosis)}${group.knownIssue ? ` (known issue ${group.knownIssue.id})` : ''} |`);
    }
    if (groups.length > MAX_TESTS) lines.push('', `And ${plural(groups.length - MAX_TESTS, 'more group', 'more groups')}.`);
  }
  if (run.reportUrl) lines.push('', `[Full report](${run.reportUrl})`);
  return `${lines.join('\n')}\n`;
}

export function countsText(counts: AnalysedRun['counts']): string {
  const names = { passed: 'passed', failed: 'failed', flaky: 'flaky', blocked: 'blocked', 'not-run': 'did not run', interrupted: 'interrupted', skipped: 'skipped' } as const;
  const always = ['passed', 'failed', 'flaky'];
  return (Object.keys(names) as (keyof typeof names)[])
    .filter((status) => always.includes(status) || counts[status] > 0)
    .map((status) => `${counts[status]} ${names[status]}`)
    .join(', ');
}
