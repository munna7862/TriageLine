/** Collects failed API calls of one browser context, and reads them back in the reporter. */
import type { BrowserContext, Request, Response } from '@playwright/test';
import type { TestResult } from '@playwright/test/reporter';
import { mask, type MaskOptions, NO_MASK_OPTIONS, normalisePath } from '../core/text.ts';
import type { Evidence, FailedCall } from '../types.ts';

export const EVIDENCE_NAME = 'triageline-evidence';
const MAX_CALLS = 50;

/**
 * Records `fetch` and XHR calls with status 400 or higher or no response, and pages with status
 * 500 or higher. Method, origin, path, status and error code only: never a query, header or body.
 */
export class CallRecorder {
  readonly calls: FailedCall[] = [];
  dropped = 0;
  private readonly context: BrowserContext;
  private readonly answered = new WeakSet<Request>();

  constructor(context: BrowserContext) {
    this.context = context;
    context.on('response', this.onResponse);
    context.on('requestfailed', this.onRequestFailed);
  }

  stop(): void {
    this.context.off('response', this.onResponse);
    this.context.off('requestfailed', this.onRequestFailed);
  }

  private readonly onResponse = (response: Response): void => {
    // An error in a listener would fail the user's test.
    try {
      const request = response.request();
      this.answered.add(request);
      if (response.status() >= (isApiCall(request) ? 400 : request.resourceType() === 'document' ? 500 : Infinity)) {
        this.add(request, response.status(), null);
      }
    } catch {
      // Without evidence the failure becomes "To investigate".
    }
  };

  private readonly onRequestFailed = (request: Request): void => {
    try {
      // A body that broke off after the status arrived is not a call without a response.
      if (isApiCall(request) && !this.answered.has(request)) this.add(request, null, request.failure()?.errorText ?? 'unknown');
    } catch {
      // See above.
    }
  };

  private add(request: Request, status: number | null, failure: string | null): void {
    const url = new URL(request.url());
    this.calls.push({ method: request.method(), origin: url.origin, path: mask(normalisePath(url.pathname), NO_MASK_OPTIONS), status, failure });
    if (this.calls.length > MAX_CALLS) {
      this.calls.shift();
      this.dropped += 1;
    }
  }
}

function isApiCall(request: Request): boolean {
  return ['fetch', 'xhr'].includes(request.resourceType());
}

/** The evidence of one attempt, or null when the fixture was not used. */
export function readEvidence(attachments: TestResult['attachments'], options: MaskOptions): Evidence | null {
  const body = attachments.findLast((attachment) => attachment.name === EVIDENCE_NAME)?.body;
  if (!body) return null;
  try {
    const evidence = JSON.parse(body.toString('utf8')) as Evidence;
    if (evidence.schemaVersion !== 1 || !Array.isArray(evidence.calls)) return null;
    // Again, now with the user's own patterns.
    return { ...evidence, calls: evidence.calls.map((call) => ({ ...call, path: mask(call.path, options) })) };
  } catch {
    return null;
  }
}
