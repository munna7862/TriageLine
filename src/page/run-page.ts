import type { AnalysedRun, FailureGroup, TestRecord, TestStatus } from '../types.ts';
import { clueText } from '../core/clue.ts';
import { ALL_SHARDS } from '../core/merge.ts';
import { rerunCommand } from '../core/rerun.ts';
import { retryLosses } from '../core/retry.ts';
import { plural } from '../core/verdict.ts';
import { callLines, causeText, durationText, failurePlace, knownText, placeText, retryText, serverOf, sourceUrl, STATUS_TEXT, timeText, VERDICT_TEXT, VERDICT_TONE } from './format.ts';
import { type Html, html, link } from './html.ts';
import { pageDocument } from './layout.ts';
import { groupMarkdown } from './markdown.ts';

/** What only the published page of a run knows. */
export interface Published {
  /** Links to the other pages. */
  navigation: Html;
  /** One sentence on when the group was seen before. */
  history: (group: FailureGroup) => string;
}

/** `report.html`, and one page for each published run. */
export function runPage(run: AnalysedRun, published: Published | null = null): string {
  const byId = new Map(run.tests.map((test) => [test.id, test]));
  const body = html`
${published?.navigation}
<h1>Test run: ${run.run.suite}</h1>
${metaLine(run)}
${verdictBox(run)}
${countList(run.counts)}
${retryLine(run.tests)}
${globalErrors(run.globalErrors)}
${failures(run, byId, published)}
${expiredIssues(run.expiredKnownIssues)}
${flakyTests(run)}
${otherTests(run, 'interrupted', 'Interrupted tests', 'They were still running when the run stopped.')}
${otherTests(run, 'not-run', 'Tests that did not run', 'They never started. The reasons are at the top of this page.')}
${otherTests(run, 'blocked', 'Blocked tests', 'An earlier failure in the same serial block or hook stopped them. That failure is listed above.')}`;
  return pageDocument({ title: `${VERDICT_TEXT[run.verdict]}: ${run.run.suite}`, body, tool: run.tool });
}

function metaLine({ run, reportUrl }: AnalysedRun): Html {
  const commit = run.sha ? run.sha.slice(0, 7) : null;
  const parts: (Html | string)[] = [timeText(run.startedAt), `took ${durationText(run.durationMs)}`];
  if (run.shard) parts.push(run.shard.current === ALL_SHARDS ? plural(run.shard.total, 'shard') : `shard ${run.shard.current} of ${run.shard.total}`);
  if (run.branch) parts.push(`branch ${run.branch}`);
  if (commit) parts.push(html`commit ${link(run.repository && `${serverOf(run)}/${run.repository}/commit/${run.sha}`, commit)}`);
  if (run.playwrightVersion) parts.push(`Playwright ${run.playwrightVersion}`);
  if (run.ci) parts.push(link(run.ci.url, `CI run ${run.ci.runNumber}`));
  if (reportUrl) parts.push(link(reportUrl, 'Playwright report'));
  return html`<p class="meta">${parts.map((part, index) => html`${index > 0 && ' · '}${part}`)}</p>`;
}

export function verdictBox({ verdict, verdictReasons }: AnalysedRun): Html {
  return html`<div class="verdict ${VERDICT_TONE[verdict]}"><strong>${VERDICT_TEXT[verdict]}</strong>
${verdictReasons.length > 0 && html`<ul>${verdictReasons.map((reason) => html`<li>${reason}</li>`)}</ul>`}</div>`;
}

export function countList(counts: AnalysedRun['counts']): Html {
  const order: TestStatus[] = ['failed', 'flaky', 'blocked', 'not-run', 'interrupted', 'skipped', 'passed'];
  return html`<ul class="counts" aria-label="Number of tests">${order.map((status) => html`<li><b>${counts[status]}</b> ${STATUS_TEXT[status]}</li>`)}
<li><b>${counts.total}</b> in total</li></ul>`;
}

function retryLine(tests: TestRecord[]): Html | null {
  const text = retryText(retryLosses(tests));
  return text === null ? null : html`<p class="note">${text}</p>`;
}

function globalErrors(errors: string[]): Html | null {
  if (errors.length === 0) return null;
  return html`<h2>Errors outside the tests</h2>${errors.map((error) => html`<div class="card"><pre>${error}</pre></div>`)}`;
}

function expiredIssues(issues: string[]): Html | null {
  if (issues.length === 0) return null;
  return html`<h2>Expired known issues</h2><p class="note">They no longer apply. Fix them, or set a new date in the config file.</p>
<ul class="plain">${issues.map((issue) => html`<li>${issue}</li>`)}</ul>`;
}

function failures(run: AnalysedRun, byId: Map<string, TestRecord>, published: Published | null): Html {
  if (run.groups.length === 0) {
    return html`<h2>Failures</h2><p>${run.verdict === 'incomplete' ? 'No test failed, but the run is not complete.' : 'No test failed.'}</p>`;
  }
  return html`<h2>${plural(run.counts.failed, 'failed test')} in ${plural(run.groups.length, 'group')}</h2>
${ignoreHint(run.groups)}
<label class="filter" hidden>Filter by title, file, error or cause <input type="search" autocomplete="off" aria-describedby="filter-state"><span id="filter-state" role="status"></span></label>
${run.groups.map((group) => groupCard(run, group, group.testIds.map((id) => byId.get(id)!), published?.history(group)))}`;
}

/** One endpoint that always fails would take the blame for everything (7.10). */
function ignoreHint(groups: FailureGroup[]): Html | null {
  const failed = groups.reduce((sum, group) => sum + group.testIds.length, 0);
  const perEndpoint = new Map<string, number>();
  for (const { key, testIds } of groups) {
    if (!key.startsWith('api|')) continue;
    const endpoint = key.slice('api|'.length, key.lastIndexOf('|'));
    perEndpoint.set(endpoint, (perEndpoint.get(endpoint) ?? 0) + testIds.length);
  }
  const found = [...perEndpoint].find(([, count]) => count >= 5 && count > failed / 2);
  return found ? html`<p class="card">If <code>${found[0]}</code> always fails, add it to <code>ignoreEndpoints</code>.</p>` : null;
}

function groupCard(run: AnalysedRun, group: FailureGroup, tests: TestRecord[], history: string | undefined): Html {
  const { diagnosis } = group;
  const first = tests[0]!;
  const clue = clueText(tests);
  const rerun = rerunCommand(run.run, tests);
  const notRecorded = first.failure?.calls === null && !diagnosis.reason.includes('not recorded');
  return html`<article class="card" data-filter id="g-${group.id}">
<div class="head"><h3>${group.title}</h3><span class="badge ${diagnosis.cause}">${causeText(diagnosis)}</span><span class="size">${plural(tests.length, 'test')}</span></div>
<p class="note">In: ${first.title}${tests.length > 1 && `, and ${tests.length - 1} more`}</p>
${group.knownIssue && html`<p class="why"><strong>Known issue</strong> ${link(group.knownIssue.url, knownText(group.knownIssue))}</p>`}
<p class="why">${diagnosis.reason}</p>
${history && html`<p class="note">${history}</p>`}
${notRecorded && html`<p class="note">API calls were not recorded for ${tests.length === 1 ? 'this test' : 'these tests'}.</p>`}
${clue && html`<p class="clue">${clue}</p>`}
<p class="next"><strong>Next:</strong> ${diagnosis.nextStep}</p>
${rerun && html`<p class="again">${rerun.workingDir === null ? 'Run again:' : html`Run in <code>${rerun.workingDir}</code>:`}</p><pre>${rerun.command}</pre>`}
<div class="actions"><button type="button" hidden data-copy="${groupMarkdown(run, group, tests)}">Copy as Markdown</button>
${rerun && html`<button type="button" hidden data-copy="${rerun.command}">Copy command</button>`}</div>
<details><summary>Show ${tests.length === 1 ? 'the test' : `the ${tests.length} tests`} and the evidence</summary>
<ul class="tests">${tests.map((test) => failedTest(run, test))}</ul></details>
</article>`;
}

function failedTest({ run, reportUrl }: AnalysedRun, test: TestRecord): Html {
  const failure = test.failure!;
  const place = failurePlace(test);
  const links = [run.ci && link(run.ci.url, 'CI run'), reportUrl && link(reportUrl, 'Playwright report')].filter((item) => item !== null && item !== '');
  const showValues = failure.error && (failure.error.expected !== null || failure.error.received !== null);
  return html`<li><p class="title">${test.title}</p>
<p class="meta">${test.project && `${test.project} · `}${link(sourceUrl(run, place.file, place.line), placeText(place))}${place.file !== test.file && ` · test in ${test.file}`} · ${plural(test.attempts, 'attempt')}, ${durationText(test.durationMs)}${links.map((item) => html` · ${item}`)}</p>
<dl class="facts">
${showValues && html`<dt>Expected</dt><dd><code>${failure.error!.expected ?? 'not known'}</code></dd><dt>Received</dt><dd><code>${failure.error!.received ?? 'not known'}</code></dd>`}
<dt>API calls</dt><dd>${bullets(callLines(failure))}</dd>
${failure.steps.length > 0 && html`<dt>Steps before it</dt><dd>${bullets(failure.steps)}</dd>`}
${failure.otherErrors.length > 0 && html`<dt>Other errors</dt><dd>${bullets(failure.otherErrors)}</dd>`}
</dl>
${failure.error && html`<pre>${failure.error.text}</pre>`}</li>`;
}

function bullets(lines: string[]): Html {
  return lines.length === 1 ? html`${lines[0]}` : html`<ul>${lines.map((line) => html`<li>${line}</li>`)}</ul>`;
}

function flakyTests(run: AnalysedRun): Html | null {
  const tests = run.tests.filter((test) => test.status === 'flaky');
  if (tests.length === 0) return null;
  return html`<h2>${plural(tests.length, 'flaky test')}</h2><p class="note">Failed first, then passed on a retry.</p>
${tests.map((test) => html`<article class="card">
<div class="head"><h3>${test.title}</h3>${test.diagnosis && html`<span class="badge ${test.diagnosis.cause}">${causeText(test.diagnosis)}</span>`}</div>
${test.diagnosis && html`<p class="why">${test.diagnosis.reason}</p>`}
${test.failure && html`<details><summary>Show the evidence</summary><ul class="tests">${failedTest(run, test)}</ul></details>`}
</article>`)}`;
}

function otherTests(run: AnalysedRun, status: TestStatus, heading: string, note: string): Html | null {
  const tests = run.tests.filter((test) => test.status === status);
  if (tests.length === 0) return null;
  return html`<h2>${heading}</h2><p class="note">${note}</p>
<details${tests.length <= 10 && html` open`}><summary>${plural(tests.length, 'test')}</summary><ul class="plain">${tests.map((test) => html`<li>${test.title} <span class="size">${test.project && `${test.project} · `}${placeText(test)}</span></li>`)}</ul></details>`;
}
