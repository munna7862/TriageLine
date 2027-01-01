/** Changes one folder on a branch of a remote, safely next to other publishers (docs/PLAN.md 8). */
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

type Env = Record<string, string | undefined>;

const GITHUB = 'https://github.com/';
const MAX_TRIES = 10;
/** Another publisher was faster. Every other refusal stays the same when it is tried again. */
const TRY_AGAIN = /\[rejected\]|cannot lock ref|failed to (?:lock|update ref)|reference already exists|incorrect old value/;
/** Set by a git command that started this one. They would lead to its repository. */
const OF_ANOTHER_REPOSITORY = [
  'GIT_DIR', 'GIT_WORK_TREE', 'GIT_IMPLICIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR', 'GIT_PREFIX', 'GIT_NAMESPACE', 'GIT_SHALLOW_FILE', 'GIT_GRAFT_FILE',
];

/** The branch could not be read or changed. The message holds no secret. */
export class PublishError extends Error {}

export interface Target {
  remote: string;
  branch: string;
  /** Below the root of the branch, with forward slashes. */
  dir: string;
  dryRun: boolean;
  env: Env;
}

export interface Published {
  status: 'pushed' | 'unchanged' | 'dry-run';
  /** Changed files, relative to the root of the branch. */
  files: string[];
}

/** Settings go through the environment, so neither the token nor the address of the remote is an argument. */
export function gitEnvironment(env: Env, remote: string): Env {
  const settings: [key: string, value: string][] = [
    ['remote.origin.url', remote],
    // The temporary folder is deleted at the end, so nothing may work in it in the background.
    ['gc.auto', '0'], ['maintenance.auto', 'false'], ['core.fsmonitor', 'false'],
    ['core.autocrlf', 'false'], ['core.safecrlf', 'false'], ['core.longpaths', 'true'],
  ];
  if (env.GITHUB_TOKEN && remote.startsWith(GITHUB)) {
    const key = `http.${GITHUB}.extraheader`;
    // The empty value drops a login from elsewhere. GitHub refuses two of them.
    settings.push([key, ''], [key, `AUTHORIZATION: basic ${loginOf(env.GITHUB_TOKEN)}`]);
  }
  const result: Env = { ...env, GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1', LC_ALL: 'C' };
  for (const name of OF_ANOTHER_REPOSITORY) delete result[name];
  const before = Number(env.GIT_CONFIG_COUNT) || 0;
  settings.forEach(([key, value], index) => {
    result[`GIT_CONFIG_KEY_${before + index}`] = key;
    result[`GIT_CONFIG_VALUE_${before + index}`] = value;
  });
  result.GIT_CONFIG_COUNT = String(before + settings.length);
  return result;
}

const loginOf = (token: string) => Buffer.from(`x-access-token:${token}`).toString('base64');

export function hideSecrets(text: string, token: string | undefined): string {
  const secrets = token ? [token, loginOf(token)] : [];
  return secrets.reduce((result, secret) => result.replaceAll(secret, '[hidden]'), text).replace(/:\/\/[^/\s@]+@/g, '://[hidden]@');
}

/**
 * Calls `update` with the folder as it is on the branch, and pushes what it changed there.
 * When another publisher was faster, everything is done again on top of its result.
 */
export async function publishFolder(target: Target, message: string, update: (folder: string) => void): Promise<Published> {
  const { branch, dir, env } = target;
  const ref = `refs/heads/${branch}`;
  const gitEnv = gitEnvironment(env, target.remote);
  const work = mkdtempSync(join(tmpdir(), 'triageline-'));
  const git = (...args: string[]) => runGit(args, work, gitEnv);
  const must = async (what: string, ...args: string[]) => {
    const result = await git(...args);
    if (result.code !== 0) throw new PublishError(`${what}: ${hideSecrets(result.stderr.trim() || result.stdout.trim(), env.GITHUB_TOKEN)}`);
    return result.stdout;
  };
  try {
    await must('Git could not make a temporary folder', 'init', '-q');
    await must('Git could not select the folder', 'sparse-checkout', 'set', '--cone', dir);
    for (let attempt = 1; ; attempt++) {
      const found = await git('ls-remote', '--exit-code', 'origin', ref);
      // 2 means that the remote answered and has no such branch. Only then may it be created.
      const isNew = found.code === 2;
      if (found.code !== 0 && !isNew) throw new PublishError(`The repository could not be reached: ${hideSecrets(found.stderr.trim(), env.GITHUB_TOKEN)}`);
      if (isNew) {
        await must('Git could not start a branch', 'symbolic-ref', 'HEAD', `refs/heads/new-${attempt}`);
        await must('Git could not start a branch', 'read-tree', '--empty');
      } else {
        await must(`The branch ${branch} could not be read`, 'fetch', '-q', '--depth=1', '--filter=blob:none', '--no-tags', 'origin', ref);
        await must(`The branch ${branch} could not be read`, 'checkout', '-q', '-f', '--detach', 'FETCH_HEAD');
      }
      await must('Git could not clean up', 'clean', '-ffdxq');

      update(join(work, ...dir.split('/')));
      if (isNew) writeFileSync(join(work, '.nojekyll'), '');
      await must('Git could not add the pages', 'add', '-A', '-f', '--', dir, ...(isNew ? ['.nojekyll'] : []));
      const files = await stagedFiles(must, dir, isNew);
      if (files.length === 0) return { status: 'unchanged', files };
      if (target.dryRun) return { status: 'dry-run', files };
      await must('Git could not commit', '-c', 'user.name=Triageline', '-c', 'user.email=triageline@localhost', 'commit', '-q', '--no-verify', '--no-gpg-sign', '-m', message);
      const push = await git('push', '--porcelain', '--no-verify', 'origin', `HEAD:${ref}`);
      if (push.code === 0) return { status: 'pushed', files };
      const answer = hideSecrets(`${push.stderr}\n${push.stdout}`.trim(), env.GITHUB_TOKEN);
      if (!TRY_AGAIN.test(answer)) throw new PublishError(`The pages could not be pushed to ${branch}: ${answer}`);
      if (attempt === MAX_TRIES) throw new PublishError(`The pages could not be pushed to ${branch}. Other publishers were faster ${MAX_TRIES} times: ${answer}`);
      await sleep((100 + Math.random() * 300) * attempt);
    }
  } finally {
    removeFolder(work);
  }
}

/** Stops when anything outside the own files would change. */
async function stagedFiles(must: (what: string, ...args: string[]) => Promise<string>, dir: string, isNew: boolean): Promise<string[]> {
  const list = async (...args: string[]) => (await must('Git could not compare the pages', 'diff', '--cached', '--no-renames', '--name-only', '-z', ...args)).split('\0').filter(Boolean);
  const files = await list();
  const deleted = await list('--diff-filter=D');
  const foreign = files.find((file) => !file.startsWith(`${dir}/`) && !(isNew && file === '.nojekyll'))
    ?? deleted.find((file) => !['data/runs', 'runs', 'suites'].some((own) => file.startsWith(`${dir}/${own}/`)));
  if (foreign !== undefined) throw new PublishError(`Nothing was pushed, because ${foreign} would have changed too`);
  return files;
}

function removeFolder(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (error) {
    // The pages are published, or the real error is on its way.
    console.error(`[triageline] Warning: the temporary folder ${path} could not be deleted. ${(error as Error).message}`);
  }
}

function runGit(args: string[], cwd: string, env: Env): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, timeout: 300_000 }, (error, stdout, stderr) => {
      if (error?.code === 'ENOENT') reject(new PublishError('Git was not found. It is needed to publish.'));
      else resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout, stderr: error?.killed ? `${stderr}\nGit took longer than 5 minutes` : stderr });
    });
  });
}
