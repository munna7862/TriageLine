/** The published folder: data/runs is the truth, and every page is built from it (docs/PLAN.md 8). */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runKey } from '../core/history.ts';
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
  const added = { suite: run.run.suite, key: runKey(run.run) };
  write(join(folder, 'data', 'runs', added.suite, `${added.key}.json`), `${JSON.stringify(run)}\n`);

  const runs: AnalysedRun[] = [];
  /** Suite → keys with data, also data that this version cannot read. */
  const kept = new Map<string, Set<string>>();
  for (const { suite, key, path } of listRuns(folder, 'data/runs', '.json')) {
    const isNew = suite === added.suite && key === added.key;
    if (!isNew && startOf(key) < now - keepDays * DAY) {
      rmSync(path);
      continue;
    }
    kept.set(suite, (kept.get(suite) ?? new Set()).add(key));
    const found = readData(path);
    if (found && found.run.suite === suite && runKey(found.run) === key) runs.push(found);
    else onSkipped(`data/runs/${suite}/${key}.json`);
  }

  for (const { suite, key, path } of listRuns(folder, 'runs', '.html')) {
    if (!kept.get(suite)?.has(key)) rmSync(path);
  }
  for (const name of list(join(folder, 'suites'))) {
    if (name.endsWith('.html') && !kept.has(name.slice(0, -'.html'.length))) rmSync(join(folder, 'suites', name));
  }
  for (const [path, text] of buildSite(runs, tool)) write(join(folder, path), text);
}

function readData(path: string): AnalysedRun | null {
  try {
    const run = JSON.parse(readFileSync(path, 'utf8')) as Partial<AnalysedRun> | null;
    return run?.schemaVersion === 1 && run.run && Array.isArray(run.tests) && Array.isArray(run.groups) ? (run as AnalysedRun) : null;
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

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
