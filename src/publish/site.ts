/** The published folder: data/runs is the truth, and every page is built from it (docs/PLAN.md 8). */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { checkRun } from '../config.ts';
import { runKey } from '../core/history.ts';
import { compilePattern } from '../core/match.ts';
import { buildSite } from '../page/site.ts';
import type { AnalysedRun } from '../types.ts';

const DAY = 86_400_000;
const KEY = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z-[\w.-]+$/;

export interface SiteOptions {
  keepDays: number;
  now: number;
  tool: string;
  /** Called with the path of a data file that cannot be used. */
  onSkipped: (path: string) => void;
}

/** Adds a run, removes old ones, and builds every page again. */
export function updateSite(folder: string, run: AnalysedRun, { keepDays, now, tool, onSkipped }: SiteOptions): void {
  refuseForeignPages(folder);
  const write = writerBelow(folder);
  const added = { suite: run.run.suite, key: runKey(run.run) };
  write(`data/runs/${added.suite}/${added.key}.json`, `${JSON.stringify(run)}\n`);

  const runs: AnalysedRun[] = [];
  /** Suite → keys with data, also data that this version cannot read. */
  const kept = new Map<string, Set<string>>();
  const removed = new Set<string>();
  for (const { suite, key, path } of listRuns(folder, 'data/runs', '.json')) {
    const isNew = suite === added.suite && key === added.key;
    if (!isNew && startOf(key) < now - keepDays * DAY) {
      rmSync(path);
      removed.add(suite);
      continue;
    }
    kept.set(suite, (kept.get(suite) ?? new Set()).add(key));
    const found = readData(path, suite, key, tool);
    if (found) runs.push(found);
    else if (isNew) throw new Error('This run cannot be shown, so nothing was pushed. Its run file is damaged or was changed.');
    else onSkipped(`data/runs/${suite}/${key}.json`);
  }

  for (const { suite, key, path } of listRuns(folder, 'runs', '.html')) {
    if (!kept.get(suite)?.has(key)) rmSync(path);
  }
  for (const suite of removed) {
    if (!kept.has(suite)) rmSync(join(folder, 'suites', `${suite}.html`), { force: true });
  }
  for (const [path, text] of buildSite(runs, tool)) write(path, text);
}

/** Without data, a page with one of our names was made by somebody else. It would be overwritten. */
function refuseForeignPages(folder: string): void {
  if (existsSync(join(folder, 'data', 'runs'))) return;
  const page = [...list(folder).filter((name) => name === 'index.html'), ...list(join(folder, 'suites')).filter((name) => name.endsWith('.html')).map((name) => `suites/${name}`)]
    .find((name) => !readFileSync(join(folder, name), 'utf8').includes('Made by Triageline'));
  if (page) throw new Error(`Nothing was pushed: the folder on the branch already has a page that Triageline did not make: ${page}. Choose another folder with --dir.`);
}

/** Null for data of another version, damaged data, and data whose name does not fit: its content decides where pages are written. */
function readData(path: string, suite: string, key: string, tool: string): AnalysedRun | null {
  try {
    const run = JSON.parse(readFileSync(path, 'utf8')) as AnalysedRun;
    if (run.schemaVersion !== 1 || run.run.suite !== suite || runKey(run.run) !== key) return null;
    checkRun({ run: run.run });
    for (const { file, testTitle } of run.knownIssues) for (const text of [file, testTitle]) if (text !== null) compilePattern(text);
    // One damaged file must not stop the pages of all others.
    buildSite([run], tool);
    return run;
  } catch {
    return null;
  }
}

/** Files with the name of a run. Everything else in these folders is left alone. */
function listRuns(folder: string, part: 'data/runs' | 'runs', ending: string): { suite: string; key: string; path: string }[] {
  const root = join(folder, part);
  return list(root, true).flatMap((suite) =>
    list(join(root, suite)).filter((name) => name.endsWith(ending) && KEY.test(name.slice(0, -ending.length)))
      .map((name) => ({ suite, key: name.slice(0, -ending.length), path: join(root, suite, name) })));
}

function list(path: string, folders = false): string[] {
  if (!existsSync(path)) return [];
  return readdirSync(path, { withFileTypes: true }).filter((entry) => (folders ? entry.isDirectory() : entry.isFile())).map((entry) => entry.name).sort();
}

function startOf(key: string): number {
  const [, year, month, day, hour, minute, second] = KEY.exec(key)!;
  return Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
}

function writerBelow(folder: string): (name: string, text: string) => void {
  return (name, text) => {
    const path = resolve(folder, name);
    if (!path.startsWith(resolve(folder) + sep)) throw new Error(`${name} is outside the published folder`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
}
