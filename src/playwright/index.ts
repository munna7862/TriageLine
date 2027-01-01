/**
 * Evidence fixture: records failed API calls of the page, so that a failure can be explained.
 *
 *   import { test, expect } from 'triageline/playwright';
 *
 * With fixtures of your own: `export const test = mergeTests(yourTest, triagelineTest)`.
 */
import { test as base } from '@playwright/test';
import type { Evidence } from '../types.ts';
import { CallRecorder, EVIDENCE_NAME, lookAtPages } from './evidence.ts';

export { expect } from '@playwright/test';

export const test = base.extend({
  // Only created when a test uses the page or the context, so API tests open no browser.
  context: async ({ context }, use, testInfo) => {
    const recorder = new CallRecorder(context);
    await use(context);
    recorder.stop();
    if (testInfo.status === testInfo.expectedStatus) return;
    const page = await lookAtPages(context, testInfo.errors);
    const evidence: Evidence = { schemaVersion: 1, calls: recorder.calls, dropped: recorder.dropped, page };
    await testInfo.attach(EVIDENCE_NAME, { body: JSON.stringify(evidence), contentType: 'application/json' }).catch(() => {});
  },
});
