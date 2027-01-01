/** Writes one section of docs/ACCURACY.md and leaves the others alone. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Score } from './score.ts';
import { CAUSES, percent } from './score.ts';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(REPO, 'docs', 'ACCURACY.md');

/** M1: at least this share of the named causes must be right. */
export const TARGET = 0.9;

const INTRO = `# Accuracy

How often is a named cause right? Two sets answer that, and Triageline's rules are never changed because of one of their cases.

- **Precision**: named and right, out of all that got a name. The target is at least 90% on each set.
- **Coverage**: how many failures got a name. There is no target, so nobody is tempted to guess. The others say "To investigate".

The sections below are written by \`npm run bench:blind\` and \`npm run bench:heldout\`.
`;

export function sectionText({ title, about, score, playwright, limits }: { title: string; about: string; score: Score; playwright: string; limits: string }): string {
  const { failures, named, right, wrong, table } = score;
  return [
    `## ${title}`, '', about, '',
    `| Precision | Coverage |`, `|---|---|`,
    `| **${percent(right, named)}** (${right} of ${named} named causes are right) | ${percent(named, failures)} (${named} of ${failures} failures got a name) |`, '',
    'Real cause, and the cause that was named:', '',
    `| Really | ${CAUSES.map((cause) => (cause === 'unknown' ? 'no name' : cause)).join(' | ')} |`,
    `|---|${CAUSES.map(() => '---').join('|')}|`,
    ...CAUSES.filter((truth) => table.has(truth)).map((truth) => `| ${truth} | ${CAUSES.map((cause) => table.get(truth)!.get(cause) ?? 0).join(' | ')} |`), '',
    ...(wrong.length ? ['Wrong:', '', ...wrong.map((test) => `- \`${test.title.replaceAll('`', "'")}\`: named ${test.cause}, really ${test.truth}`), ''] : []),
    `**Limits.** ${limits}`, '',
    `Measured on ${new Date().toISOString().slice(0, 10)} with commit ${commit()} and Playwright ${playwright}.`,
  ].join('\n');
}

/** Also when the target is missed: the real result is published (plan section 9.4). */
export function writeSection(name: string, text: string): void {
  writeFileSync(FILE, putSection(existsSync(FILE) ? readFileSync(FILE, 'utf8') : null, name, text));
}

/** The text of the file with this section in place of the old one. */
export function putSection(file: string | null, name: string, text: string): string {
  const [start, end] = [`<!-- ${name}:start -->`, `<!-- ${name}:end -->`];
  const section = `${start}\n${text}\n${end}`;
  const old = (file ?? INTRO).replaceAll('\r\n', '\n');
  const [from, to] = [old.indexOf(start), old.indexOf(end)];
  return from === -1 || to === -1 ? `${old.trimEnd()}\n\n${section}\n` : old.slice(0, from) + section + old.slice(to + end.length);
}

/** The commit whose code was measured. Changed sources would make that untrue, so they are mentioned. */
function commit(): string {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();
  const changed = git('status', '--porcelain', '--', 'src', 'bench', 'package.json');
  return `\`${git('rev-parse', '--short=10', 'HEAD')}\`${changed ? ' plus changes that are not committed' : ''}`;
}
