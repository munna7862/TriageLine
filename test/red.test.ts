import assert from 'node:assert/strict';
import { test } from 'node:test';

test('deliberately failing, to prove that CI turns red (T0.3)', () => assert.fail('expected'));
