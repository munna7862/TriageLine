/** Every published page, built from the data of all runs (docs/PLAN.md 7.10 and 8). */
import { earlierRuns, flakyHistory, groupHistory, passRates, retriesOfLastWeek, runKey, sharedGroups, suiteRuns, unseenIssues } from '../core/history.ts';
import { compareText } from '../core/group.ts';
import { plural } from '../core/verdict.ts';
import type { AnalysedRun } from '../types.ts';
import { causeText, durationText, historyText, knownText, percentText, retryText, timeText, VERDICT_TEXT, VERDICT_TONE } from './format.ts';
import { type Html, html, link } from './html.ts';
import { pageDocument } from './layout.ts';
import { countsText } from './markdown.ts';
import { runPage, verdictBox } from './run-page.ts';

const SHOWN_RUNS = 30;

/** Path below the published folder → page. The same runs give the same pages, whoever publishes. */
export function buildSite(runs: AnalysedRun[], tool: string): Map<string, string> {
  const pages = new Map<string, string>();
  const names = [...new Set(runs.map((run) => run.run.suite))].sort(compareText);
  const latest: AnalysedRun[] = [];
  for (const suite of names) {
    const { all, branch } = suiteRuns(suite, runs);
    latest.push(all.at(-1)!);
    pages.set(suitePath(suite), suitePage(suite, all, branch, tool));
    for (const run of all) {
      const earlier = earlierRuns(run, all);
      pages.set(runPath(run), runPage(run, {
        navigation: crumbs('../../', html`<a href="../../${suitePath(suite)}">${suite}</a>`),
        history: (group) => historyText(groupHistory(group, earlier)),
      }));
    }
  }
  pages.set('index.html', homePage(latest, tool));
  return pages;
}

const suitePath = (suite: string) => `suites/${suite}.html`;
const runPath = (run: AnalysedRun) => `runs/${run.run.suite}/${runKey(run.run)}.html`;

function crumbs(root: string, here: Html | null = null): Html {
  return html`<nav class="crumbs" aria-label="Pages"><a href="${root}index.html">All suites</a>${here && html` · ${here}`}</nav>`;
}

function badge(run: AnalysedRun): Html {
  return html`<span class="badge ${VERDICT_TONE[run.verdict]}">${VERDICT_TEXT[run.verdict]}</span>`;
}

/** The numbers, and for an incomplete run first why they are not the whole story. */
function resultText({ verdict, verdictReasons, counts }: AnalysedRun): string {
  const numbers = counts.total > 0 || verdict !== 'incomplete' ? [`${plural(counts.total, 'test')}: ${countsText(counts)}`] : [];
  return [...(verdict === 'incomplete' ? verdictReasons.slice(0, 1).map((reason) => `${reason}.`) : []), ...numbers].join(' ');
}

function homePage(latest: AnalysedRun[], tool: string): string {
  const shared = sharedGroups(latest);
  const attention = latest.filter((run) => run.verdict === 'needs-attention' || run.verdict === 'incomplete').length;
  const body = html`
<h1>Test runs</h1>
<p class="meta">${plural(latest.length, 'suite')}, ${attention === 0 ? 'nothing needs attention' : `${attention} to look at`}</p>
${shared.length > 0 && html`<h2>In more than one suite</h2><p class="note">The latest runs of these suites fail for the same reason.</p>
${shared.map(({ group, runs }) => html`<article class="card">
<div class="head"><h3>${group.title}</h3><span class="badge ${group.diagnosis.cause}">${causeText(group.diagnosis)}</span></div>
<p class="why">${group.diagnosis.reason}</p>
<p class="next">${runs.map(({ run, group: own }, index) => html`${index > 0 && ' · '}<a href="${runPath(run)}#g-${own.id}">${run.run.suite}</a>`)}</p>
</article>`)}`}
<h2>Suites</h2>
<ul class="rows">${latest.map((run) => html`<li>
<div class="head"><a class="name" href="${suitePath(run.run.suite)}">${run.run.suite}</a>${badge(run)}</div>
<p>${resultText(run)}</p>
<p class="meta">Latest run: ${link(runPath(run), timeText(run.run.startedAt))}${run.run.branch && ` · branch ${run.run.branch}`}</p></li>`)}</ul>`;
  return pageDocument({ title: 'Test runs', body, tool });
}

function suitePage(suite: string, all: AnalysedRun[], branch: AnalysedRun[], tool: string): string {
  const latest = all.at(-1)!;
  const newest = [...all].reverse();
  const older = newest.slice(SHOWN_RUNS);
  const body = html`
${crumbs('../')}
<h1>Suite: ${suite}</h1>
<p class="meta">Latest run: ${link(`../${runPath(latest)}`, timeText(latest.run.startedAt))}${latest.run.branch && ` · branch ${latest.run.branch}`}</p>
${verdictBox(latest)}
<p class="meta">${resultText(latest)}</p>
${passRateChart(branch)}
${lostTime(branch)}
${flakyTests(branch)}
${unseen(branch)}
<section aria-labelledby="runs"><h2 id="runs">Runs</h2>
<ul class="rows">${newest.slice(0, SHOWN_RUNS).map(runRow)}</ul>
${older.length > 0 && html`<details><summary>Show ${plural(older.length, 'older run')}</summary><ul class="rows">${older.map(runRow)}</ul></details>`}</section>`;
  return pageDocument({ title: `${VERDICT_TEXT[latest.verdict]}: ${suite}`, body, tool });
}

function runRow(run: AnalysedRun): Html {
  return html`<li><div class="head">${link(`../${runPath(run)}`, timeText(run.run.startedAt))}${badge(run)}</div>
<p class="meta">${resultText(run)}${run.run.branch && ` · branch ${run.run.branch}`}</p></li>`;
}

/** One line over the complete runs. The list of runs below is its table. */
function passRateChart(runs: AnalysedRun[]): Html | null {
  const points = passRates(runs);
  if (points.length === 0) return null;
  const rates = points.map((point) => point.rate);
  const average = rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
  const first = points[0]!;
  const last = points.at(-1)!;
  const text = html`<h2>Pass rate</h2><p>${percentText(last.rate)} in the latest complete run, ${percentText(average)} on average over ${plural(points.length, 'run')}. A flaky test counts as passed.</p>`;
  if (points.length === 1) return text;
  const [width, height] = [600, 90];
  // The axis starts at a full 10 %, and its lowest value is written next to it.
  const low = Math.min(0.9, Math.floor(Math.min(...rates) * 10) / 10);
  const at = points.map(({ run, rate }, index) => ({ run, rate, x: Math.round((index / (points.length - 1)) * width), y: Math.round(((1 - rate) / (1 - low)) * height) }));
  const label = `Pass rate of ${points.length} runs, from ${percentText(first.rate)} on ${first.run.run.startedAt.slice(0, 10)} to ${percentText(last.rate)} on ${last.run.run.startedAt.slice(0, 10)}`;
  return html`${text}
<div class="chart"><span>100%</span><span class="low">${percentText(low)}</span>
<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}"><path class="grid" d="M0 0H${width}M0 ${height}H${width}"/>
<polyline class="line" points="${at.map(({ x, y }) => `${x},${y}`).join(' ')}"/>
<circle cx="${at.at(-1)!.x}" cy="${at.at(-1)!.y}" r="5"/>
${at.map(({ run, rate, x, y }) => html`<circle class="hit" cx="${x}" cy="${y}" r="12"><title>${timeText(run.run.startedAt)}: ${percentText(rate)}</title></circle>`)}</svg>
<span class="days"><span>${first.run.run.startedAt.slice(0, 10)}</span><span>${last.run.run.startedAt.slice(0, 10)}</span></span></div>`;
}

function lostTime(runs: AnalysedRun[]): Html {
  const { runs: count, losses } = retriesOfLastWeek(runs);
  const until = runs.at(-1)!.run.startedAt.slice(0, 10);
  const used = retryText(losses);
  return html`<h2>Time lost to retries</h2><p>In the 7 days up to ${until}, in ${plural(count, 'run')}: ${used ? used.replace(/^R/, 'r') : 'retries used no test time.'}</p>`;
}

function flakyTests(runs: AnalysedRun[]): Html | null {
  const tests = flakyHistory(runs);
  if (tests.length === 0) return null;
  const row = ({ title, project, file, flaky, ran, retryMs }: (typeof tests)[number]) => html`<li><p class="name">${title}</p>
<p>Flaky in ${flaky} of ${plural(ran, 'run')} (${percentText(flaky / ran)}), ${durationText(retryMs)} of test time lost</p>
<p class="meta">${project && `${project} · `}${file}</p></li>`;
  const more = tests.slice(10);
  return html`<h2>Tests that are sometimes flaky</h2><p class="note">In the last ${SHOWN_RUNS} complete runs. The one that costs the most test time is first.</p>
<ul class="rows">${tests.slice(0, 10).map(row)}</ul>
${more.length > 0 && html`<details><summary>Show ${more.length} more</summary><ul class="rows">${more.map(row)}</ul></details>`}`;
}

function unseen(runs: AnalysedRun[]): Html | null {
  const issues = unseenIssues(runs);
  if (issues.length === 0) return null;
  return html`<h2>Known issues not seen</h2><p class="note">Their tests ran in the last 5 complete runs, and nothing matched. Are they fixed? Then remove them from the config file.</p>
<ul class="plain">${issues.map((issue) => html`<li>${link(issue.url, knownText(issue))}</li>`)}</ul>`;
}
