import { stripVTControlCharacters } from 'node:util';

/** Playwright colours its error messages, so this runs before any other text rule (7.2, step 1). */
export function stripAnsi(text: string): string {
  // Node leaves a part of colour codes that use colons (38:2::255:0:0), so remove those first.
  return stripVTControlCharacters(text.replace(/\u001b\[[\d:;]*m/g, ''));
}
