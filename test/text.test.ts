import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseError } from '../src/core/parse.ts';
import { mask, maskLine, maskStep, normaliseHeadline, normalisePath, stripAnsi } from '../src/core/text.ts';

const options = { root: '/home/ann/shop', home: '/home/ann', patterns: [/ACCT-\d+/g] };
const hide = (text: string) => mask(text, options);
const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';

test('stripAnsi removes the colours Playwright adds and keeps everything else', () => {
  const coloured =
    'Error: \u001b[2mexpect(\u001b[22m\u001b[31mlocator\u001b[39m\u001b[2m).\u001b[22mtoHaveText' +
    '\u001b[2m(\u001b[22m\u001b[32mexpected\u001b[39m\u001b[2m)\u001b[22m failed\n\nExpected: \u001b[32m"$20 [1m]"\u001b[39m';
  assert.equal(stripAnsi(coloured), 'Error: expect(locator).toHaveText(expected) failed\n\nExpected: "$20 [1m]"');
});

test('stripAnsi removes colour codes written with colons', () => {
  assert.equal(stripAnsi('\u001b[38:2::255:0:0mred\u001b[0m'), 'red');
});

const MASKED: [name: string, input: string, output: string][] = [
  ['bearer token', 'Authorization failed: Bearer abc.DEF-123=', 'Authorization failed: Bearer [hidden]'],
  ['JWT', `got ${jwt} back`, 'got [hidden] back'],
  ['password=', 'login?user=1 password=hunter2&next=/', 'login?user=1 password=[hidden]&next=/'],
  ['password in quotes', 'password = "two words" ok', 'password = [hidden] ok'],
  ['prefixed key', 'STRIPE_API_KEY=sk_live_1', 'STRIPE_API_KEY=[hidden]'],
  ['JSON secret', '{"accessToken": "a\\"b", "total": 5}', '{"accessToken": "[hidden]", "total": 5}'],
  ['JSON secret that is a number', '{"cvv":123,"a":1}', '{"cvv":"[hidden]","a":1}'],
  ['object secret in single quotes', "{ 'client_secret': 'x y' }", "{ 'client_secret': \"[hidden]\" }"],
  ['JSON secret in a string', 'Received: "{\\"token\\":\\"tok-1\\",\\"a\\":1}"', 'Received: "{\\"token\\":\\"[hidden]\\",\\"a\\":1}"'],
  ['JSON secret in a string in a string', '"{\\"a\\":\\"{\\\\\\"password\\\\\\":\\\\\\"p \\\\\\\\\\\\\\"x\\\\\\\\\\\\\\" y\\\\\\"}\\"}"', '"{\\"a\\":\\"{\\\\\\"password\\\\\\":\\\\\\"[hidden]\\\\\\"}\\"}"'],
  ['JSON secret that was cut', '"{\\"token\\":\\"two words…', '"{\\"token\\":\\"[hidden]\\"'],
  ['cookies in JSON', '+  "cookie": "sid=2",\n+  "set-cookie": "sid=1; a=2",', '+  "cookie": "[hidden]",\n+  "set-cookie": "[hidden]",'],
  ['object as Node prints it', "{ password: 'x y', total: 5 }", '{ password: "[hidden]", total: 5 }'],
  ['object over several lines', "{\n  total: 5,\n  password: 'x y'\n}", '{\n  total: 5,\n  password: "[hidden]"\n}'],
  ['list of secrets', '{"secret":["a","b"],"total":5}', '{"secret":"[hidden]","total":5}'],
  ['object with secrets', '{"credentials":{"user":"x","more":{"k":"y"},"key":"z"},"total":5}', '{"credentials":"[hidden]","total":5}'],
  ['list of cookies in a diff', '+   "set-cookie": Array [\n+     "sid=1",\n+     "b=2",\n+   ],\n+   "a": 1', '+   "set-cookie": "[hidden]",\n+   "a": 1'],
  ['login with a slash', 'at postgres://u:p/w@db:5432/shop', 'at postgres://db:5432/shop'],
  ['login with an @', 'at https://u:p@w@shop.test/a', 'at https://shop.test/a'],
  ['basic login in a line', "curl -H 'Authorization: Basic YW5uOnB3' x", "curl -H 'Authorization: [hidden]' x"],
  ['login of a database', 'at mysql://root:pw@localhost:3306', 'at mysql://localhost:3306'],
  ['header line', 'cookie: sid=1; theme=dark', 'cookie: [hidden]'],
  ['password in a sentence', '[INFO] Entering password: password123', '[INFO] Entering password: [hidden]'],
  ['password in the middle of a line', 'Login with user: ann, password: hunter2, then wait', 'Login with user: ann, password: [hidden] then wait'],
  ['card number with spaces', 'Typing card number: 4111 1111 1111 1111 and CVV: 123', 'Typing card number: [hidden] and CVV: [hidden]'],
  ['password that is a word', 'Entering password: elephant', 'Entering password: [hidden]'],
  ['password with special characters', 'Entering password: [a(b){c},d;e', 'Entering password: [hidden]'],
  ['password in quotes in a sentence', 'Entering password: "two words", then wait', 'Entering password: [hidden] then wait'],
  ['password in single quotes or backticks', "password: 'hunter2' and pwd: `x y`", 'password: [hidden] and pwd: [hidden]'],
  ['password right after the colon', 'Entering password:hunter2', 'Entering password:[hidden]'],
  ['password in quotes right after the colon', "Entering password:'hunter2'", 'Entering password:[hidden]'],
  ['password with a space before the colon', 'password : hunter2', 'password : [hidden]'],
  ['password with a quote inside', 'password: hun"ter2', 'password: [hidden]'],
  ['password in quotes with a quote inside', 'password: "hun"ter2"', 'password: [hidden]'],
  ['password that starts like a network error', 'password: econnrefused1 and password: ECONNect and token: eai_x', 'password: [hidden] and password: [hidden] and token: [hidden]'],
  ['password in an expected text', 'Received: "Your password: hunter2"', 'Received: "Your password: [hidden]"'],
  ['quoted password in an expected text', 'Received: "Your password: \\"hunter2\\" ok"', 'Received: "Your password: [hidden] ok"'],
  ['secret in a selector', `locator('label:has-text("Token: abc") + input')`, `locator('label:has-text("Token: [hidden]") + input')`],
  ['secret in a regular expression', 'getByText(/token: abc/i).first()', 'getByText(/token: [hidden]/i).first()'],
  ['object in a sentence', "Login with credentials: { user: 'ann', pin: 'x y' } failed", 'Login with credentials: [hidden] failed'],
  ['list in a sentence', 'Login with credentials: ["ann","x y"] failed', 'Login with credentials: [hidden] failed'],
  ['plural and full-width colon', 'Passwords: hunter2 and password： hunter2', 'Passwords: [hidden] and password： [hidden]'],
  ['password that starts like a browser error', 'token: net::ERR_hunter2', 'token: [hidden]'],
  ['secret after a word in capitals', 'ENTER CVV:123 and ENTER password:12345', 'ENTER CVV:[hidden] and ENTER password:[hidden]'],
  ['user name and password with a slash', 'Login with username/password:ann/hunter2', 'Login with username/password:[hidden]'],
  ['secret key and passcode', 'secret key: hunter2 and passcode: 1234', 'secret key: [hidden] and passcode: [hidden]'],
  ['secret after a selector for a test id', 'waiting for [data-test=login] failed, password: hunter2', 'waiting for [data-test=login] failed, password: [hidden]'],
  ['secret after a path', 'Navigating to: /login password: abc/hunter2', 'Navigating to: /login password: [hidden]'],
  ['secret after another quoted value', 'user "ann", password: "hunter2"', 'user "ann", password: "[hidden]"'],
  ['password after an apostrophe', "Don't show password: 'hunter2'", "Don't show password: [hidden]"],
  ['secret in a label', "getByLabel('API token: abc-1')", "getByLabel('API token: [hidden]')"],
  ['e-mail address', 'Hello ann.lee+x@mail.example.com!', 'Hello [email]!'],
  ['encoded e-mail address', '/users/ann%40example.com/orders', '/users/[email]/orders'],
  ['query string', 'at https://shop.test/a?token=1&b=2#c (x)', 'at https://shop.test/a (x)'],
  ['query string of a path', "GET '/api/cart?user=7' failed", "GET '/api/cart' failed"],
  ['login in a URL', 'https://ann:pw@shop.test/a', 'https://shop.test/a'],
  ['JSON parse error', `SyntaxError: Unexpected token '<', "<h1>"Hi"</h1>\n"... is not valid JSON`, "SyntaxError: Unexpected token '<', (content hidden) is not valid JSON"],
  ['short JSON parse error', '"secret words" is not valid JSON', '(content hidden) is not valid JSON'],
  ['path in the repository', 'at /home/ann/shop/tests/a.spec.ts:3', 'at tests/a.spec.ts:3'],
  ['path in the home folder', '/home/ann/.cache/x and file:///home/ann/y', '~/.cache/x and file://~/y'],
  ['own pattern', 'account ACCT-991', 'account [hidden]'],
];
for (const [name, input, output] of MASKED) {
  test(`mask hides: ${name}`, () => {
    assert.equal(hide(input), output);
    assert.equal(hide(output), output, 'masking twice changes nothing');
  });
}

test('an @ in a path does not hide the host', () => {
  assert.equal(hide('http://localhost:3000/users/ann@example.com'), 'http://localhost:3000/users/[email]');
});

test('the login or host of a URL is not a folder', () => {
  const root = { root: '/app', home: '/root', patterns: [] };
  assert.equal(mask('mysql://root:pw@db:1 http://root/x http://x.test/app/home /root/x', root), 'mysql://db:1 http://root/x http://x.test/app/home ~/x');
});

test('mask hides Windows paths with either slash', () => {
  const windows = { root: 'C:\\Users\\Ann\\shop', home: 'C:\\Users\\Ann', patterns: [] };
  assert.equal(mask('C:\\Users\\Ann\\shop\\tests\\a.ts c:/users/ann/shop/b.ts C:\\Users\\Ann\\x', windows), 'tests/a.ts b.ts ~/x');
  assert.equal(mask("module 'C:\\Users\\Ann\\shop\\tests\\a.ts' \\d+ C:\\Users\\Ann\\shop\\x\\y.ts:3:1", windows), "module 'tests/a.ts' \\d+ x/y.ts:3:1");
});

test('mask leaves ordinary text alone', () => {
  for (const text of [
    "getByLabel('Password')", 'The token is missing', 'Expected: "$20"', '/home/annabel/x', 'https://x.test/home/ann',
    "locator('input[type=password]')", "getByLabel('Password:')", "getByRole('button', { name: 'API token:' })", "getByLabel('Name, password:').nth(1)", 'Expected: "Password:"',
    "getByLabel('Password:').or(page.getByLabel('Name'))", "getByLabel('Password: ')", "locator('#password:visible')", "locator('input.password:not([disabled])')",
    `locator('label:has-text("Password:") + input')`, `locator('//label[text()="Password:"]/following::input')`, `locator('tr:has(td:text-is("Secret:")) >> button')`,
    "getByText(/Password:/i)", "getByText(/Password:/).locator('input')", 'getByText(/Password: \\d+/)', "getByRole('button', { name: /^token: \\w+$/ })", "locator('my-token:visible')", "locator('#password::before')",
    `locator('//label[contains(text(),"Password:")]/following::input')`, `locator('//label[contains(text(), "Password:")]/../input')`,
    `locator("//label[contains(text(),'Password:')]/following::input")`, `locator('xpath=//td[contains(., "API Token:")]/following-sibling::td')`, "locator('text=Password: >> input')",
    "locator('text=/Password:/i >> input')", "getByTestId('token:row')", `locator('[data-testid="password:input"]')`, "filter({ hasText: /^Password:$/ })", "locator('#password:near(label)')", "locator('#password:right-of(#a)')",
    'http://auth-token:8080/a', 'connect ECONNREFUSED session-secret:5432', 'POST http://x.test/v1/token:refresh', 'credentials: {', 'token: net::ERR_CONNECTION_REFUSED at x',
    'Could not get a token: ECONNREFUSED 127.0.0.1:4000', 'token: net::ERR_FAILED', 'Enter your password:',
    'http://x.test/@ann', 'http://[::1]:3000/a/@b', 'Is this ok? a=b', 'npm install @playwright/test', 'expect(received).toBe(expected)',
  ]) assert.equal(hide(text), text);
});

test('the name of a step hides the whole rest after a secret name', () => {
  for (const [title, expected] of [
    ['Entering password: correct horse battery', 'Entering password: [hidden]'],
    ['Entering password:correct horse', 'Entering password:[hidden]'],
    ['Entering password: "correct" horse', 'Entering password: [hidden]'],
    ['password = correct horse', 'password = [hidden]'],
    ['user: ann, password: a b, token: c d', 'user: ann, password: [hidden]'],
    ["Fill getByLabel('Password:') of the form", "Fill getByLabel('Password:') of the form"],
    ['Enter your password:', 'Enter your password:'],
    ['Login with credentials: {"username":"ann","pass":"hunter2"}', 'Login with credentials: [hidden]'],
    ["Login with credentials: { user: 'ann', pin: 'hunter2' }", 'Login with credentials: [hidden]'],
    ['Login with credentials: ["ann","hunter2"]', 'Login with credentials: [hidden]'],
    ['Step "Enter password: "hunter2""', 'Step "Enter password: [hidden]'],
    ['Entering password for ann: hunter2', 'Entering password for ann: [hidden]'],
    ['Entering password for ann@example.com: hunter2', 'Entering password for [email]: [hidden]'],
    ["Entering password for user 'ann': hunter2", "Entering password for user 'ann': [hidden]"],
    ['Enter password (admin): hunter2', 'Enter password (admin): [hidden]'],
    ['Fill [data-testid=pw] with password: hunter2', 'Fill [data-testid=pw] with password: [hidden]'],
    ["Click getByLabel('Password for ann:')", "Click getByLabel('Password for ann:')"],
    ['Fill password field: hunter2', 'Fill password field: [hidden]'],
    ['Reset password at http://x.test/reset', 'Reset password at http://x.test/reset'],
    ['password: ECONNREFUSED hunter2', 'password: [hidden]'],
    ["Click locator('#password:visible')", "Click locator('#password:visible')"],
    ['Open the cart', 'Open the cart'],
  ] as const) {
    assert.equal(maskStep(title, options), expected);
    assert.equal(maskStep(expected, options), expected, 'masking twice changes nothing');
  }
});

test('masking works in every field of a parsed error', () => {
  const secrets = `Bearer abcdef password=hunter2 ann@example.com ACCT-1 /home/ann/x ${jwt}`;
  const message = [
    `Error: ${secrets}`, `expect(locator).toHaveText(expected) failed ${secrets}`, '',
    `Locator:  getByText('${secrets}')`, `Expected: "${secrets}"`, `Received: "${secrets} https://a.test/?q=hunter2"`,
  ].join('\n');
  const parsed = parseError({ message }, null, options);
  assert.ok(parsed.locator && parsed.expected && parsed.received);
  assert.doesNotMatch(JSON.stringify(parsed), /abcdef|hunter2|ann|ACCT|eyJ/);
  assert.doesNotMatch(maskLine(`step ${secrets}`, options), /abcdef|hunter2|ann|ACCT|eyJ/);
});

test('masking stays fast on long and awkward text', () => {
  const start = performance.now();
  for (const piece of ['a', '-', 'a-', '/', '/a', '"', "'", 'eyJ', 'a.', ':', '::', '[', 'http://', 'token', 'token=', '"token"', '"token":"', "'token':", '\\"token\\":\\"', '\\', '\\"', 'token:', 'token: ', 'token:"', 'token: "', 'authorization:', '"token":[', '"token":{"a":[', '{ token: ', ', ', 'a://b:c', 'http://u:p/', 'Expected status code 500 ', 'a+', 'x\n', '1 | \n', 'strict mode violation: ', 'Unexpected token ', ' at ', '@', 'a@', '(']) {
    parseError({ message: piece.repeat(Math.ceil(100_000 / piece.length)) }, null, options);
  }
  for (const word of ['word ', 'was ', 'expected ', 'not ', 'a']) parseError({ message: `${word.repeat(95_000 / word.length)} failed with status code 500 ECONNRESET` }, null, options);
  const ms = performance.now() - start;
  assert.ok(ms < 5000, `took ${Math.round(ms)} ms`);
});

test('normaliseHeadline replaces what changes from run to run', () => {
  assert.equal(
    normaliseHeadline('Order 123 (1.5 s) 0b0e7c1a-1111-4222-8333-444455556666 9f86d081884c7d65 at http://localhost:81/x?y failed'),
    'Order <n> (<n> s) <uuid> <hex> at <url> failed',
  );
});

test('normalisePath replaces ids and keeps words', () => {
  assert.equal(normalisePath('/api/orders/123/'), '/api/orders/:id');
  assert.equal(normalisePath('/f/0b0e7c1a-1111-4222-8333-444455556666'), '/f/:uuid');
  assert.equal(normalisePath('/f/9f86d081884c7d659a2feaa0c55ad015'), '/f/:hash');
  assert.equal(normalisePath('/f/clh3x2q9p0000qw8r5t7y6u1i'), '/f/:id');
  assert.equal(normalisePath('/blog/how-to-test-in-2024-and-beyond'), '/blog/how-to-test-in-2024-and-beyond');
  assert.equal(normalisePath('/'), '/');
});
