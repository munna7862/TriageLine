import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Every .ts file in src, as a path relative to src with forward slashes. */
const sources = readdirSync(join(ROOT, 'src'), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
  .map((entry) => join(entry.parentPath, entry.name))
  .map((path) => ({
    name: relative(join(ROOT, 'src'), path).split(sep).join('/'),
    text: readFileSync(path, 'utf8'),
  }));

function imports(text: string): string[] {
  return [...text.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((match) => match[1]!);
}

test('the package has no runtime dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies }), []);
  assert.deepEqual(Object.keys(pkg.peerDependencies), ['@playwright/test']);
});

test('src imports only node: built-ins and its own files; Playwright only in src/playwright', () => {
  assert.ok(sources.length > 0);
  for (const { name, text } of sources) {
    for (const target of imports(text)) {
      const allowed =
        target.startsWith('node:') ||
        target.startsWith('.') ||
        (target === '@playwright/test' || target === '@playwright/test/reporter') && name.startsWith('playwright/');
      assert.ok(allowed, `src/${name} imports ${target}`);
    }
  }
});

test('src/core and src/page are pure: no file access, processes, network, clock or randomness', () => {
  const pureModules = ['node:crypto', 'node:path', 'node:util'];
  const impure = /\bDate\.now\b|\bnew Date\(\s*\)|\bMath\.random\b|\brandomUUID\b|\brandomBytes\b|\bprocess\.|\bfetch\(|\bperformance\./;
  for (const { name, text } of sources) {
    if (!/^(core|page)\//.test(name)) continue;
    for (const target of imports(text)) {
      assert.ok(target.startsWith('.') || pureModules.includes(target), `src/${name} imports ${target}`);
    }
    assert.doesNotMatch(text, impure, `src/${name}`);
  }
});
