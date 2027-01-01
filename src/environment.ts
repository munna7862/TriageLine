/** What the reporter and the CLI read from the machine: CI variables, git and folders. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { RunInfo } from './types.ts';

type Env = Record<string, string | undefined>;

/** Walks up from a file until a folder contains .git, else the current folder (plan section 6). */
export function findRepoRoot(from: string, cwd: string = process.cwd()): string {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return resolve(cwd);
  }
}

export function forwardSlashes(path: string): string {
  return path.split(sep).join('/');
}

export function isOutside(path: string): boolean {
  return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path);
}

/** Repo-relative with forward slashes. A path outside the root keeps only its base name. */
export function repoRelative(root: string, path: string): string {
  const rel = relative(root, path);
  return isOutside(rel) ? basename(path) : forwardSlashes(rel);
}

/** A folder below the root, '' for the root itself or a folder outside it. */
export function folderInRepo(root: string, dir: string): string {
  const rel = relative(root, dir);
  return isOutside(rel) ? '' : forwardSlashes(rel);
}

/** For console output. From `displayPath` in munna7862/proofline, src/util/store.ts. */
export function displayPath(path: string, cwd: string = process.cwd()): string {
  const rel = relative(cwd, path);
  return (isOutside(rel) ? resolve(path) : rel).replace(/\\/g, '/');
}

function git(dir: string, ...args: string[]): string | null {
  const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 5000 });
  return result.status === 0 ? result.stdout.trim() || null : null;
}

/** The address of `origin` of the repository around a folder. */
export function originUrl(dir: string): string | null {
  return git(dir, 'remote', 'get-url', 'origin');
}

/** Commit, branch and repository name: from GitHub Actions, or else from git. */
export function readOrigin(env: Env, dir: string): Pick<RunInfo, 'ci' | 'branch' | 'sha' | 'repository'> {
  if (env.GITHUB_ACTIONS === 'true' && env.GITHUB_RUN_ID) {
    return {
      ci: {
        runId: env.GITHUB_RUN_ID,
        attempt: Number(env.GITHUB_RUN_ATTEMPT) || 1,
        runNumber: Number(env.GITHUB_RUN_NUMBER) || 0,
        workflow: env.GITHUB_WORKFLOW ?? '',
        url: `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY ?? ''}/actions/runs/${env.GITHUB_RUN_ID}`,
      },
      branch: env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || null,
      sha: env.GITHUB_SHA || null,
      repository: env.GITHUB_REPOSITORY || null,
    };
  }
  const branch = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
  return {
    ci: null,
    branch: branch === 'HEAD' ? null : branch,
    sha: git(dir, 'rev-parse', 'HEAD'),
    repository: /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(originUrl(dir) ?? '')?.[1] ?? null,
  };
}
