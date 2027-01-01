#!/usr/bin/env node
/** The command line (docs/PLAN.md 7.9). Exit codes: 0 fine, 1 the run needs attention or could not be published, 2 bad input. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { type Config, CONFIG_FILE, checkRun, loadConfig, problemOf, readSuite } from './config.ts';
import { analyse } from './core/analyse.ts';
import { ALL_SHARDS, mergeRuns } from './core/merge.ts';
import { applyPrivacy } from './core/privacy.ts';
import { plural, resultLine } from './core/verdict.ts';
import { displayPath, findRepoRoot, folderInRepo, originUrl, readOrigin } from './environment.ts';
import { VERDICT_TEXT } from './page/format.ts';
import { publishFolder, PublishError } from './publish/git.ts';
import { updateSite } from './publish/site.ts';
import { addJobSummary, REPORT_FILE, RESULTS_DIR, RUN_FILE, writeReport, writeRun } from './results.ts';
import type { AnalysedRun, RunFile } from './types.ts';
import { VERSION } from './version.ts';

const USAGE = `triageline ${VERSION}

  triageline report [--input <run.json>] [--out <folder>] [--config <file>]
      Builds report.html again, for example after a change in ${CONFIG_FILE}.

  triageline merge <folder...> [--out <folder>] [--config <file>]
      Makes one run of the shards whose ${RUN_FILE} is somewhere below the folders.

  triageline publish [--suite <name>] [--input <run.json>] [--config <file>] [--dry-run]
                     [--branch gh-pages] [--dir triage] [--remote <address>] [--keep-days 90]
      Adds the run to the pages on a branch of your repository. Without a run file, the run
      is added as incomplete, so a job that died is not overlooked.
      --keep-days removes older runs of all suites, so use the same value for every suite.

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

6. For a history on GitHub Pages, add a step after the tests in your workflow. Its job needs
   "permissions: { contents: write }", and Pages must be switched on for the branch gh-pages.

   - if: always() && github.ref == 'refs/heads/main'
     run: npx --no-install triageline publish --suite ui
     env: { GITHUB_TOKEN: '\${{ github.token }}' }

Optional: ${CONFIG_FILE} next to playwright.config.ts for your own rules.`;

/** Wrong use or unusable files: one line on stderr, exit code 2. */
class InputError extends Error {}
/** This one file cannot be used. Others next to it can. */
class UnusableFileError extends InputError {}

function readRun(path: string): RunFile {
  let run: Partial<RunFile> | null;
  try {
    run = JSON.parse(readFileSync(path, 'utf8')) as Partial<RunFile> | null;
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    throw new UnusableFileError(missing ? `${displayPath(path)} does not exist. Run your tests with the Triageline reporter first.` : `${displayPath(path)} cannot be read: ${(error as Error).message}`);
  }
  if (run?.schemaVersion !== 1 || !run.run || !Array.isArray(run.tests) || !Array.isArray(run.globalErrors)) {
    throw new UnusableFileError(`${displayPath(path)} is not a run file of this version of Triageline.`);
  }
  try {
    checkRun(run);
  } catch (error) {
    throw new InputError(`${displayPath(path)} is damaged or was changed: ${problemOf(error)}.`);
  }
  return run as RunFile;
}

/** The reporter options are stored in the run file. They win over the config file, as in the reporter (7.6). */
function analyseRun(file: RunFile, config: Config): AnalysedRun {
  return analyse(applyPrivacy(file, config), { ...config, ...file.options });
}

function readConfig(file: string | undefined): { config: Config; hasSuite: boolean } {
  const { config, errors, hasSuite } = loadConfig({ file: resolve(file ?? CONFIG_FILE), required: file !== undefined, env: process.env });
  if (errors.length > 0) throw new InputError(errors.join('\n'));
  return { config, hasSuite };
}

function analyseFile(input: string, configFile: string | undefined): AnalysedRun {
  const { config } = readConfig(configFile);
  return analyseRun(readRun(input), config);
}

/** Every run.json below the folders. A result of an earlier merge is no shard. */
function readShards(folders: string[]): RunFile[] {
  if (folders.length === 0) throw new InputError('Which folder? Use: triageline merge <folder...>');
  const paths = folders.flatMap((folder) => {
    if (!existsSync(folder)) throw new InputError(`${displayPath(resolve(folder))} does not exist, so there is nothing to merge.`);
    return readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name === RUN_FILE)
      .map((entry) => resolve(join(entry.parentPath, entry.name)));
  });
  let skipped: UnusableFileError | null = null;
  const files = [...new Set(paths)].sort().flatMap((path) => {
    try {
      const file = readRun(path);
      return file.run.shard?.current === ALL_SHARDS ? [] : [file];
    } catch (error) {
      if (!(error instanceof UnusableFileError)) throw error;
      skipped ??= error;
      console.error(`[triageline] ${error.message} It was skipped.`);
      return [];
    }
  });
  if (files.length === 0) throw new InputError(`No ${RUN_FILE} of a run was found below ${folders.join(', ')}.`);
  // Without shard numbers, nobody would see that a part is missing.
  if (skipped && files.some((file) => !file.run.shard)) throw skipped;
  return files;
}

/** A run that left no file, for example because the job died (8). */
function missingRun(suite: string): RunFile {
  const root = findRepoRoot(process.cwd());
  return {
    schemaVersion: 1, tool: VERSION, globalErrors: [], tests: [],
    run: {
      suite, startedAt: new Date().toISOString(), durationMs: 0, playwrightVersion: null, runnerStatus: 'missing', shard: null, missingShards: [],
      ...readOrigin(process.env, root), workingDir: folderInRepo(root, process.cwd()), configArg: null,
    },
  };
}

interface PublishOptions {
  suite?: string;
  input?: string;
  branch?: string;
  dir?: string;
  remote?: string;
  'keep-days'?: string;
  config?: string;
  'dry-run'?: boolean;
}

async function publish(options: PublishOptions): Promise<number> {
  const branch = options.branch ?? 'gh-pages';
  if (!/^[\w@+][\w.@+/-]*$/.test(branch) || /\.\.|@\{|\/\/|\/\.|\.lock(?:\/|$)|[/.]$/.test(branch)) throw new InputError(`--branch: "${branch}" is not the name of a branch.`);
  const dir = (options.dir ?? 'triage').replace(/\/$/, '');
  if (!dir.split('/').every((part) => /^[\w.][\w. -]*$/.test(part) && !/^\.+$/.test(part) && part.toLowerCase() !== '.git')) {
    throw new InputError(`--dir: "${dir}" must be a folder inside the branch, without "..".`);
  }
  const keepDays = Number(options['keep-days'] ?? 90);
  if (!Number.isInteger(keepDays) || keepDays < 1) throw new InputError('--keep-days must be a whole number, 1 or higher.');
  const remote = options.remote === undefined ? originUrl(process.cwd()) : existsSync(options.remote) ? resolve(options.remote) : options.remote;
  if (!remote) throw new InputError('There is no git remote "origin" here. Name the repository with --remote.');
  if (remote.startsWith('-')) throw new InputError(`--remote: "${remote}" is not an address.`);
  // Git would print such an address, with the password in it.
  if (/^https?:/i.test(remote) && !URL.canParse(remote)) throw new InputError('--remote is not a valid address. Special characters in a password must be encoded, for example / as %2F.');
  let suite: string | null = null;
  try {
    if (options.suite !== undefined) suite = readSuite(options.suite);
  } catch (error) {
    throw new InputError(`--suite ${(error as Error).message}.`);
  }

  const { config, hasSuite } = readConfig(options.config);
  const input = resolve(options.input ?? `${RESULTS_DIR}/${RUN_FILE}`);
  let file: RunFile;
  if (existsSync(input)) {
    file = readRun(input);
  } else {
    if (suite === null && !hasSuite) throw new InputError(`${displayPath(input)} does not exist. To publish that there are no results, name the suite with --suite.`);
    file = missingRun(config.suite);
    console.log(`[triageline] ${displayPath(input)} does not exist, so the run is published as incomplete.`);
  }
  if (suite !== null) file = { ...file, run: { ...file.run, suite } };
  const { shard } = file.run;
  if (shard && shard.current !== ALL_SHARDS && shard.total > 1) {
    throw new InputError(`${displayPath(input)} is only shard ${shard.current} of ${shard.total}. Use "triageline merge" first, and publish its result.`);
  }
  const run = analyseRun(file, config);

  console.log('[triageline] Pages of a public repository are public. Error texts and API paths will be visible.');
  const skipped = new Set<string>();
  const result = await publishFolder({ remote, branch, dir, dryRun: options['dry-run'] ?? false, env: process.env }, `Triageline: ${run.run.suite}, ${run.run.startedAt}`, (folder) =>
    updateSite(folder, run, { keepDays, now: Date.now(), tool: VERSION, onSkipped: (path) => skipped.add(path) }));
  for (const path of skipped) console.error(`[triageline] ${dir}/${path} is not a run of this version of Triageline. It was skipped.`);
  const place = `${branch}/${dir}`;
  if (result.status === 'pushed') console.log(`[triageline] Published ${run.run.suite} to ${place}. ${resultLine(run)}`);
  if (result.status === 'unchanged') console.log(`[triageline] Nothing changed in ${place}. This run is published already.`);
  if (result.status === 'dry-run') console.log([`[triageline] Dry run: nothing was pushed. ${plural(result.files.length, 'file')} would change on ${branch}:`, ...result.files.map((name) => `  ${name}`)].join('\n'));
  return 0;
}

const TEXT_OPTION = { type: 'string' } as const;

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  if (command === 'help' || args.includes('--help')) {
    console.log(USAGE);
    return 0;
  }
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
    case 'merge': {
      const { values, positionals } = parseArgs({ args: rest, allowPositionals: true, options: { out: TEXT_OPTION, config: TEXT_OPTION } });
      const { config } = readConfig(values.config);
      const merged = applyPrivacy(mergeRuns(readShards(positionals)), config);
      const out = resolve(values.out ?? RESULTS_DIR);
      const run = analyseRun(merged, config);
      writeRun(out, merged);
      writeReport(out, run);
      addJobSummary(run);
      const { shard, missingShards } = merged.run;
      const shards = shard ? `Merged ${shard.total - missingShards.length} of ${plural(shard.total, 'shard')}. ` : '';
      console.log(`[triageline] ${shards}${resultLine(run)} Report: ${displayPath(resolve(out, REPORT_FILE))}`);
      return 0;
    }
    case 'publish': {
      const { values } = parseArgs({
        args: rest,
        options: { suite: TEXT_OPTION, input: TEXT_OPTION, branch: TEXT_OPTION, dir: TEXT_OPTION, remote: TEXT_OPTION, 'keep-days': TEXT_OPTION, config: TEXT_OPTION, 'dry-run': { type: 'boolean' } },
      });
      return publish(values);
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
    default:
      throw new InputError(`${command === undefined ? 'No command.' : `Unknown command "${command}".`}\n\n${USAGE}`);
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // parseArgs names the wrong option in its message.
  console.error(`[triageline] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = error instanceof PublishError ? 1 : 2;
}
