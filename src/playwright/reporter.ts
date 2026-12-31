/**
 * Playwright reporter. Add to playwright.config.ts:
 *
 *   reporter: [['list'], ['triageline/reporter']]
 */
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, relative, resolve } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult, TestStep } from '@playwright/test/reporter';
import { type Config, CONFIG_FILE, loadConfig } from '../config.ts';
import { analyse } from '../core/analyse.ts';
import { parseError, parseHeadline, primaryIndex } from '../core/parse.ts';
import { retryTime } from '../core/retry.ts';
import { resultLine } from '../core/verdict.ts';
import { testStatus } from '../core/status.ts';
import { maskLine, type MaskOptions } from '../core/text.ts';
import { displayPath, findRepoRoot, folderInRepo, forwardSlashes, isOutside, readOrigin, repoRelative } from '../environment.ts';
import { summaryMarkdown } from '../page/markdown.ts';
import { dropPrevious, restorePrevious, REPORT_FILE, RESULTS_DIR, RUN_FILE, setAsidePrevious, writeReport, writeRun } from '../results.ts';
import type { AnalysedRun, FailedAttempt, Location, RunFile, RunInfo, TestRecord } from '../types.ts';
import { VERSION } from '../version.ts';
import { readEvidence } from './evidence.ts';

export interface TriagelineReporterOptions {
  /** Name of this suite. Default: "default". */
  suite?: string;
  /** Folder for run.json and report.html. Relative paths start at the config file's folder. */
  outputDir?: string;
  /** Config file. Default: triageline.config.json in the folder of the Playwright config. */
  configFile?: string;
  /** Address of your Playwright report, with {runId}, {runNumber}, {attempt} or {suite}. */
  reportUrl?: string;
  /** Fewer tests than this make the run incomplete. */
  minTests?: number;
  /** false: leave out expected and received values and everything else that can hold them. */
  storeValues?: boolean;
  /** false: do not say what the page looked like when an element was missing. */
  pageClues?: boolean;
}

export default class TriagelineReporter implements Reporter {
  private readonly options: TriagelineReporterOptions;
  private config: FullConfig | null = null;
  private suite: Suite | null = null;
  private configDir = '';
  private outputDir = '';
  private previous: string[] = [];
  private failed = false;
  private readonly globalErrors: TestError[] = [];

  constructor(options: TriagelineReporterOptions = {}) {
    this.options = options;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.guard(() => {
      this.config = config;
      this.suite = suite;
      this.configDir = config.configFile ? dirname(config.configFile) : process.cwd();
      this.outputDir = resolve(this.configDir, this.options.outputDir ?? RESULTS_DIR);
      this.previous = setAsidePrevious(this.outputDir);
    });
  }

  onError(error: TestError): void {
    this.globalErrors.push(error);
  }

  onEnd(result: FullResult): void {
    this.guard(() => {
      const { config, suite } = this;
      if (!config || !suite) return;
      const tests = suite.allTests();
      // `playwright test --list` ends like a run that passed, but no test has a result.
      if (result.status === 'passed' && tests.length > 0 && tests.every((test) => test.results.length === 0)) {
        restorePrevious(this.outputDir, this.previous);
        return;
      }
      const settings = this.readSettings();
      const run = this.buildRun(config, tests, result, settings);
      const analysed = analyse(run, settings);
      writeRun(this.outputDir, run);
      // `triageline merge` makes one report for all shards.
      if (!run.run.shard) writeReport(this.outputDir, analysed);
      dropPrevious(this.outputDir);
      const file = displayPath(resolve(this.outputDir, run.run.shard ? RUN_FILE : REPORT_FILE));
      if (!run.run.shard) addJobSummary(analysed);
      console.log(`[triageline] ${resultLine(analysed)} ${run.run.shard ? 'Results' : 'Report'}: ${file}`);
    });
  }

  printsToStdio(): boolean {
    return false;
  }

  /** An error in a reporter would change the exit code of the run (plan section 3). */
  private guard(action: () => void): void {
    if (this.failed) return;
    try {
      action();
    } catch (error) {
      this.failed = true;
      console.error(`[triageline] Warning: no report was written. ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private readSettings(): Config {
    const { configFile } = this.options;
    const { config, errors } = loadConfig({
      file: resolve(this.configDir, configFile ?? CONFIG_FILE), required: configFile !== undefined, options: this.options, env: process.env,
    });
    for (const error of errors) console.error(`[triageline] ${error}`);
    return config;
  }

  private buildRun(config: FullConfig, tests: TestCase[], result: FullResult, settings: Config): RunFile {
    const root = findRepoRoot(tests[0] ? specFile(tests[0]) : config.rootDir);
    const maskOptions: MaskOptions = { root, home: homedir(), patterns: settings.redact };
    const run: RunInfo = {
      suite: settings.suite,
      startedAt: result.startTime.toISOString(),
      durationMs: Math.round(result.duration),
      playwrightVersion: config.version,
      runnerStatus: result.status,
      shard: config.shard,
      missingShards: [],
      ...readOrigin(process.env, root),
      workingDir: folderInRepo(root, process.cwd()),
      configArg: configArg(config.configFile, root),
    };
    // Every spec file is read once, for all of its tests.
    const files = new Map<string, string[]>();
    return {
      schemaVersion: 1,
      tool: VERSION,
      run,
      globalErrors: this.globalErrors.map((error) => parseError(error, null, maskOptions, settings.storeValues).text),
      tests: tests.map((test) => testRecord(test, result.status, root, maskOptions, settings, files)),
    };
  }
}

/** A short summary on the page of the CI job. The report is written already, so an error here is no problem. */
function addJobSummary(run: AnalysedRun): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  try {
    appendFileSync(file, `${summaryMarkdown(run)}\n`);
  } catch (error) {
    console.error(`[triageline] Warning: no job summary was written. ${(error as Error).message}`);
  }
}

function configArg(configFile: string | undefined, root: string): string | null {
  if (!configFile) return null;
  // Folder names outside the repository are private, and so is the way from there into it. The dots also say that there is no command to run it again.
  if ([configFile, process.cwd()].some((path) => isOutside(relative(root, path)))) return `…/${basename(configFile)}`;
  const isDefault = dirname(configFile) === process.cwd() && /^playwright\.config\.[cm]?[jt]s$/.test(basename(configFile));
  return isDefault ? null : forwardSlashes(relative(process.cwd(), configFile));
}

/** The file that declares the suite. A test made by a helper has another location. */
function specFile(test: TestCase): string {
  for (let suite: Suite | undefined = test.parent; suite; suite = suite.parent) {
    if (suite.type === 'file' && suite.location) return suite.location.file;
  }
  return test.location.file;
}

function testRecord(test: TestCase, runnerStatus: FullResult['status'], root: string, options: MaskOptions, settings: Config, files: Map<string, string[]>): TestRecord {
  const spec = specFile(test);
  const status = testStatus(
    { outcome: test.outcome(), expectedStatus: test.expectedStatus, last: test.results.at(-1) ?? null },
    runnerStatus,
  );
  const attempts = test.results.map((r) => ({ durationMs: Math.round(r.duration), asExpected: r.status === test.expectedStatus }));
  return {
    id: test.id,
    // titlePath() starts with the root, the project and the file.
    title: maskLine(test.titlePath().slice(3).join(' › '), options),
    project: test.parent.project()?.name ?? '',
    file: repoRelative(root, spec),
    line: test.location.file === spec && startsCall(test.location, files) ? test.location.line : null,
    status,
    durationMs: attempts.reduce((sum, attempt) => sum + attempt.durationMs, 0),
    attempts: attempts.length,
    retryMs: retryTime(status, attempts),
    failure: status === 'failed' || status === 'flaky' ? failedAttempt(test.results, test.expectedStatus, root, options, settings) : null,
    diagnosis: null,
  };
}

/**
 * Playwright 1.56.0 sometimes reports the line of the compiled file for an ES module (decision D22).
 * A line that cannot start a call is wrong, and without a line the re-run command takes the whole file.
 */
export function startsCall({ file, line, column }: { file: string; line: number; column: number }, files: Map<string, string[]> = new Map()): boolean {
  try {
    const lines = files.get(file) ?? readFileSync(file, 'utf8').split('\n');
    files.set(file, lines);
    // The name of the call, or in CommonJS files the bracket after it.
    return /[\p{L}\p{N}_$(]/u.test(lines[line - 1]?.[column - 1] ?? '');
  } catch {
    return true;
  }
}

/**
 * The attempt that decides the test: the last one that did not end as expected. In a flaky
 * `test.fail()`, that is the one that passed, and the later error is the one the user wanted.
 */
function failedAttempt(results: TestResult[], expected: TestCase['expectedStatus'], root: string, options: MaskOptions, { storeValues, pageClues }: Config): FailedAttempt | null {
  const result =
    results.findLast((r) => r.status !== expected && r.status !== 'skipped' && r.status !== 'interrupted') ??
    results.findLast((r) => r.errors.length > 0) ?? results.at(-1);
  if (!result) return null;
  const evidence = readEvidence(result.attachments, options);
  const primary = primaryIndex(result.errors);
  const error = result.errors[primary];
  return {
    retry: result.retry,
    status: result.status,
    error: error ? parseError(error, location(error, root), options, storeValues) : null,
    otherErrors: result.errors.filter((_, i) => i !== primary).map((other) => parseHeadline(other, options)),
    steps: stepTitles(result.steps).slice(-10).map((title) => maskLine(title, options)),
    calls: evidence?.calls ?? null,
    callsDropped: evidence?.dropped ?? 0,
    page: storeValues && pageClues ? (evidence?.page ?? null) : null,
  };
}

function location(error: TestError, root: string): Location | null {
  const found = error.location;
  // Errors inside page.evaluate have a location that is not a file.
  if (!found || !existsSync(found.file) || !statSync(found.file).isFile()) return null;
  return { file: repoRelative(root, found.file), line: found.line };
}

/** Titles of test.step, in the order they started. Playwright's own steps can hold typed text. */
function stepTitles(steps: TestStep[]): string[] {
  return steps.flatMap((step) => [...(step.category === 'test.step' ? [step.title] : []), ...stepTitles(step.steps)]);
}
