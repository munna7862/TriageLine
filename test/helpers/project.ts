/** Small Playwright projects in test/.tmp, run with the real test runner. */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import type { RunFile, TestRecord } from '../../src/types.ts';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const TMP = join(ROOT, 'test', '.tmp');
export const PLAYWRIGHT_CLI = join(dirname(createRequire(import.meta.url).resolve('@playwright/test/package.json')), 'cli.js');
export const REPORTER = join(ROOT, 'src', 'playwright', 'reporter.ts');
export const FIXTURE = join(ROOT, 'src', 'playwright', 'index.ts');

export interface Output {
  code: number | null;
  stdout: string;
  stderr: string;
}

export class Project {
  readonly dir: string;

  constructor(name: string, files: Record<string, string>) {
    mkdirSync(TMP, { recursive: true });
    this.dir = mkdtempSync(join(TMP, `${name}-`));
    // A .git folder makes this the repository root, so paths are relative to it.
    mkdirSync(join(this.dir, '.git'));
    this.write({
      // CommonJS, because Playwright 1.56.0 can report wrong lines for ES modules (decision D22).
      'package.json': '{ "private": true }',
      ...files,
    });
  }

  write(files: Record<string, string>): void {
    for (const [name, text] of Object.entries(files)) {
      const path = join(this.dir, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
  }

  path(name: string): string {
    return join(this.dir, name);
  }

  has(name: string): boolean {
    return existsSync(this.path(name));
  }

  /** Runs `playwright <args>`. Variables of a surrounding CI job are removed. */
  playwright(args: string[] = ['test'], options: { env?: Record<string, string>; cwd?: string } = {}): Promise<Output> {
    return runNode([PLAYWRIGHT_CLI, ...args], { cwd: options.cwd ?? this.dir, env: options.env });
  }

  run(name = 'triageline-results/run.json'): RunFile {
    return JSON.parse(readFileSync(this.path(name), 'utf8')) as RunFile;
  }

  remove(): void {
    // On Windows a browser that was just closed can hold the folder for a moment. It is a temporary, ignored folder.
    try {
      rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EBUSY') throw error;
    }
  }
}

export function runNode(args: string[], options: { cwd: string; env?: Record<string, string> }): Promise<Output> {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!/^(GITHUB_|TRIAGELINE_|NODE_TEST|NODE_OPTIONS$|CI$|FORCE_COLOR$)/.test(key)) env[key] = value;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: options.cwd, env: { ...env, ...options.env }, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout: stripVTControlCharacters(stdout), stderr: stripVTControlCharacters(stderr) }));
  });
}

/** For projects that import a file from src, or whose test is about ES modules. */
export const ES_MODULES = { 'package.json': '{ "type": "module", "private": true }' };

/** Status by title. */
export function statuses(run: RunFile): Record<string, string> {
  return Object.fromEntries(run.tests.map((test) => [test.title, test.status]));
}

export function find(run: RunFile, title: string): TestRecord {
  const found = run.tests.find((test) => test.title === title);
  if (!found) throw new Error(`No test "${title}" in ${run.tests.map((test) => test.title).join(', ')}`);
  return found;
}

/** A Playwright config with the reporter from src. `extra` is added to the config object. */
export function configText(extra = '', reporterOptions = '{}'): string {
  return `export default { testDir: 'tests', workers: 1, ${extra}
  reporter: [[${JSON.stringify(REPORTER)}, ${reporterOptions}]] };\n`;
}
