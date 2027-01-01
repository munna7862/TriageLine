/** Starts other programs without a shell, so that it works the same on Windows. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';

export interface Result { status: number | null; output: string }

/** Runs a program and keeps what it printed. */
export async function run(program: string, args: string[], options: { cwd: string; env?: Record<string, string | undefined> }): Promise<Result> {
  const child = spawn(program, args, { cwd: options.cwd, env: { ...process.env, ...options.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (chunk) => (output += chunk));
  const [status] = (await once(child, 'close')) as [number | null];
  return { status, output };
}

/** The same, but stops with everything that was printed when the program fails. */
export async function must(program: string, args: string[], options: { cwd: string; env?: Record<string, string | undefined> }): Promise<string> {
  const { status, output } = await run(program, args, options);
  if (status !== 0) throw new Error(`${[program, ...args].join(' ')} ended with exit code ${status} in ${options.cwd}\n${output}`);
  return output;
}

/** The arguments for `node` that start npm. On Windows npm is a script, which cannot be started without a shell. */
export function npm(...args: string[]): string[] {
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error('Start this script with "npm run", so that it can find npm.');
  return [cli, ...args];
}
