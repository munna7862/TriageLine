/** Collects failed API calls of one browser context, and reads them back in the reporter. */
import type { BrowserContext, Request, Response } from '@playwright/test';
import type { TestResult } from '@playwright/test/reporter';
import { pageClue, wantedElement } from '../core/clue.ts';
import { parseError, primaryIndex, type RawError } from '../core/parse.ts';
import { mask, type MaskOptions, NO_MASK_OPTIONS, normalisePath } from '../core/text.ts';
import type { Evidence, FailedCall, PageClue } from '../types.ts';

export const EVIDENCE_NAME = 'triageline-evidence';
const MAX_CALLS = 50;
const MAX_PAGES = 5;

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

/**
 * What the open pages looked like at the end of a failed attempt. The snapshots are only read here:
 * they can hold typed text and are never attached, logged or stored. Null when that did not work.
 */
export async function lookAtPages(context: BrowserContext, errors: RawError[]): Promise<PageClue | null> {
  try {
    const pages = context.pages().filter((page) => !page.isClosed()).slice(0, MAX_PAGES);
    const seen = await Promise.all(pages.map(async (page) => ({
      url: page.url(),
      snapshot: await page.locator('body').ariaSnapshot({ timeout: 1000 }).catch(() => ''),
    })));
    const error = errors[primaryIndex(errors)];
    return pageClue(seen, wantedElement(error ? parseError(error, null, NO_MASK_OPTIONS).locator : null));
  } catch {
    return null;
  }
}

/** The evidence of one attempt, or null when the fixture was not used. */
export function readEvidence(attachments: TestResult['attachments'], options: MaskOptions): Evidence | null {
  const body = attachments.findLast((attachment) => attachment.name === EVIDENCE_NAME)?.body;
  if (!body) return null;
  try {
    const evidence = JSON.parse(body.toString('utf8')) as Evidence;
    if (evidence.schemaVersion !== 1 || !Array.isArray(evidence.calls)) return null;
    // Again, now with the user's own patterns.
    const hide = <T extends string | null>(text: T): T => (text === null ? text : (mask(text, options) as T));
    // Paths of the app are not folders on this machine, also when they start with the same name.
    const own = { ...options, root: null, home: null };
    const { page } = evidence;
    return {
      ...evidence,
      calls: evidence.calls.map((call) => ({ ...call, origin: mask(call.origin, own), path: mask(call.path, own) })),
      page: page && { path: page.path === null ? null : mask(page.path, own), heading: hide(page.heading), near: page.near && { ...page.near, name: hide(page.near.name) } },
    };
  } catch {
    return null;
  }
}
