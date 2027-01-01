/**
 * Saves the raw error texts of a Playwright version to test/samples/<version>/samples.json.
 * Installs that version in a temporary folder, so this repository's own install is not touched.
 *
 *   node scripts/capture-samples.ts 1.56.0 latest
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLES = fileURLToPath(new URL('../test/samples', import.meta.url));

function capture(wanted: string): void {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'triageline-samples-')));
  try {
    writeFileSync(join(dir, 'package.json'), '{ "private": true, "type": "module" }\n');
    const npm = spawnSync(`npm install --no-audit --no-fund @playwright/test@${wanted}`, { cwd: dir, shell: true, encoding: 'utf8' });
    if (npm.status !== 0) throw new Error(npm.stderr);
    cpSync(join(SAMPLES, 'capture'), dir, { recursive: true });
    writeFileSync(join(dir, 'playwright.config.ts'), `export default {
  reporter: './reporter.ts', workers: 1, timeout: 10_000,
  snapshotPathTemplate: '{testDir}/shots/{arg}{ext}',
};\n`);
    const cli = join(dir, 'node_modules', '@playwright', 'test', 'cli.js');
    if (!process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD) spawnSync(process.execPath, [cli, 'install', 'chromium'], { cwd: dir, stdio: 'inherit' });
    // An existing 1x1 image makes the screenshot sample differ.
    mkdirSync(join(dir, 'shots'));
    writeFileSync(join(dir, 'shots', 'differs.png'), Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    spawnSync(process.execPath, [cli, 'test'], { cwd: dir, env: { ...process.env, FORCE_COLOR: '1' }, stdio: 'inherit' });
    const { playwright } = JSON.parse(readFileSync(join(dir, 'samples.json'), 'utf8')) as { playwright: string };
    mkdirSync(join(SAMPLES, playwright), { recursive: true });
    cpSync(join(dir, 'samples.json'), join(SAMPLES, playwright, 'samples.json'));
    console.log(`Saved test/samples/${playwright}/samples.json`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const versions = process.argv.slice(2);
if (versions.length === 0) {
  console.error('Usage: node scripts/capture-samples.ts <version> …');
  process.exit(2);
}
for (const version of versions) capture(version);
