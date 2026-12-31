/** The command that runs the tests of one group again (docs/PLAN.md 7.12). */
import type { RunInfo, TestRecord } from '../types.ts';

const MAX_PLACES = 20;

export interface Rerun {
  command: string;
  /** Folder to run it in, or null for the root of the repository. */
  workingDir: string | null;
}

/** Null when no safe command can be built. */
export function rerunCommand(run: Pick<RunInfo, 'workingDir' | 'configArg'>, tests: TestRecord[]): Rerun | null {
  if (tests.length === 0) return null;
  const parts = ['npx playwright test'];
  if (run.configArg !== null) {
    if (!/^[A-Za-z0-9 /\\_.:-]+$/.test(run.configArg)) return null;
    parts.push('-c', run.configArg.includes(' ') ? `"${run.configArg}"` : run.configArg);
  }
  const projects = [...new Set(tests.map((test) => test.project))];
  if (projects.every((project) => /^[A-Za-z0-9 _.-]+$/.test(project))) parts.push(...projects.map((project) => `--project="${project}"`));

  const files = tests.map((test) => ({ file: pattern(fromFolder(run.workingDir, test.file)), line: test.line }));
  const places = new Set(files.map(({ file, line }) => (line === null ? file : `${file}:${line}`)));
  parts.push(...(places.size > MAX_PLACES ? new Set(files.map(({ file }) => file)) : places));
  return { command: parts.join(' '), workingDir: run.workingDir || null };
}

/** The path as seen from a folder, without leading `../`. Playwright matches any part of a path. */
function fromFolder(folder: string, file: string): string {
  const from = folder.split('/').filter(Boolean);
  const to = file.split('/');
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared += 1;
  return to.slice(shared).join('/');
}

/** Playwright reads a file argument as a regular expression, and a dot needs no quotes in any shell. */
function pattern(file: string): string {
  return file.replace(/[^A-Za-z0-9/_:-]/g, '.');
}
