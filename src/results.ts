/** The files in triageline-results/. */
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { summaryMarkdown } from './page/markdown.ts';
import { runPage } from './page/run-page.ts';
import type { AnalysedRun, RunFile } from './types.ts';

export const RESULTS_DIR = 'triageline-results';
export const RUN_FILE = 'run.json';
export const REPORT_FILE = 'report.html';
const FILES = [RUN_FILE, REPORT_FILE];

/**
 * Sets the last run's files aside when a run starts, so that a crash cannot leave an old result
 * behind. Returns the names that `restorePrevious` may put back.
 */
export function setAsidePrevious(dir: string): string[] {
  return FILES.filter((name) => {
    const path = join(dir, name);
    // Left by a run that crashed. It must not come back as the last result.
    rmSync(`${path}.previous`, { force: true });
    if (!existsSync(path)) return false;
    renameSync(path, `${path}.previous`);
    return true;
  });
}

export function restorePrevious(dir: string, names: string[]): void {
  for (const name of names) renameSync(join(dir, `${name}.previous`), join(dir, name));
}

export function dropPrevious(dir: string): void {
  for (const name of FILES) rmSync(join(dir, `${name}.previous`), { force: true });
}

export function writeRun(dir: string, run: RunFile): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, RUN_FILE), `${JSON.stringify(run, null, 1)}\n`);
}

export function writeReport(dir: string, run: AnalysedRun): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, REPORT_FILE), runPage(run));
}

/** A short summary on the page of the CI job. The report is written already, so an error here is no problem. */
export function addJobSummary(run: AnalysedRun): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  try {
    appendFileSync(file, `${summaryMarkdown(run)}\n`);
  } catch (error) {
    console.error(`[triageline] Warning: no job summary was written. ${(error as Error).message}`);
  }
}
