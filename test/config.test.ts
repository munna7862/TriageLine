import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { DEFAULT_CONFIG, loadConfig } from '../src/config.ts';
import { ROOT } from './helpers/project.ts';

let dir = '';
before(() => {
  mkdirSync(join(ROOT, 'test', '.tmp'), { recursive: true });
  dir = mkdtempSync(join(ROOT, 'test', '.tmp', 'config-'));
});
after(() => rmSync(dir, { recursive: true, force: true }));

function load(content: unknown, sources: { options?: object; env?: Record<string, string> } = {}) {
  const file = join(dir, 'triageline.config.json');
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return loadConfig({ file, ...sources });
}

test('without a file the defaults apply', () => {
  assert.deepEqual(loadConfig({ file: join(dir, 'none.json') }), { config: DEFAULT_CONFIG, errors: [], options: {}, hasSuite: false });
  assert.match(loadConfig({ file: join(dir, 'none.json'), required: true }).errors[0]!, /none\.json does not exist/);
});

test('every key is read', () => {
  const { config, errors } = load({
    suite: 'nightly-ui', minTests: 5, storeValues: false, pageClues: false, ignoreEndpoints: ['/api/telemetry'], redact: ['/ACCT-\\d+/i', 'secret plan'],
    reportUrl: 'https://x.test/{runNumber}/{runId}-{attempt}/{suite}/',
    rules: [{ id: 'maintenance', match: { error: 'down for maintenance', file: '/^a/' }, cause: 'environment' }, { id: 'b', match: { title: 't', endpoint: 'e' }, cause: 'test-data', reason: 'R.', nextStep: 'N.' }],
  });
  assert.deepEqual(errors, []);
  assert.deepEqual([config.suite, config.minTests, config.storeValues, config.pageClues], ['nightly-ui', 5, false, false]);
  assert.equal(config.ignoreEndpoints[0]!.test('GET http://a/API/telemetry'), true);
  assert.equal('acct-1 ACCT-2 Secret Plan'.replace(config.redact[0]!, 'x').replace(config.redact[1]!, 'y'), 'x x y');
  assert.deepEqual([config.rules[0]!.reason, config.rules[0]!.nextStep], ['Matched your rule maintenance.', 'See your rule maintenance.']);
  assert.deepEqual([config.rules[1]!.reason, config.rules[1]!.nextStep], ['R.', 'N.']);
});

test('priority: options, then TRIAGELINE_SUITE, then the file; undefined options do not count', () => {
  const env = { TRIAGELINE_SUITE: 'from-env' };
  assert.equal(load({ suite: 'from-file' }).config.suite, 'from-file');
  assert.equal(load({ suite: 'from-file' }, { env }).config.suite, 'from-env');
  assert.equal(load({ suite: 'from-file' }, { env, options: { suite: 'from-options' } }).config.suite, 'from-options');
  assert.equal(load({ suite: 'from-file' }, { options: { suite: undefined } }).config.suite, 'from-file');
  assert.deepEqual(load({ minTests: 3 }, { options: { minTests: 1, storeValues: false } }).config, { ...DEFAULT_CONFIG, minTests: 1, storeValues: false });
});

test('what Playwright adds to the reporter options is ignored, other unknown options are not', () => {
  assert.deepEqual(load({}, { options: { configDir: '/x', _mode: 'test', outputDir: 'x', configFile: 'y' } }).errors, []);
  assert.match(load({}, { options: { suit: 'x' } }).errors[0]!, /^Reporter options: "suit" is not a known key$/);
  assert.match(load({}, { options: { rules: [] } }).errors[0]!, /"rules" is not a known key/);
});

const RULE = { id: 'a', match: { error: 'x' }, cause: 'product' };
const BAD: [content: unknown, key: RegExp][] = [
  [{ suite: 'a b' }, /"suite" must be 1 to 60 letters/],
  [{ suite: '..' }, /"suite"/],
  [{ suite: 'x'.repeat(61) }, /"suite"/],
  [{ minTests: -1 }, /"minTests" must be a whole number/],
  [{ minTests: '3' }, /"minTests"/],
  [{ storeValues: 'false' }, /"storeValues" must be true or false/],
  [{ pageClues: 0 }, /"pageClues"/],
  [{ reportUrl: 'javascript:alert(1)' }, /"reportUrl" must be an address/],
  [{ reportUrl: 'https://x.test/{run}' }, /"reportUrl" has the unknown placeholder \{run\}/],
  [{ ignoreEndpoints: '/api' }, /"ignoreEndpoints" must be a list/],
  [{ ignoreEndpoints: ['/api', '/(/'] }, /"ignoreEndpoints\[1\]" is not a valid pattern/],
  [{ ignoreEndpoints: ['x'.repeat(301)] }, /"ignoreEndpoints\[0\]" is longer than 300/],
  [{ ignoreEndpoints: [''] }, /"ignoreEndpoints\[0\]" is empty/],
  [{ redact: ['/x*/'] }, /"redact\[0\]" matches empty text/],
  [{ redact: [5] }, /"redact\[0\]" must be a text/],
  [{ rules: [{ ...RULE, cause: 'mars' }] }, /"rules\[0\]\.cause" must be one of product/],
  [{ rules: [{ ...RULE, id: 'api-5xx' }] }, /"rules\[0\]\.id" is the id of a built-in rule/],
  [{ rules: [{ ...RULE, id: '' }] }, /"rules\[0\]\.id"/],
  [{ rules: [RULE, RULE] }, /"rules\[1\]\.id" is used twice: a/],
  [{ rules: [{ ...RULE, match: {} }] }, /"rules\[0\]\.match" needs at least one/],
  [{ rules: [{ ...RULE, match: { url: 'x' } }] }, /"rules\[0\]\.match\.url" is not a known key/],
  [{ rules: [{ ...RULE, match: { error: '/[/' } }] }, /"rules\[0\]\.match\.error" is not a valid pattern/],
  [{ rules: [{ ...RULE, nextstep: 'x' }] }, /"rules\[0\]\.nextstep" is not a known key/],
  [{ rules: [{ ...RULE, reason: 5 }] }, /"rules\[0\]\.reason" must be a text/],
  [{ rules: ['x'] }, /"rules\[0\]" must be an object/],
  [{ constructor: 1 }, /"constructor" is not a known key/],
  ['{ "suite": ', /^triageline\.config\.json: /],
  ['[]', /must contain one JSON object/],
];
for (const [content, message] of BAD) {
  test(`config error: ${message.source}`, () => assert.match(load(content).errors[0]!, message));
}

test('one bad key does not switch off the others', () => {
  const { config, errors } = load({ suite: 'a b', minTests: 7 });
  assert.deepEqual([config.suite, config.minTests, config.storeValues], ['default', 7, true]);
  assert.equal(errors.length, 1);
});

test('when a problem could reveal something, values and clues are hidden', () => {
  for (const content of [{ redact: ['/(/'] }, { storeValues: 'no' }, { redcat: ['x'] }, '{']) {
    const { config, errors } = load(content);
    assert.deepEqual([config.storeValues, config.pageClues], [false, false], JSON.stringify(content));
    assert.match(errors.at(-1)!, /hidden until this is fixed/);
  }
});

test('a bad TRIAGELINE_SUITE is named', () => {
  const { config, errors } = load({}, { env: { TRIAGELINE_SUITE: '../x' } });
  assert.equal(config.suite, 'default');
  assert.match(errors[0]!, /^TRIAGELINE_SUITE must be/);
});

const KNOWN = { id: 'KI-1', title: 'Cart total', match: { file: 'cart.spec.ts', error: 'toHaveText' }, expires: '2027-03-31' };

test('known issues keep the written file and title patterns, for the history', () => {
  const { config, errors } = load({ knownIssues: [KNOWN, { ...KNOWN, id: 'KI-2', url: 'https://x.test/2', match: { title: '/^a/i' }, expires: '2028-02-29' }] });
  assert.deepEqual(errors, []);
  const [first, second] = config.knownIssues;
  assert.deepEqual([first!.file, first!.testTitle, first!.url, first!.expires], ['cart.spec.ts', null, null, '2027-03-31']);
  assert.deepEqual([second!.file, second!.testTitle, second!.url], [null, '/^a/i', 'https://x.test/2']);
  assert.equal(first!.match.error!.test('expect.toHaveText'), true);
});

test('an invalid known issue is an error that names the key, and no entry is used', () => {
  for (const [change, text] of [
    [{ expires: undefined }, /"knownIssues\[0\]\.expires" must be a date/], [{ expires: '2027-02-30' }, /\.expires" must be a date/], [{ expires: '31.03.2027' }, /\.expires"/],
    [{ expires: '2027-3-31' }, /\.expires"/], [{ id: '' }, /\.id"/], [{ id: 'a|b' }, /\.id"/], [{ title: undefined }, /\.title" must be a text/], [{ url: 'javascript:x' }, /\.url"/], [{ match: {} }, /\.match" needs at least one/],
    [{ match: { file: '/(/' } }, /\.match\.file" is not a valid pattern/], [{ expire: 'x' }, /\.expire" is not a known key/],
  ] as const) {
    const { config, errors } = load({ knownIssues: [{ ...KNOWN, ...change }] });
    assert.match(errors[0] ?? 'no error', text);
    assert.deepEqual(config.knownIssues, []);
  }
  assert.match(load({ knownIssues: [KNOWN, KNOWN] }).errors[0]!, /"knownIssues\[1\]\.id" is used twice: KI-1/);
});

test('the example in the README is a valid config', () => {
  const example = /```json\r?\n([\s\S]*?)```/.exec(readFileSync(join(ROOT, 'README.md'), 'utf8'))![1]!;
  const file = join(dir, 'readme.config.json');
  writeFileSync(file, example);
  const { config, errors } = loadConfig({ file });
  assert.deepEqual(errors, []);
  assert.deepEqual([config.suite, config.rules.length, config.knownIssues.length, config.redact.length], ['nightly-ui', 1, 1, 1]);
});
