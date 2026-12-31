/**
 * Playwright reporter. Add to playwright.config.ts:
 *
 *   reporter: [['list'], ['triageline/reporter']]
 */
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, relative, resolve } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult, TestStep } from '@playwright/test/reporter';
import { analyse } from '../core/analyse.ts';
import { parseError, parseHeadline, primaryIndex } from '../core/parse.ts';
import { retryTime } from '../core/retry.ts';
import { resultLine } from '../core/verdict.ts';
import { testStatus } from '../core/status.ts';
import { maskLine, type MaskOptions } from '../core/text.ts';
import { displayPath, findRepoRoot, folderInRepo, forwardSlashes, readOrigin, repoRelative } from '../environment.ts';
import { dropPrevious, restorePrevious, REPORT_FILE, RESULTS_DIR, RUN_FILE, setAsidePrevious, writeReport, writeRun } from '../results.ts';
import type { FailedAttempt, Location, RunFile, RunInfo, TestRecord } from '../types.ts';
import { VERSION } from '../version.ts';
import { readEvidence } from './evidence.ts';

export interface TriagelineReporterOptions {
  /** Name of this suite. Default: "default". */
  suite?: string;
  /** Folder for run.json and report.html. Relative paths start at the config file's folder. */
  outputDir?: string;
}

export default class TriagelineReporter implements Reporter {
  private readonly options: TriagelineReporterOptions;
  private config: FullConfig | null = null;
  private suite: Suite | null = null;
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
      const configDir = config.configFile ? dirname(config.configFile) : process.cwd();
      this.outputDir = resolve(configDir, this.options.outputDir ?? RESULTS_DIR);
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
      const run = this.buildRun(config, tests, result);
      const analysed = analyse(run);
      writeRun(this.outputDir, run);
      // `triageline merge` makes one report for all shards.
      if (!run.run.shard) writeReport(this.outputDir, analysed);
      dropPrevious(this.outputDir);
      const file = displayPath(resolve(this.outputDir, run.run.shard ? RUN_FILE : REPORT_FILE));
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

  private buildRun(config: FullConfig, tests: TestCase[], result: FullResult): RunFile {
    const root = findRepoRoot(tests[0] ? specFile(tests[0]) : config.rootDir);
    const maskOptions: MaskOptions = { root, home: homedir(), patterns: [] };
    const run: RunInfo = {
      suite: this.options.suite ?? 'default',
      startedAt: result.startTime.toISOString(),
      durationMs: Math.round(result.duration),
      playwrightVersion: config.version,
      runnerStatus: result.status,
      shard: config.shard,
      missingShards: [],
      ...readOrigin(process.env, root),
      workingDir: folderInRepo(root, process.cwd()),
      configArg: configArg(config.configFile),
    };
    return {
      schemaVersion: 1,
      tool: VERSION,
      run,
      globalErrors: this.globalErrors.map((error) => parseError(error, null, maskOptions).text),
      tests: tests.map((test) => testRecord(test, result.status, root, maskOptions)),
    };
  }
}

function configArg(configFile: string | undefined): string | null {
  if (!configFile) return null;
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

function testRecord(test: TestCase, runnerStatus: FullResult['status'], root: string, options: MaskOptions): TestRecord {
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
    line: test.location.file === spec ? test.location.line : null,
    status,
    durationMs: attempts.reduce((sum, attempt) => sum + attempt.durationMs, 0),
    attempts: attempts.length,
    retryMs: retryTime(status, attempts),
    failure: status === 'failed' || status === 'flaky' ? failedAttempt(test.results, root, options) : null,
    diagnosis: null,
  };
}

/** The attempt that decides the test: the last one with errors, or a `test.fail()` that passed. */
function failedAttempt(results: TestResult[], root: string, options: MaskOptions): FailedAttempt | null {
  const result = results.findLast((r) => r.errors.length > 0) ?? results.at(-1);
  if (!result) return null;
  const evidence = readEvidence(result.attachments, options);
  const primary = primaryIndex(result.errors);
  const error = result.errors[primary];
  return {
    retry: result.retry,
    status: result.status,
    error: error ? parseError(error, location(error, root), options) : null,
    otherErrors: result.errors.filter((_, i) => i !== primary).map((other) => parseHeadline(other, options)),
    steps: stepTitles(result.steps).slice(-10).map((title) => maskLine(title, options)),
    calls: evidence?.calls ?? null,
    callsDropped: evidence?.dropped ?? 0,
    page: null,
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
