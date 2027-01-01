/** `triageline publish` against local repositories, without a network (docs/PLAN.md 8). */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { analyse } from '../src/core/analyse.ts';
import { runKey } from '../src/core/history.ts';
import { gitEnvironment, hideSecrets, publishFolder } from '../src/publish/git.ts';
import type { AnalysedRun, RunFile, RunInfo, TestRecord } from '../src/types.ts';
import { attempt, call, record, runFile, TEXT } from './helpers/build.ts';
import { Project, ROOT, runNode } from './helpers/project.ts';

const CLI = join(ROOT, 'src', 'cli.ts');
const NOW = Date.now();
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const cart = () => record({ id: 'cart', title: 'cart', file: 'tests/cart.spec.ts', failure: attempt(TEXT.missing(), { calls: [call(500)] }) });
const aRun = (info: Partial<RunInfo> = {}, tests: TestRecord[] = [cart()]): RunFile => runFile(tests, { startedAt: daysAgo(0), branch: 'main', ...info });

/** A bare repository, and a project folder to publish from. Git finds no identity and no user settings. */
class Site {
  readonly project: Project;
  readonly remote: string;
  readonly env: Record<string, string>;
  constructor(name: string, files: Record<string, string> = {}) {
    this.project = new Project(name, files);
    this.env = { GIT_CONFIG_GLOBAL: this.project.path('no-config'), GIT_CONFIG_NOSYSTEM: '1', HOME: this.project.dir, USERPROFILE: this.project.dir, GITHUB_TOKEN: '' };
    this.git('init', '-q', '--bare', this.project.path('remote.git'));
    this.inRemote('config', 'uploadpack.allowFilter', 'true');
    this.inRemote('config', 'uploadpack.allowAnySHA1InWant', 'true');
    this.remote = pathToFileURL(this.project.path('remote.git')).href;
  }
  git(...args: string[]): string {
    return execFileSync('git', args, { cwd: this.project.dir, encoding: 'utf8', env: { ...process.env, ...this.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  inRemote(...args: string[]): string {
    return this.git('--git-dir', this.project.path('remote.git'), ...args);
  }
  write(run: RunFile, name = 'triageline-results/run.json'): string {
    this.project.write({ [name]: JSON.stringify(run) });
    return name;
  }
  publish(args: string[] = [], env: Record<string, string> = {}) {
    return runNode([CLI, 'publish', '--remote', this.remote, ...args], { cwd: this.project.dir, env: { ...this.env, ...env } });
  }
  async publishes(run: RunFile, args: string[] = [], env = {}): Promise<string> {
    const name = this.write(run, `in-${Math.random().toString(36).slice(2)}/run.json`);
    const result = await this.publish(['--input', name, ...args], env);
    assert.equal(result.code, 0, result.stderr);
    return result.stdout;
  }
  /** Path → content id of every file on the branch. */
  files(branch = 'gh-pages'): Record<string, string> {
    return Object.fromEntries(this.inRemote('ls-tree', '-r', '-z', branch).split('\0').filter(Boolean).map((line) => [line.split('\t')[1]!, line.split(/\s/)[2]!]));
  }
  read(path: string, branch = 'gh-pages'): string {
    return this.inRemote('show', `${branch}:${path}`);
  }
  commits(branch = 'gh-pages'): number {
    return Number(this.inRemote('rev-list', '--count', branch));
  }
  branches(): string[] {
    return this.inRemote('for-each-ref', '--format=%(refname:short)').split('\n').filter(Boolean);
  }
  /** Puts other content on the branch, from a normal clone. */
  seed(files: Record<string, string>, branch = 'gh-pages'): void {
    this.seedWith((work) => {
      for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(work, name)), { recursive: true });
        writeFileSync(join(work, name), text);
      }
    }, branch);
  }
  seedLink(name: string, target: string): void {
    this.seedWith((work) => {
      mkdirSync(dirname(join(work, name)), { recursive: true });
      symlinkSync(target, join(work, name));
    }, 'gh-pages');
  }
  private seedWith(fill: (work: string) => void, branch: string): void {
    const work = this.project.path('seed');
    rmSync(work, { recursive: true, force: true });
    this.git('init', '-q', work);
    fill(work);
    this.git('-C', work, 'add', '-A', '-f');
    this.git('-C', work, '-c', 'user.name=x', '-c', 'user.email=x@x.test', 'commit', '-qm', 'seed');
    this.git('-C', work, 'push', '-q', this.remote, `HEAD:refs/heads/${branch}`);
  }
}

async function withSite(name: string, body: (site: Site) => Promise<void>, files: Record<string, string> = {}): Promise<void> {
  const site = new Site(name, files);
  try { await body(site); } finally { site.project.remove(); }
}

describe('publish', { concurrency: 4 }, () => {
  test('the first publish creates the branch, without a git identity', () => withSite('first', async (site) => {
    const run = aRun();
    site.write(run);
    const result = await site.publish(['--suite', 'ui']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Pages of a public repository are public\. Error texts and API paths will be visible\./);
    assert.match(result.stdout, /\[triageline\] Published ui to gh-pages\/triage\./);
    const key = runKey(run.run);
    assert.deepEqual(Object.keys(site.files()).sort(), ['.nojekyll', `triage/data/runs/ui/${key}.json`, 'triage/index.html', `triage/runs/ui/${key}.html`, 'triage/suites/ui.html']);
    const data = JSON.parse(site.read(`triage/data/runs/ui/${key}.json`)) as AnalysedRun;
    assert.deepEqual([data.schemaVersion, data.run.suite, data.verdict], [1, 'ui', 'needs-attention']);
  }));

  test('a branch with other content keeps every other file unchanged', () => withSite('others', async (site) => {
    const others = { 'index.html': 'portal', 'triage/notes.txt': 'mine', 'triage-old/a.txt': 'a', 'data/runs/x.json': '{', '.gitignore': 'data/\n*.html\n', 'win.txt': 'a\r\nb\r\n', '.gitattributes': '* text=auto\n' };
    site.seed(others);
    const before = site.files();
    await site.publishes(aRun());
    const after = site.files();
    assert.equal(after['.nojekyll'], undefined, 'only on a branch that Triageline creates');
    for (const path of Object.keys(others)) assert.equal(after[path], before[path], path);
    assert.ok(after['triage/index.html'], 'also when the branch ignores such files');
    assert.equal(Object.keys(after).length, Object.keys(before).length + 4);
  }));

  test('pages that Triageline did not make stop it, and a page of an unknown suite stays', () => withSite('foreign', async (site) => {
    for (const [branch, path] of [['one', 'triage/index.html'], ['two', 'triage/suites/mine.html']] as const) {
      site.seed({ [path]: 'mine' }, branch);
      const before = site.files(branch);
      site.write(aRun());
      const result = await site.publish(['--branch', branch]);
      assert.equal(result.code, 2, result.stdout);
      assert.match(result.stderr, new RegExp(`${path.slice(7).replace('.', '\\.')}.*--dir`));
      assert.deepEqual(site.files(branch), before);
    }
    site.seed({ 'triage/suites/mine.html': 'mine', 'triage/data/runs/x/readme.txt': 'x' }, 'three');
    await site.publishes(aRun(), ['--branch', 'three']);
    assert.equal(site.read('triage/suites/mine.html', 'three'), 'mine');
  }));

  test('pages of Triageline without their data are built again', () => withSite('restart', async (site) => {
    await site.publishes(aRun());
    const page = site.read('triage/index.html');
    site.seed({ 'triage/index.html': page }, 'again');
    await site.publishes(aRun(), ['--branch', 'again']);
    assert.ok(Object.keys(site.files('again')).length > 2);
  }));

  test('a run that cannot be shown is not published', () => withSite('broken-run', async (site) => {
    const broken = cart();
    delete (broken.failure as Partial<NonNullable<TestRecord['failure']>>).steps;
    site.write(aRun({}, [broken]));
    const result = await site.publish();
    assert.equal(result.code, 2, result.stdout);
    assert.deepEqual(site.branches(), []);
  }));

  test('a run file with a wrong suite, time or CI run is refused', () => withSite('crafted', async (site) => {
    const ci = { runId: '1', attempt: 1, runNumber: 1, workflow: 'w', url: 'https://u.test' };
    for (const info of [
      { suite: '../../../../../escaped' }, { suite: '../x' }, { suite: '.git' }, { startedAt: '../../../x' }, { startedAt: '2027-13-01T00:00:00.000Z' },
      { ci: { ...ci, runId: '/../../../x' } }, { ci: { ...ci, attempt: '1/../../x' as unknown as number } }, { shard: { current: 'x' as unknown as number, total: 2 } },
    ] as Partial<RunInfo>[]) {
      site.write(aRun(info));
      const result = await site.publish();
      assert.equal(result.code, 2, JSON.stringify(info) + result.stdout);
      assert.match(result.stderr, /run\.json .*(?:suite|startedAt|ci|shard)/);
    }
    assert.deepEqual(site.branches(), []);
  }));

  test('a symbolic link in the folder stops it', { skip: process.platform === 'win32' }, () => withSite('link', async (site) => {
    site.project.write({ 'outside/x.txt': 'x' });
    site.seedLink('triage/data/runs', site.project.path('outside'));
    site.write(aRun());
    const result = await site.publish();
    assert.equal(result.code, 1);
    assert.match(result.stderr, /triage\/data\/runs is a symbolic link/);
    assert.deepEqual(readdirSync(site.project.path('outside')), ['x.txt']);
  }));

  test('a change to a file that is not its own stops before the push', () => withSite('own-files', async (site) => {
    site.seed({ 'triage/notes.txt': 'mine' });
    const target = { remote: site.remote, branch: 'gh-pages', dir: 'triage', dryRun: false, env: { ...process.env, ...site.env } };
    await assert.rejects(publishFolder(target, 'x', (folder) => rmSync(join(folder, 'notes.txt'))), /triage\/notes\.txt would have changed too/);
    assert.equal(site.commits(), 1);
  }));

  test('a branch whose name is the folder of another one is not tried 10 times', () => withSite('name', async (site) => {
    site.seed({ 'a.txt': 'a' }, 'gh-pages/old');
    site.write(aRun());
    const result = await site.publish();
    assert.equal(result.code, 1);
    assert.match(result.stderr, /cannot create|cannot lock/);
    assert.doesNotMatch(result.stderr, /Other publishers/);
  }));

  test('a remote "origin" in the settings of the user is not used', () => withSite('global-origin', async (site) => {
    site.project.write({ 'no-config': '[remote "origin"]\n\turl = /nonexistent\n\tpushurl = /nonexistent\n' });
    await site.publishes(aRun());
    assert.deepEqual(site.branches(), ['gh-pages']);
  }));

  test('minTests and reportUrl of the reporter also count when publishing', () => withSite('options-in-run', async (site) => {
    await site.publishes({ ...aRun({}, [record()]), options: { minTests: 100, reportUrl: 'https://report.test/{suite}' } });
    assert.match(site.read('triage/index.html'), /Incomplete[\s\S]*at least 100 expected/);
    const page = Object.keys(site.files()).find((path) => path.startsWith('triage/runs/'))!;
    assert.match(site.read(page), /https:\/\/report\.test\/default/);
  }));

  test('publishing the same run twice succeeds and adds no commit', () => withSite('twice', async (site) => {
    const run = aRun();
    await site.publishes(run);
    assert.match(await site.publishes(run), /Nothing changed/);
    assert.equal(site.commits(), 1);
  }));

  test('without a run file an incomplete run is published, and the home page shows it', () => withSite('missing', async (site) => {
    await site.publishes(aRun({ suite: 'nightly' }));
    const ci = { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '2', GITHUB_RUN_NUMBER: '3', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'abc', GITHUB_REF_NAME: 'main' };
    const result = await site.publish(['--suite', 'nightly'], ci);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /run\.json does not exist, so the run is published as incomplete/);
    const path = Object.keys(site.files()).find((name) => /data\/runs\/nightly\/.*-9-2\.json$/.test(name))!;
    const run = JSON.parse(site.read(path)) as AnalysedRun;
    assert.deepEqual([run.verdict, run.verdictReasons, run.run.runnerStatus, run.run.playwrightVersion, run.run.branch, run.tests], ['incomplete', ['No results were produced'], 'missing', null, 'main', []]);
    assert.ok(Math.abs(Date.parse(run.run.startedAt) - Date.now()) < 60_000, 'the time of publishing');
    assert.match(site.read('triage/index.html'), /nightly[\s\S]*Incomplete[\s\S]*No results were produced/);
  }, { 'triageline.config.json': '{ "minTests": 10 }' }));

  for (const [name, uploaded] of [['no shard uploaded anything', []], ['one shard of four died', [1, 2, 4]]] as const) {
    test(`the commands of the sharded example record it when ${name}`, () => withSite('example', async (site) => {
      for (const shard of uploaded) site.write(aRun({ shard: { current: shard, total: 4 }, sha: 'abc' }, [record()]), `shards/triageline-${shard}/run.json`);
      const commands = [...readFileSync(join(ROOT, 'examples', 'github-actions-sharded.yml'), 'utf8').matchAll(/run: npx --no-install triageline (.+)/g)].map((match) => match[1]!.split(' '));
      assert.deepEqual(commands.map(([first]) => first), ['merge', 'publish']);
      const [merge, publish] = commands;
      assert.equal((await runNode([CLI, ...merge!], { cwd: site.project.dir, env: site.env })).code, uploaded.length > 0 ? 0 : 2);
      const result = await site.publish(publish!.slice(1));
      assert.equal(result.code, 0, result.stderr);
      assert.match(site.read('triage/index.html'), uploaded.length > 0 ? /Incomplete[\s\S]*Shard 3 of 4 is missing\. 3 tests: 3 passed/ : /Incomplete[\s\S]*No results were produced/);
      assert.match(site.read('triage/suites/nightly.html'), uploaded.length > 0 ? /Shard 3 of 4 is missing/ : /No results were produced/);
    }));
  }

  test('the examples pin every action to a commit and never let npx download a package for the write token', () => {
    for (const name of ['github-actions.yml', 'github-actions-sharded.yml']) {
      const text = readFileSync(join(ROOT, 'examples', name), 'utf8');
      for (const [, action] of text.matchAll(/uses: (\S+)/g)) assert.match(action!, /@[0-9a-f]{40}$/);
      for (const [line] of text.matchAll(/.*npx.*triageline.*/g)) assert.match(line, /npx --no-install/);
    }
  });

  test('without a run file the suite name must come from somewhere', () => withSite('no-name', async (site) => {
    const result = await site.publish();
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--suite/);
    assert.deepEqual(site.branches(), []);
    assert.equal((await site.publish([], { TRIAGELINE_SUITE: 'from-env' })).code, 0);
    site.project.write({ 'triageline.config.json': '{ "suite": "from-file" }' });
    assert.equal((await site.publish()).code, 0);
    assert.match(site.read('triage/index.html'), /from-env[\s\S]*from-file/);
  }));

  test('a suite keeps its known issues and links when another suite publishes', () => withSite('suites', async (site) => {
    const config = { suite: 'a', reportUrl: 'https://report.test/{suite}', knownIssues: [{ id: 'KI-1', title: 'Cart', url: 'https://issue.test/1', match: { file: 'quiet' }, expires: '2999-01-01' }] };
    site.project.write({ 'a.json': JSON.stringify(config) });
    for (const days of [5, 4, 3, 2, 1]) await site.publishes(aRun({ startedAt: daysAgo(days) }, [record({ file: 'tests/quiet.spec.ts' })]), ['--suite', 'a', '--config', 'a.json']);
    const before = site.files();
    const page = site.read('triage/suites/a.html');
    assert.match(page, /Known issues not seen[\s\S]*https:\/\/issue\.test\/1/);
    await site.publishes(aRun({ suite: 'b' }));
    const after = site.files();
    for (const path of Object.keys(before).filter((name) => name !== 'triage/index.html')) assert.equal(after[path], before[path], path);
    assert.match(site.read(Object.keys(after).find((name) => /^triage\/runs\/a\//.test(name))!), /https:\/\/report\.test\/a/);
  }));

  test('two publishers at once both appear, 20 times, also when the branch does not exist yet', () => withSite('race', async (site) => {
    for (let round = 0; round < 20; round++) {
      const args = ['--branch', `pages-${round % 5}`];
      await Promise.all(['a', 'b'].map((suite) => site.publishes(aRun({ suite, startedAt: new Date(NOW - round * 60_000).toISOString() }), args)));
      const files = Object.keys(site.files(args[1]));
      for (const suite of ['a', 'b']) {
        const count = files.filter((name) => name.startsWith(`triage/data/runs/${suite}/`)).length;
        assert.equal(count, Math.floor(round / 5) + 1, `round ${round}, suite ${suite}`);
        assert.equal(files.filter((name) => name.startsWith(`triage/runs/${suite}/`)).length, count);
      }
      assert.match(site.read('triage/index.html', args[1]), /suites\/a\.html[\s\S]*suites\/b\.html/);
    }
  }));

  test('an unreachable remote exits 1 and creates nothing', () => withSite('unreachable', async (site) => {
    const name = site.write(aRun());
    const result = await runNode([CLI, 'publish', '--input', name, '--remote', pathToFileURL(site.project.path('gone.git')).href], { cwd: site.project.dir, env: site.env });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /\[triageline\] .*could not be reached/);
    assert.doesNotMatch(result.stderr, /^\s+at /m);
    assert.equal(existsSync(site.project.path('gone.git')), false);
  }));

  test('a refused push that cannot get better is not tried again', () => withSite('hook', async (site) => {
    site.project.write({ 'remote.git/hooks/pre-receive': '#!/bin/sh\necho "the branch is protected" >&2\nexit 1\n' });
    execFileSync(process.execPath, ['-e', `require('fs').chmodSync(${JSON.stringify(site.project.path('remote.git/hooks/pre-receive'))}, 0o755)`]);
    site.write(aRun());
    const result = await site.publish();
    assert.equal(result.code, 1);
    assert.match(result.stderr, /the branch is protected/);
    assert.deepEqual(site.branches(), []);
  }));

  test('old runs are removed with their pages, others stay', () => withSite('old', async (site) => {
    await site.publishes(aRun({ startedAt: daysAgo(100), suite: 'gone' }));
    await site.publishes(aRun({ startedAt: daysAgo(89) }), ['--keep-days', '200']);
    await site.publishes(aRun({ startedAt: daysAgo(91) }), ['--keep-days', '200']);
    assert.equal(Object.keys(site.files()).filter((name) => name.includes('/data/')).length, 3, 'the new run stays, whatever its age');
    await site.publishes(aRun());
    const files = Object.keys(site.files());
    assert.equal(files.filter((name) => name.startsWith('triage/data/runs/default/')).length, 2);
    assert.equal(files.filter((name) => name.startsWith('triage/runs/default/')).length, 2);
    assert.deepEqual(files.filter((name) => name.includes('gone')), []);
    assert.doesNotMatch(site.read('triage/index.html'), /gone/);
  }));

  test('data of another version is skipped and kept, with its pages', () => withSite('version', async (site) => {
    const key = '20990101T000000Z-1-1';
    site.seed({ [`triage/data/runs/new/${key}.json`]: '{ "schemaVersion": 2 }', [`triage/runs/new/${key}.html`]: 'page', 'triage/suites/new.html': 'suite', 'triage/data/runs/new/readme.txt': 'x',
      [`triage/data/runs/new/${key.replace('-1-1', '-2-1')}.json`]: '{ "schemaVersion": 1, "run": { "suite": "new" }, "tests": [], "groups": [] }', [`triage/data/runs/new/${key.replace('-1-1', '-3-1')}.json`]: JSON.stringify({ ...aRun({ suite: 'new', startedAt: '2099-01-01T00:00:00.000Z', ci: { runId: '3', attempt: 1, runNumber: 1, workflow: 'w', url: 'u' } }), groups: [] }),
      ...Object.fromEntries([['4', undefined], ['5', [{ id: 'K', title: 'K', url: null, file: '/(/', testTitle: null, expires: '2999-01-01' }]]].map(([id, knownIssues]) => {
        const data = analyse(aRun({ suite: 'new', startedAt: '2099-01-01T00:00:00.000Z', ci: { runId: id as string, attempt: 1, runNumber: 1, workflow: 'w', url: 'u' } }));
        return [`triage/data/runs/new/${key.replace('-1-1', `-${id as string}-1`)}.json`, JSON.stringify({ ...data, knownIssues })];
      })) });
    const before = site.files();
    const name = site.write(aRun());
    const result = await site.publish(['--input', name]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stderr, /data\/runs\/new\/20990101T000000Z-1-1\.json .*skipped/);
    assert.equal(result.stderr.match(/It was skipped/g)?.length, 5, 'also data of this version that is damaged');
    for (const [path, id] of Object.entries(before)) assert.equal(site.files()[path], id, path);
  }));

  test('--dry-run changes nothing', () => withSite('dry', async (site) => {
    site.write(aRun());
    const result = await site.publish(['--dry-run']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Dry run[\s\S]*triage\/index\.html/);
    assert.deepEqual(site.branches(), []);
  }));

  test('wrong options exit 2 before git is used', () => withSite('options', async (site) => {
    site.write(aRun());
    for (const args of [['--dir', '../x'], ['--dir', 'a/../../x'], ['--dir', ''], ['--dir', '.'], ['--dir', '/x'], ['--dir', 'C:\\x'], ['--dir', '.git'], ['--dir', 'a/.GIT/b'], ['--dir', '-x'],
      ['--suite', 'a/b'], ['--suite', '..'], ['--keep-days', '0'], ['--keep-days', 'x'], ['--branch', '--force'], ['--branch', 'a..b'], ['--remote', '--upload-pack=x'], ['--remote', 'https://ann:sec/retpw@127.0.0.1:9/r.git']]) {
      const result = await site.publish(args.map((arg, index) => (index === 0 ? `${arg}=${args[1]}` : '')).filter(Boolean));
      assert.equal(result.code, 2, `${args.join(' ')}: ${result.stdout}${result.stderr}`);
      assert.doesNotMatch(result.stderr, /retpw/);
    }
    site.write({ schemaVersion: 2 } as unknown as RunFile);
    assert.equal((await site.publish()).code, 2);
    site.write(aRun({ shard: { current: 1, total: 4 } }));
    const shard = await site.publish();
    assert.equal(shard.code, 2);
    assert.match(shard.stderr, /shard 1 of 4.*triageline merge/);
    assert.deepEqual(site.branches(), []);
  }));

  test('the token is in no argument and no output, and existing GIT_CONFIG values still work', () => withSite('token', async (site) => {
    const token = 'ghs_SecretSecretSecret1234567890';
    const trace = site.project.path('trace.txt');
    const env = {
      GITHUB_TOKEN: token,
      // Lists every git command with all its arguments. GIT_TRACE leaves out the ones of -c.
      GIT_TRACE2_EVENT: trace,
      // Sends https://github.com/… to the local repository, so the login is used without a network.
      GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.${pathToFileURL(site.project.dir).href}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/o/',
    };
    const name = site.write(aRun());
    const publish = (remote: string) => runNode([CLI, 'publish', '--input', name, '--remote', remote], { cwd: site.project.dir, env: { ...site.env, ...env } });
    const results = [await publish('https://github.com/o/remote.git'), await publish('https://github.com/o/gone.git'), await publish(`https://user:${token}@localhost:9/o/r.git`)];
    assert.deepEqual(results.map((result) => result.code), [0, 1, 1], results[0]!.stderr);
    assert.deepEqual(site.branches(), ['gh-pages']);
    const log = readFileSync(trace, 'utf8');
    assert.match(log, /"argv":\["git(\.exe)?","push"/);
    const base64 = Buffer.from(`x-access-token:${token}`).toString('base64');
    for (const text of [JSON.stringify(results), log, JSON.stringify(site.files())]) {
      assert.ok(!text.includes(token) && !text.includes(base64));
    }
  }));

  test('variables of a surrounding git command do not lead to its repository', () => withSite('hook-env', async (site) => {
    const own = site.project.path('own');
    site.git('init', '-q', own);
    await site.publishes(aRun(), [], { GIT_DIR: join(own, '.git'), GIT_WORK_TREE: own, GIT_INDEX_FILE: join(own, '.git', 'index') });
    assert.equal(existsSync(join(own, '.git', 'index')), false);
    assert.deepEqual(site.branches(), ['gh-pages']);
  }));

  test('the default remote is origin of the current repository', () => withSite('origin', async (site) => {
    const work = site.project.path('work');
    site.git('init', '-q', work);
    site.git('-C', work, 'remote', 'add', 'origin', site.remote);
    writeFileSync(join(work, 'run.json'), JSON.stringify(aRun()));
    const publish = () => runNode([CLI, 'publish', '--input', 'run.json'], { cwd: work, env: site.env });
    assert.equal((await publish()).code, 0);
    assert.deepEqual(site.branches(), ['gh-pages']);
    site.git('-C', work, 'remote', 'remove', 'origin');
    const result = await publish();
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--remote/);
  }));
});

test('the login goes to github.com only, next to existing settings', () => {
  const env = { GITHUB_TOKEN: 'tok', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'a.b', GIT_CONFIG_VALUE_0: 'c' };
  const github = gitEnvironment(env, 'https://github.com/o/r.git');
  const count = Number(github.GIT_CONFIG_COUNT);
  const pairs = Array.from({ length: count }, (_, index) => [github[`GIT_CONFIG_KEY_${index}`], github[`GIT_CONFIG_VALUE_${index}`]]);
  assert.deepEqual(pairs[0], ['a.b', 'c']);
  assert.deepEqual(pairs.at(-1), ['http.https://github.com/.extraheader', `AUTHORIZATION: basic ${Buffer.from('x-access-token:tok').toString('base64')}`]);
  for (const remote of ['https://github.com.evil.test/o/r.git', 'https://x@evil.test/https://github.com/', 'http://github.com/o/r', 'git@github.com:o/r.git', 'file:///x']) {
    assert.doesNotMatch(JSON.stringify(gitEnvironment(env, remote)), /AUTHORIZATION/, remote);
  }
  assert.doesNotMatch(JSON.stringify(gitEnvironment({}, 'https://github.com/o/r.git')), /AUTHORIZATION/);
});

test('a login in the address becomes a header, so it is in no argument', () => {
  const basic = (login: string) => `AUTHORIZATION: basic ${Buffer.from(login).toString('base64')}`;
  for (const [remote, address, login] of [
    ['https://ann:p%40ss@git.test:8443/o/r.git', 'https://git.test:8443/o/r.git', 'ann:p@ss'],
    ['https://ghp_abc123@github.com/o/r.git', 'https://github.com/o/r.git', 'ghp_abc123:'],
  ] as const) {
    const values = Object.entries(gitEnvironment({ GITHUB_TOKEN: 'tok' }, remote)).filter(([key]) => key.startsWith('GIT_CONFIG_VALUE')).map(([, value]) => value);
    assert.ok(values.includes(address), remote);
    assert.ok(values.includes(basic(login)));
    assert.ok(!values.includes(basic('x-access-token:tok')), 'the login of the address wins');
  }
  assert.ok(Object.values(gitEnvironment({}, 'https://ann@git.test/o/r.git')).includes('https://ann@git.test/o/r.git'), 'a name alone is for the credential helper');
});

test('secrets are taken out of every message', () => {
  const base64 = Buffer.from('x-access-token:tok-en').toString('base64');
  assert.equal(hideSecrets(`tok-en ${base64} https://u:p@host/x https://u@host/y`, 'tok-en'), '[hidden] [hidden] https://[hidden]@host/x https://[hidden]@host/y');
  assert.equal(hideSecrets('a b', undefined), 'a b');
});
