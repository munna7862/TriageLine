#!/usr/bin/env node
/** The command line (docs/PLAN.md 7.9). Exit codes: 0 fine, 1 the run needs attention, 2 bad input. */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Config, CONFIG_FILE, loadConfig } from './config.ts';
import { analyse } from './core/analyse.ts';
import { applyPrivacy } from './core/privacy.ts';
import { resultLine } from './core/verdict.ts';
import { displayPath } from './environment.ts';
import { VERDICT_TEXT } from './page/format.ts';
import { REPORT_FILE, RESULTS_DIR, RUN_FILE, writeReport } from './results.ts';
import type { AnalysedRun, RunFile } from './types.ts';
import { VERSION } from './version.ts';

const USAGE = `triageline ${VERSION}

  triageline report [--input <run.json>] [--out <folder>] [--config <file>]
      Builds report.html again, for example after a change in ${CONFIG_FILE}.

  triageline check [--input <run.json>] [--config <file>]
      Prints the result. Exit code 0 when the run passed, 1 when it needs attention or is incomplete.

  triageline init
      Prints how to set Triageline up. Changes nothing.

The default input is ${RESULTS_DIR}/${RUN_FILE}.`;

const SETUP = `Set up Triageline in a Playwright project:

1. Install it.

   npm install --save-dev triageline

2. Add the reporter in playwright.config.ts.

   reporter: [['list'], ['triageline/reporter', { suite: 'ui' }]],

3. Use the evidence fixture, so that failed API calls can explain a failure.
   In the file that exports your own "test":

   import { mergeTests } from '@playwright/test';
   import { test as triagelineTest } from 'triageline/playwright';
   export const test = mergeTests(yourTest, triagelineTest);

   Without own fixtures: import { test, expect } from 'triageline/playwright';

4. Add this line to .gitignore.

   ${RESULTS_DIR}/

5. Run your tests and open ${RESULTS_DIR}/${REPORT_FILE} in the folder of your Playwright config.

Optional: ${CONFIG_FILE} next to playwright.config.ts for your own rules.`;

/** Wrong use or unusable files: one line on stderr, exit code 2. */
class InputError extends Error {}

function readRun(path: string): RunFile {
  let run: Partial<RunFile> | null;
  try {
    run = JSON.parse(readFileSync(path, 'utf8')) as Partial<RunFile> | null;
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    throw new InputError(missing ? `${displayPath(path)} does not exist. Run your tests with the Triageline reporter first.` : `${displayPath(path)} cannot be read: ${(error as Error).message}`);
  }
  if (run?.schemaVersion !== 1 || !run.run || !Array.isArray(run.tests) || !Array.isArray(run.globalErrors)) {
    throw new InputError(`${displayPath(path)} is not a run file of this version of Triageline.`);
  }
  return run as RunFile;
}

function readConfig(file: string | undefined): Config {
  const { config, errors } = loadConfig({ file: resolve(file ?? CONFIG_FILE), required: file !== undefined });
  if (errors.length > 0) throw new InputError(errors.join('\n'));
  return config;
}

function analyseFile(input: string, configFile: string | undefined): AnalysedRun {
  const config = readConfig(configFile);
  return analyse(applyPrivacy(readRun(input), config), config);
}

const TEXT_OPTION = { type: 'string' } as const;

function main(args: string[]): number {
  const [command, ...rest] = args;
  switch (command) {
    case 'report': {
      const { values } = parseArgs({ args: rest, options: { input: TEXT_OPTION, out: TEXT_OPTION, config: TEXT_OPTION } });
      const input = resolve(values.input ?? `${RESULTS_DIR}/${RUN_FILE}`);
      const out = resolve(values.out ?? dirname(input));
      const run = analyseFile(input, values.config);
      writeReport(out, run);
      console.log(`[triageline] ${resultLine(run)} Report: ${displayPath(resolve(out, REPORT_FILE))}`);
      return 0;
    }
    case 'check': {
      const { values } = parseArgs({ args: rest, options: { input: TEXT_OPTION, config: TEXT_OPTION } });
      const run = analyseFile(resolve(values.input ?? `${RESULTS_DIR}/${RUN_FILE}`), values.config);
      console.log([`${VERDICT_TEXT[run.verdict]}: ${resultLine(run)}`, ...run.verdictReasons.map((reason) => `- ${reason}`)].join('\n'));
      return run.verdict === 'passed' || run.verdict === 'known-only' ? 0 : 1;
    }
    case 'init':
      parseArgs({ args: rest, options: {} });
      console.log(SETUP);
      return 0;
    case '--version':
      console.log(VERSION);
      return 0;
    case '--help':
      console.log(USAGE);
      return 0;
    default:
      throw new InputError(`${command === undefined ? 'No command.' : `Unknown command "${command}".`}\n\n${USAGE}`);
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  // parseArgs names the wrong option in its message.
  console.error(`[triageline] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
