import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Globals that read files, the clock, the network or randomness. */
const IMPURE_GLOBALS = new Set(['process', 'fetch', 'performance', 'crypto', 'globalThis', 'global', 'require', 'WebSocket', 'XMLHttpRequest', 'EventSource']);
/** Built-ins the pure folders may use. null allows every export. */
const PURE_BUILTINS: Record<string, string[] | null> = {
  'node:crypto': ['createHash'],
  // Not `resolve` or `relative`: they read the current folder. `posix` alone works the same on every system.
  'node:path': ['posix'],
  'node:util': null,
};

/** Problems in one file. `name` is relative to src, with forward slashes. Strings and comments do not count. */
function problems(name: string, text: string): string[] {
  const found: string[] = [];
  const pure = /^(core|page)\//.test(name);
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true);

  function checkImport(target: ts.Expression | undefined, names: string[] | null): void {
    if (!target || !ts.isStringLiteralLike(target)) {
      found.push('imports something that is not a plain string');
      return;
    }
    const from = target.text;
    if (from.startsWith('.')) {
      const path = posix.join(posix.dirname(name), from);
      if (pure && !/^((core|page)\/|types\.ts$)/.test(path)) found.push(`imports ${from}`);
    } else if (from.startsWith('node:')) {
      const allowed = PURE_BUILTINS[from];
      if (pure && (allowed === undefined || (allowed && !names?.every((n) => allowed.includes(n))))) {
        found.push(`imports ${names?.join(', ') ?? 'all'} from ${from}`);
      }
    } else if (!(name.startsWith('playwright/') && /^@playwright\/test(\/reporter)?$/.test(from))) {
      found.push(`imports ${from}`);
    }
  }

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node)) {
      const bindings = node.importClause?.namedBindings;
      const named = !node.importClause?.name && bindings && ts.isNamedImports(bindings);
      checkImport(node.moduleSpecifier, named ? bindings.elements.map((e) => (e.propertyName ?? e.name).text) : null);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      checkImport(node.moduleSpecifier, null);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      checkImport(node.arguments[0], null);
    } else if (pure && ts.isIdentifier(node)) {
      const parent = node.parent;
      const isPropertyName =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) && parent.name === node);
      if (ts.isPropertyAccessExpression(parent) && parent.name === node && parent.expression.getText() === 'posix' && ['resolve', 'relative'].includes(node.text)) {
        found.push(`uses posix.${node.text}`);
      }
      if (!isPropertyName) {
        if (IMPURE_GLOBALS.has(node.text)) found.push(`uses ${node.text}`);
        // A Date may be built from a value that was passed in, or named as a type.
        const fixedDate = ts.isNewExpression(parent) && (parent.arguments?.length ?? 0) > 0;
        const dateHelper = ts.isPropertyAccessExpression(parent) && ['parse', 'UTC'].includes(parent.name.text);
        if (node.text === 'Date' && !fixedDate && !dateHelper && !ts.isTypeReferenceNode(parent)) {
          found.push('reads the clock');
        }
        if (node.text === 'Math' && !(ts.isPropertyAccessExpression(parent) && parent.name.text !== 'random')) {
          found.push('uses randomness');
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return found;
}

test('the package has no runtime dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies }), []);
  assert.deepEqual(Object.keys(pkg.peerDependencies), ['@playwright/test']);
});

test('src follows the import rules, and src/core and src/page are pure', () => {
  const src = join(ROOT, 'src');
  const files = readdirSync(src, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.[cm]?tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
  assert.ok(files.length > 0);
  for (const path of files) {
    const name = relative(src, path).split(sep).join('/');
    assert.deepEqual(problems(name, readFileSync(path, 'utf8')), [], `src/${name}`);
  }
});

test('the rule check finds impure code and forbidden imports', () => {
  const bad = [
    'new Date', 'new Date()', 'Date()', 'Date.now()', 'const D = Date', 'Math.random()', 'const { random } = Math',
    'crypto.getRandomValues(a)', "process['env']", 'const { env } = process', "fetch('x')", 'performance.now()',
    'globalThis.Date', "new WebSocket('ws://x')", "import { resolve } from 'node:path'", "import { posix } from 'node:path'; posix.resolve('x')", "require('fs')",
    "import { randomInt } from 'node:crypto'", "import crypto from 'node:crypto'", "import * as c from 'node:crypto'",
    "import { readFileSync } from 'node:fs'", 'import(`node:fs`)', 'import(name)', "import '../config.ts'",
    "export * from '../playwright/index.ts'", "import x from 'left-pad'", "import { test } from '@playwright/test'",
  ];
  for (const code of bad) assert.notDeepEqual(problems('core/a.ts', code), [], code);
  assert.notDeepEqual(problems('config.ts', "import { test } from '@playwright/test'"), []);
});

test('the rule check accepts text, passed-in dates and the allowed imports', () => {
  const good = [
    "const s = 'Restart the server process. Then re-run.'", "// process.env and new Date()",
    'const s = \'taken from "checkout"\'', 'new Date(startedAt)', 'Date.parse(startedAt)', 'let d: Date;',
    'Math.round(1.5)', 'const o = { process: 1 }; o.process',
    "import { createHash } from 'node:crypto'", "import { posix } from 'node:path'",
    "import type { Cause } from '../types.ts'", "import { a } from './text.ts'", "import { a } from '../page/html.ts'",
  ];
  for (const code of good) assert.deepEqual(problems('core/a.ts', code), [], code);
  assert.deepEqual(problems('playwright/index.ts', "import { test } from '@playwright/test'; import '../config.ts'; process.env"), []);
});
