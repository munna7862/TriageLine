import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripAnsi } from '../src/core/text.ts';

test('stripAnsi removes the colours Playwright adds and keeps everything else', () => {
  const coloured =
    'Error: \u001b[2mexpect(\u001b[22m\u001b[31mlocator\u001b[39m\u001b[2m).\u001b[22mtoHaveText' +
    '\u001b[2m(\u001b[22m\u001b[32mexpected\u001b[39m\u001b[2m)\u001b[22m failed\n\nExpected: \u001b[32m"$20 [1m]"\u001b[39m';
  assert.equal(stripAnsi(coloured), 'Error: expect(locator).toHaveText(expected) failed\n\nExpected: "$20 [1m]"');
});

test('stripAnsi removes colour codes written with colons', () => {
  assert.equal(stripAnsi('\u001b[38:2::255:0:0mred\u001b[0m'), 'red');
});
